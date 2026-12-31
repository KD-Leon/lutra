// Note export helpers: Markdown conversion, print/PDF/Word/Image rendering.
// Works off the BlockNote ProseMirror JSON stored on the note.

import { renderContentHtml, escapeHtml } from "./content-html";
import { blobToDataUrl, fetchExportImages, mediaIdOf, noteMediaIds, rewriteNoteImages, type ExportImage } from "./export-images";

type PMNode = { type?: string; attrs?: Record<string, any>; marks?: any[]; text?: string; content?: PMNode[] };

const LIST_TYPES = new Set(["bulletListItem", "numberedListItem", "checkListItem", "taskItem"]);

function topLevelItems(doc: any): PMNode[] {
    if (!doc) return [];
    if (Array.isArray(doc)) return doc;
    const nodes: PMNode[] = Array.isArray(doc.content) ? doc.content : [];
    const out: PMNode[] = [];
    for (const n of nodes) {
        if (n && (n.type === "doc" || n.type === "blockGroup")) out.push(...(n.content || []));
        else if (n) out.push(n);
    }
    return out;
}

function unwrapBlock(node: PMNode): { inner: PMNode | null; nested: PMNode[] } {
    if (node?.type !== "blockContainer") return { inner: node || null, nested: [] };
    const kids = Array.isArray(node.content) ? node.content : [];
    return {
        inner: kids.find((c) => c?.type !== "blockGroup") || null,
        nested: kids.filter((c) => c?.type === "blockGroup"),
    };
}

function plainText(node: PMNode | null): string {
    if (!node) return "";
    if (node.text) return node.text;
    return (node.content || []).map(plainText).join("");
}

function escapeMd(text: string): string {
    // Characters that only matter at the start of a line stay readable elsewhere,
    // so links and dates in running text survive as they were typed.
    return text.replace(/[\\`*\[\]]|(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])/g, "\\$&")
        .replace(/^(\s*)([#>+-])/gm, "$1\\$2")
        .replace(/^(\s*\d+)([.)])(?=\s|$)/gm, "$1\\$2");
}

const longestBackticks = (text: string) => Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));

function codeSpan(text: string): string {
    const fence = "`".repeat(longestBackticks(text) + 1);
    const pad = /^`|`$/.test(text) || (/^ .* $/.test(text) && text.trim() !== "") ? " " : "";
    return `${fence}${pad}${text}${pad}${fence}`;
}

const EMPHASIS: Record<string, [string, string]> = { bold: ["**", "strong"], italic: ["*", "em"], strike: ["~~", "del"] };
const PUNCT = /[\p{P}\p{S}]/u;
const WORD = /[\p{L}\p{N}\p{M}]/u;

/** Wraps text in emphasis, keeping edge spaces outside and using tags where Markdown delimiters would not parse. */
function emphasize(text: string, [delimiter, tag]: [string, string], before: string, after: string): string {
    const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
    if (!core) return text;
    const chars = Array.from(core);
    const prev = lead ? "" : Array.from(before).pop() ?? "";
    const next = trail ? "" : Array.from(after)[0] ?? "";
    const blocked = (PUNCT.test(chars[0]!) && WORD.test(prev)) || (PUNCT.test(chars[chars.length - 1]!) && WORD.test(next))
        || (delimiter === "~~" && prev === "~");
    const wrapped = blocked ? `<${tag}>${core}</${tag}>` : `${delimiter}${core}${delimiter}`;
    return `${lead}${wrapped}${trail}`;
}

function inlineMd(nodes: PMNode[] | undefined): string {
    if (!Array.isArray(nodes)) return "";
    const key = (n: PMNode) => (n.marks || []).filter((m) => EMPHASIS[m.type] || m.type === "underline" || m.type === "code" || m.type === "link")
        .map((m) => `${m.type}:${m.attrs?.href ?? ""}`).sort().join("|");
    const merged: PMNode[] = [];
    for (const n of nodes) {
        const last = merged[merged.length - 1];
        if (n?.type === "text" && last?.type === "text" && key(last) === key(n)) merged[merged.length - 1] = { ...last, text: (last.text || "") + (n.text || "") };
        else merged.push(n);
    }
    nodes = merged;
    let out = "";
    for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!n || n.type === "blockGroup") continue;
        if (n.type === "hardBreak") { out += "  \n"; continue; }
        if (n.type === "text") {
            const raw = n.text || "";
            const marks = n.marks || [];
            let text = marks.some((mark) => mark.type === "code") ? codeSpan(raw) : escapeMd(raw);
            const following = nodes[i + 1];
            const after = following?.type === "text" ? following.text || "" : following?.type === "hardBreak" ? "" : following ? plainText(following) : "";
            for (const mark of marks) {
                if (EMPHASIS[mark.type]) text = emphasize(text, EMPHASIS[mark.type], out, after);
                else if (mark.type === "underline") text = `<u>${text}</u>`;
            }
            const link = marks.find((mark) => mark.type === "link");
            if (link) text = `[${text}](${link.attrs?.href || ""})`;
            out += text;
        } else if (n.type === "link") {
            out += `[${inlineMd(n.content)}](${n.attrs?.href || ""})`;
        } else {
            out += inlineMd(n.content);
        }
    }
    return out;
}

