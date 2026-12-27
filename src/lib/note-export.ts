// Note export helpers: Markdown conversion, print/PDF/Word/Image rendering.
// Works off the BlockNote ProseMirror JSON stored on the note.

import { renderContentHtml, escapeHtml } from "./content-html";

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

function inlineMd(nodes: PMNode[] | undefined): string {
    if (!Array.isArray(nodes)) return "";
    let out = "";
    for (const n of nodes) {
        if (!n || n.type === "blockGroup") continue;
        if (n.type === "hardBreak") { out += "  \n"; continue; }
        if (n.type === "text") {
            let text = escapeMd(n.text || "");
            for (const mark of n.marks || []) {
                switch (mark.type) {
                    case "bold": text = `**${text}**`; break;
                    case "italic": text = `*${text}*`; break;
                    case "strike": text = `~~${text}~~`; break;
                    case "underline": text = `<u>${text}</u>`; break;
                    case "code": text = `\`${n.text || ""}\``; break;
                    case "link": text = `[${text}](${mark.attrs?.href || ""})`; break;
                }
            }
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

function itemListType(inner: PMNode): string | null {
    if (inner.type === "taskItem" || inner.type === "checkListItem") return "todo";
    if (inner.type === "numberedListItem") return "ordered";
    if (inner.type === "bulletListItem" || inner.type === "listItem") return "bullet";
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

function renderSequenceMd(items: PMNode[], depth: number): string {
    const blocks: string[] = [];
    for (let i = 0; i < items.length; i++) {
        const { inner, nested } = unwrapBlock(items[i]);
        if (!inner) {
            const sub = renderNestedMd(nested);
            if (sub) blocks.push(sub);
            continue;
        }

        const listType = itemListType(inner);
        if (listType) {
            const lines: string[] = [];
            let n = 0;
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
                lines.push(`${indent}${marker}${body}`);
                if (nestedMd) {
                    lines.push(indentLines(nestedMd, "  "));
                }
                n++;
                i++;
            }
            i--;
            blocks.push(lines.join("\n"));
            continue;
        }

        blocks.push(renderBlockMd(inner, nested, depth));
    }
    return blocks.filter((b) => b !== "").join("\n\n");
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
            const lang = inner.attrs?.language || "";
            body = `\`\`\`${lang}\n${plainText(inner)}\n\`\`\``;
            break;
        }
        case "divider":
        case "horizontalRule":
            body = "---";
            break;
        case "image": {
            const src = inner.attrs?.url || inner.attrs?.src || "";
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
            body = renderSequenceMd(inner.content || [], depth + 1);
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

/** Convert stored BlockNote JSON to Markdown including the note title when missing. */
export function buildMarkdown(title: string, content: string): string {
    const md = noteContentToMarkdown(content);
    if (!md) return title ? `# ${title}\n` : "";
    const firstLine = md.split("\n")[0] || "";
    if (title && firstLine.replace(/^#+\s*/, "").trim() !== title.trim()) {
        return `# ${title}\n\n${md}\n`;
    }
    return `${md}\n`;
}

/** Plain text of the note body (browser DOM based). */
export function noteContentToPlainText(content: string): string {
    const html = renderContentHtml(content);
    if (typeof document === "undefined") return html.replace(/<[^>]+>/g, "");
    const div = document.createElement("div");
    div.innerHTML = html;
    return (div.innerText || div.textContent || "").trim();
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
.kern-export p { margin: 0.5em 0; }
.kern-export ul, .kern-export ol { margin: 0.5em 0; padding-left: 1.6em; }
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
    if (body.trim()) return body;
    return title ? `<h1>${escapeHtml(title)}</h1>` : "";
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

async function createExportNode(content: string, title: string): Promise<HTMLElement> {
    const holder = document.createElement("div");
    holder.setAttribute("aria-hidden", "true");
    holder.style.cssText = "position:fixed;left:-20000px;top:0;width:840px;background:#fff;z-index:-1;";
    holder.innerHTML = `<style>${EXPORT_CSS}</style><div class="kern-export" style="width:840px;padding:48px 52px;">${buildExportHtml(content, title)}</div>`;
    document.body.appendChild(holder);
    if (document.fonts?.ready) await document.fonts.ready;
    await waitForImages(holder);
    return holder;
}

/** Export the note as PNG via html-to-image. */
export async function exportNoteImage(title: string, content: string) {
    const holder = await createExportNode(content, title);
    try {
        const { toPng } = await import("html-to-image");
        const target = holder.querySelector<HTMLElement>(".kern-export")!;
        const dataUrl = await toPng(target, { pixelRatio: 2, backgroundColor: "#ffffff", cacheBust: true });
        const res = await fetch(dataUrl);
        const blob = await res.blob();
        downloadBlob(`${sanitizeFilename(title)}.png`, blob);
    } finally {
        holder.remove();
    }
}

/** Export the note as a single-page PDF (rasterized via html-to-image + jsPDF). */
export async function exportNotePdf(title: string, content: string) {
    const holder = await createExportNode(content, title);
    try {
        const { toPng } = await import("html-to-image");
        const { jsPDF } = await import("jspdf");
        const target = holder.querySelector<HTMLElement>(".kern-export")!;
        const dataUrl = await toPng(target, { pixelRatio: 2, backgroundColor: "#ffffff", cacheBust: true });
        const width = target.offsetWidth;
        const height = target.offsetHeight;
        const pdf = new jsPDF({ orientation: width > height ? "l" : "p", unit: "px", format: [width, height], hotfixes: ["px_scaling"] });
        pdf.addImage(dataUrl, "PNG", 0, 0, width, height);
        pdf.save(`${sanitizeFilename(title)}.pdf`);
    } finally {
        holder.remove();
    }
}

/** Print the note via a hidden iframe (also lets the user "Save as PDF"). */
export function printNote(title: string, content: string) {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;";
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument!;
    doc.open();
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
@page { margin: 18mm 16mm; }
html, body { margin: 0; padding: 0; background: #fff; }
${EXPORT_CSS}
.kern-export { padding: 0; width: auto; }
</style></head><body><div class="kern-export">${buildExportHtml(content, title)}</div></body></html>`);
    doc.close();
    let printed = false;
    const cleanup = () => setTimeout(() => iframe.remove(), 1500);
    const trigger = () => {
        if (printed) return;
        const win = iframe.contentWindow;
        if (!win) { cleanup(); return; }
        printed = true;
        try { win.focus(); win.print(); } finally { cleanup(); }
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
    setTimeout(() => { if (doc.readyState === "complete") trigger(); }, 1200);
}

/** Export as a Word-compatible .doc document (HTML with Office namespaces). */
export function exportNoteWord(title: string, content: string) {
    const html = `<!doctype html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>${EXPORT_CSS} .kern-export { padding: 0; }</style>
</head><body><div class="kern-export">${buildExportHtml(content, title)}</div></body></html>`;
    downloadBlob(`${sanitizeFilename(title)}.doc`, new Blob(["\ufeff", html], { type: "application/msword;charset=utf-8" }));
}