function listMarker(inner: PMNode, index: number): string {
    switch (inner.type) {
        case "numberedListItem": return `${index + 1}. `;
        case "checkListItem":
        case "taskItem": return inner.attrs?.checked ? "- [x] " : "- [ ] ";
        default: return "- ";
    }
}

function listStart(inner: PMNode): number {
    const start = parseInt(inner.attrs?.start, 10);
    return Number.isFinite(start) && start >= 0 ? start : 1;
}

function itemListType(inner: PMNode): string | null {
    if (inner.type === "taskItem" || inner.type === "checkListItem") return "todo";
    if (inner.type === "numberedListItem") return "ordered";
    if (inner.type === "bulletListItem" || inner.type === "toggleListItem" || inner.type === "listItem") return "bullet";
    return null;
}

function renderNestedMd(groups: PMNode[]): string {
    const items: PMNode[] = [];
    for (const g of groups) if (Array.isArray(g.content)) items.push(...g.content);
    return items.length ? renderSequenceMd(items, 1) : "";
}

function indentLines(text: string, prefix: string): string {
    return text.split("\n").map((line) => prefix + line).join("\n");
}

type Span = { start: number; end: number };
type Piece = { text: string; spans: Span[] };

function renderSequenceMd(items: PMNode[], depth: number): string {
    return renderSequence(items, depth).map((piece) => piece.text).join("\n\n");
}

function renderSequence(items: PMNode[], depth: number): Piece[] {
    const blocks: Piece[] = [];
    const push = (text: string) => {
        if (text !== "") blocks.push({ text, spans: [{ start: 0, end: text.length }] });
    };
    for (let i = 0; i < items.length; i++) {
        const { inner, nested } = unwrapBlock(items[i]);
        if (!inner) {
            push(renderNestedMd(nested));
            continue;
        }

        const listType = itemListType(inner);
        if (listType) {
            const lines: string[] = [];
            const spans: Span[] = [];
            let offset = 0;
            let n = listType === "ordered" ? listStart(inner) - 1 : 0;
            while (i < items.length) {
                const item = unwrapBlock(items[i]);
                if (!item.inner || itemListType(item.inner) !== listType) break;
                const marker = listMarker(item.inner, n);
                let body: string;
                if (item.inner.type === "listItem") {
                    const bodyBlocks = renderSequenceMd(item.inner.content || [], depth + 1);
                    body = bodyBlocks.split("\n").map((l, idx) => (idx === 0 ? l : `  ${l}`)).join("\n").trim();
                } else {
                    body = inlineMd(item.inner.content).trim();
                }
                const nestedMd = renderNestedMd(item.nested);
                const indent = depth > 0 ? "  ".repeat(depth) : "";
                const itemText = `${indent}${marker}${body}${nestedMd ? `\n${indentLines(nestedMd, "  ")}` : ""}`;
                spans.push({ start: offset, end: offset + itemText.length });
                offset += itemText.length + 1;
                lines.push(itemText);
                n++;
                i++;
            }
            i--;
            blocks.push({ text: lines.join("\n"), spans });
            continue;
        }

        push(renderBlockMd(inner, nested, depth));
    }
    return blocks;
}

/** Body Markdown together with where each top-level block sits in it. */
export function noteMarkdownBlocks(items: PMNode[]): { markdown: string; spans: (Span | null)[] } {
    const pieces = renderSequence(items, 0);
    const spans: (Span | null)[] = [];
    let pieceIndex = 0;
    let spanIndex = 0;
    let offset = 0;
    for (const item of items) {
        const { inner, nested } = unwrapBlock(item);
        const rendered = inner ? (itemListType(inner) !== null || renderBlockMd(inner, nested, 0) !== "") : renderNestedMd(nested) !== "";
        if (!rendered) { spans.push(null); continue; }
        const piece = pieces[pieceIndex];
        const span = piece.spans[spanIndex];
        spans.push({ start: offset + span.start, end: offset + span.end });
        if (++spanIndex === piece.spans.length) {
            offset += piece.text.length + 2;
            pieceIndex++;
            spanIndex = 0;
        }
    }
    const raw = pieces.map((piece) => piece.text).join("\n\n");
    const lead = raw.length - raw.trimStart().length;
    const markdown = raw.trim();
    return {
        markdown,
        spans: spans.map((span) => span && {
            start: Math.max(0, span.start - lead),
            end: Math.min(markdown.length, Math.max(0, span.end - lead)),
        }),
    };
}

function renderBlockMd(inner: PMNode, nested: PMNode[], depth: number): string {
    let body = "";
    switch (inner.type) {
        case "paragraph":
            body = inlineMd(inner.content);
            break;
        case "heading": {
            const level = Math.min(6, Math.max(1, parseInt(inner.attrs?.level, 10) || 2));
            body = `${"#".repeat(level)} ${inlineMd(inner.content)}`;
            break;
        }
        case "quote": {
            const content = inlineMd(inner.content);
            body = content.split("\n").map((l) => `> ${l}`).join("\n");
            break;
        }
        case "blockquote": {
            const content = renderSequenceMd(inner.content || [], depth + 1);
            body = content.split("\n").map((l) => `> ${l}`).join("\n");
            break;
        }
        case "codeBlock": {
            const lang = String(inner.attrs?.language || "").replace(/[`\s]/g, "");
            const code = plainText(inner);
            const fence = "`".repeat(Math.max(3, longestBackticks(code) + 1));
            body = `${fence}${lang}\n${code}\n${fence}`;
            break;
        }
        case "divider":
        case "horizontalRule":
            body = "---";
            break;
        case "image": {
            const src = inner.attrs?.url || inner.attrs?.src || "";
            if (!src) break;
            const alt = inner.attrs?.caption || inner.attrs?.name || inner.attrs?.alt || "";
            body = `![${alt}](${src})`;
            const caption = inner.attrs?.caption;
            if (caption) body += `\n\n*${caption}*`;
            break;
        }
        case "table":
        case "blockTable": {
            const rows = (inner.content || []).filter((r) => r.type === "tableRow");
            const rowTexts = rows.map((r) => (r.content || []).map((c) => inlineMd(c.content).replace(/\|/g, "\\|").trim()));
            if (rowTexts.length > 0) {
                const width = Math.max(...rowTexts.map((r) => r.length));
                const pad = (r: string[]) => `| ${[...r, ...Array(width - r.length).fill("")].join(" | ")} |`;
                body = [pad(rowTexts[0]), `| ${Array(width).fill("---").join(" | ")} |`, ...rowTexts.slice(1).map(pad)].join("\n");
            }
            break;
        }
        case "hardBreak":
            body = "";
            break;
        default:
            body = inner.content?.some((child) => child.type === "text" || child.type === "link" || child.type === "hardBreak")
                ? inlineMd(inner.content)
                : renderSequenceMd(inner.content || [], depth + 1);
    }
    const sub = renderNestedMd(nested);
    if (sub) body = body ? `${body}\n\n${sub}` : sub;
    return body;
}

/** Convert stored BlockNote JSON to Markdown. */
export function noteContentToMarkdown(content: string | object | null | undefined): string {
    if (!content) return "";
    let doc: any = content;
    if (typeof content === "string") {
        try { doc = JSON.parse(content); } catch { return content.trim(); }
    }
    return renderSequenceMd(topLevelItems(doc), 0).trim();
}

/** Convert a note to Markdown with its independent title as a leading H1. */
export function buildMarkdown(title: string, content: string): string {
    const md = noteContentToMarkdown(content);
    const trimmedTitle = title.trim();
    const heading = trimmedTitle ? `# ${trimmedTitle}\n` : "";
    if (!md) return heading;
    return heading ? `${heading}\n${md}\n` : `${md}\n`;
}

function plainInline(node: PMNode): string {
    if (node.text) return node.text;
    if (node.type === "hardBreak") return "\n";
    return (node.content || []).map(plainInline).join("");
}

function plainBlocks(items: PMNode[], indent: string, out: string[]) {
    let number = 0;
    for (const item of items) {
        const { inner, nested } = unwrapBlock(item);
        const children = nested.flatMap((group) => group.content || []);
        if (!inner) { plainBlocks(children, indent, out); continue; }
        number = inner.type === "numberedListItem" ? (number ? number + 1 : listStart(inner)) : 0;
        const list = itemListType(inner);
        if (inner.type === "table" || inner.type === "blockTable") {
            const rows = (inner.content || []).filter((row) => row.type === "tableRow")
                .map((row) => indent + (row.content || []).map((cell) => plainInline(cell).trim()).join("\t"));
            if (rows.length) out.push(rows.join("\n"));
        } else if (inner.type === "image") {
            if (inner.attrs?.caption) out.push(indent + inner.attrs.caption);
        } else if (inner.type === "listItem" || inner.type === "blockquote") {
            plainBlocks(inner.content || [], indent, out);
        } else {
            const text = plainInline(inner);
            if (text.trim()) {
                const marker = !list ? "" : list === "ordered" ? `${number}. `
                    : list === "todo" ? (inner.attrs?.checked ? "☑ " : "☐ ") : "• ";
                out.push(indent + marker + text.replace(/\n/g, `\n${indent}`));
            }
        }
        if (children.length) plainBlocks(children, list ? `${indent}  ` : indent, out);
    }
}

/** Plain text of the note body, one block per line. */
export function noteContentToPlainText(content: string): string {
    if (!content) return "";
    let doc: unknown;
    try { doc = JSON.parse(content); } catch { return content.trim(); }
    const out: string[] = [];
    plainBlocks(topLevelItems(doc), "", out);
    return out.join("\n");
}

function absUrl(src: string): string {
    if (!src) return src;
    try { return new URL(src, window.location.origin).href; } catch { return src; }
}

const EXPORT_CSS = `
.kern-export {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
  color: #22252a;
  background: #ffffff;
  font-size: 15px;
  line-height: 1.75;
  box-sizing: border-box;
}
.kern-export > *:first-child { margin-top: 0; }
.kern-export h1 { font-size: 28px; font-weight: 700; line-height: 1.3; letter-spacing: -0.02em; margin: 1.1em 0 0.5em; }
.kern-export h2 { font-size: 22px; font-weight: 650; line-height: 1.35; margin: 1.1em 0 0.45em; }
.kern-export h3 { font-size: 18px; font-weight: 600; line-height: 1.4; margin: 1em 0 0.4em; }
.kern-export h4, .kern-export h5, .kern-export h6 { font-size: 16px; font-weight: 600; line-height: 1.4; margin: 1em 0 0.4em; }
.kern-export p { margin: 0.5em 0; }
.kern-export ul, .kern-export ol { margin: 0.5em 0; padding-left: 1.6em; }
.kern-export ul { list-style: disc; }
.kern-export ol { list-style: decimal; }
.kern-export li { margin: 0.25em 0; }
.kern-export li > p { margin: 0; }
.kern-export blockquote { border-left: 3px solid #d9d4c9; margin: 0.8em 0; padding: 0.1em 0 0.1em 1em; color: #6b6f76; font-style: italic; }
.kern-export blockquote p { margin: 0.2em 0; }
.kern-export code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: #f2f0eb; border-radius: 4px; padding: 0.12em 0.35em; font-size: 0.9em; }
.kern-export pre { background: #f7f5f1; border: 1px solid #e6e1d8; border-radius: 8px; padding: 12px 14px; overflow-x: auto; }
.kern-export pre code { background: transparent; padding: 0; }
.kern-export a { color: #2f6f9f; text-decoration: underline; }
.kern-export img { max-width: 100%; height: auto; border-radius: 6px; margin: 0.5em 0; }
.kern-export figure { margin: 0.8em 0; }
.kern-export figcaption { font-size: 13px; color: #7a7f87; margin-top: 0.35em; }
.kern-export hr { border: none; border-top: 1px solid #e2ddd3; margin: 1.2em 0; }
.kern-export table { border-collapse: collapse; width: 100%; margin: 0.8em 0; }
.kern-export th, .kern-export td { border: 1px solid #ddd7cc; padding: 6px 10px; text-align: left; vertical-align: top; }
.kern-export th { background: #f7f5f1; font-weight: 600; }
.kern-export ul.task-list { list-style: none; padding-left: 0.2em; }
`;

export function buildExportHtml(content: string, title: string): string {
    const body = renderContentHtml(content, { transformImageSrc: absUrl });
    const heading = title.trim() ? `<h1>${escapeHtml(title)}</h1>` : "";
    return `${heading}${body}`;
}

export function sanitizeFilename(name: string): string {
    return (name || "Untitled").replace(/[\\/:*?"<>|]/g, "-").trim().slice(0, 80) || "Untitled";
}

export function downloadBlob(filename: string, blob: Blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export function downloadText(filename: string, text: string, mime: string) {
    downloadBlob(filename, new Blob([text], { type: mime }));
}

function waitForImages(root: HTMLElement): Promise<void> {
    const images = Array.from(root.querySelectorAll("img"));
    return Promise.all(images.map((img) => new Promise<void>((resolve) => {
        if (img.complete) { resolve(); return; }
        img.onload = () => resolve();
        img.onerror = () => resolve();
        setTimeout(resolve, 4000);
    }))).then(() => undefined);
}

async function inlineImages(content: string) {
    const images = await fetchExportImages(noteMediaIds(content));
    const inlined = new Map<string, string>();
    for (const image of images.values()) inlined.set(image.id, await blobToDataUrl(image.blob));
    return (root: ParentNode) => {
        for (const img of root.querySelectorAll("img")) {
            img.loading = "eager";
            const id = mediaIdOf(img.getAttribute("src") || "");
            const data = id ? inlined.get(id) : undefined;
            if (data) img.src = data;
        }
    };
}

async function createExportNode(content: string, title: string): Promise<HTMLElement> {
    const applyImages = await inlineImages(content);
    const holder = document.createElement("div");
    holder.setAttribute("aria-hidden", "true");
    holder.style.cssText = "position:fixed;left:-20000px;top:0;width:840px;background:#fff;z-index:-1;";
    holder.innerHTML = `<style>${EXPORT_CSS}</style><div class="kern-export" style="width:840px;padding:48px 52px;">${buildExportHtml(content, title)}</div>`;
    // The renderer fetches images without cookies, so private ones are inlined here.
    applyImages(holder);
    document.body.appendChild(holder);
    if (document.fonts?.ready) await document.fonts.ready;
    await waitForImages(holder);
    return holder;
}

/** Export the note as PNG via html-to-image. */
export async function exportNoteImage(title: string, content: string) {
    const holder = await createExportNode(content, title);
    try {
        const { toBlob } = await import("html-to-image");
        const target = holder.querySelector<HTMLElement>(".kern-export")!;
        // The page's security policy blocks fetching data: URLs, so take the blob directly.
        const blob = await toBlob(target, { pixelRatio: 2, backgroundColor: "#ffffff", cacheBust: true, skipFonts: true });
        if (!blob) throw new Error("Image export failed");
        downloadBlob(`${sanitizeFilename(title)}.png`, blob);
    } finally {
        holder.remove();
    }
}

/**
 * Export as a paginated PDF with real text through the browser's print dialog,
 * where the reader picks "Save as PDF".
 */
export function exportNotePdf(title: string, content: string) {
    return printNote(title, content);
}

/** Print the note via a hidden iframe (also lets the user "Save as PDF"). */
export async function printNote(title: string, content: string) {
    const applyImages = await inlineImages(content);
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;";
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument!;
    doc.open();
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
html, body { margin: 0; padding: 0; background: #fff; }
${EXPORT_CSS}
.kern-export { padding: 0; width: auto; }
@page { size: A4; margin: 18mm 16mm; }
.kern-export { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.kern-export h1, .kern-export h2, .kern-export h3, .kern-export h4, .kern-export h5, .kern-export h6 { break-after: avoid; }
.kern-export p, .kern-export li { orphans: 3; widows: 3; }
.kern-export img, .kern-export figure, .kern-export blockquote, .kern-export tr { break-inside: avoid; }
.kern-export img { max-height: 240mm; object-fit: contain; }
.kern-export pre { white-space: pre-wrap; overflow-wrap: anywhere; overflow: visible; }
</style></head><body><div class="kern-export">${buildExportHtml(content, title)}</div></body></html>`);
    applyImages(doc);
    doc.close();
    let printed = false;
    const cleanup = () => setTimeout(() => iframe.remove(), 1500);
    const trigger = () => {
        if (printed) return;
        const win = iframe.contentWindow;
        if (!win) { cleanup(); return; }
        printed = true;
        // Browsers name the saved PDF after the top page's title.
        const previousTitle = document.title;
        document.title = sanitizeFilename(title);
        try { win.focus(); win.print(); } finally { document.title = previousTitle; cleanup(); }
    };
    iframe.onload = () => {
        const imgs = Array.from(doc.querySelectorAll("img"));
        let pending = imgs.length;
        const run = () => { if (pending <= 0) trigger(); };
        if (pending === 0) { trigger(); return; }
        const done = () => { pending--; run(); };
        imgs.forEach((img) => {
            if (img.complete) done();
            else { img.onload = done; img.onerror = done; setTimeout(done, 1500); }
        });
    };
    // Fallback in case onload doesn't fire
    setTimeout(() => { if (doc.readyState === "complete") void waitForImages(doc.body).then(trigger); }, 1200);
}

/** Export as a .docx document with its images embedded. */
export async function exportNoteWord(title: string, content: string) {
    const [{ buildDocx }, images] = await Promise.all([import("./docx-export"), fetchExportImages(noteMediaIds(content))]);
    const heading = title.trim() ? `<h1>${escapeHtml(title)}</h1>` : "";
    downloadBlob(`${sanitizeFilename(title)}.docx`, await buildDocx(heading + renderContentHtml(content), images));
}

export type ArchiveNote = { title: string; content: string; folder?: string };

/** A zip of Markdown notes laid out by folder, with their images alongside. */
export async function buildMarkdownArchive(notes: ArchiveNote[], loaded?: Map<string, ExportImage>): Promise<Blob> {
    const ids = new Set(notes.flatMap(note => noteMediaIds(note.content)));
    const [{ strToU8, zipSync }, images] = await Promise.all([
        import("fflate"),
        loaded ?? fetchExportImages(ids),
    ]);
    for (const id of ids) {
        if (!images.has(id)) throw Object.assign(new Error("Incomplete archive"), { code: "MISSING_EXPORT_MEDIA" });
    }
    const files: import("fflate").Zippable = {};
    for (const image of images.values()) {
        files[`assets/${image.id}.${image.ext}`] = [new Uint8Array(await image.blob.arrayBuffer()), { level: 0 }];
    }
    const taken = new Set<string>();
    for (const note of notes) {
        const dir = note.folder ? `${sanitizeFilename(note.folder)}/` : "";
        const base = sanitizeFilename(note.title);
        let path = `${dir}${base}.md`;
        for (let n = 2; taken.has(path.toLowerCase()); n++) path = `${dir}${base} (${n}).md`;
        taken.add(path.toLowerCase());
        const content = rewriteNoteImages(note.content, (id) => {
            const image = images.get(id);
            return image ? `${dir ? "../" : ""}assets/${id}.${image.ext}` : undefined;
        });
        files[path] = strToU8(buildMarkdown(note.title, content));
    }
    return new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], { type: "application/zip" });
}

/** Export Markdown, zipped with its images when the note has any. */
export async function exportNoteMarkdown(title: string, content: string) {
    const name = sanitizeFilename(title);
    const images = await fetchExportImages(noteMediaIds(content));
    if (!images.size) {
        downloadText(`${name}.md`, buildMarkdown(title, content), "text/markdown;charset=utf-8");
        return;
    }
    downloadBlob(`${name}.zip`, await buildMarkdownArchive([{ title, content }], images));
}
