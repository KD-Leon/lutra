// Pure BlockNote ProseMirror JSON -> safe HTML string renderer.
// Shared by the public page (server) and RSS feed so node mappings never drift.
// Uses plain string concatenation + escapeHtml only (no DOM, Workers-safe).

export function escapeHtml(str: string): string {
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function safeUrl(raw: string): string {
    const url = (raw || "").trim();
    if (/^javascript:/i.test(url) || /^data:/i.test(url) || /^vbscript:/i.test(url)) return "#";
    if (/^(https?:\/\/|mailto:|\/|#|\.)/i.test(url)) return url;
    return "#";
}

// Rewrite editor image src to its publicly-servable URL. Images stored as
// absolute media URLs (possibly with ?token=...) are normalized to the public
// no-auth path so reader pages never expose a private token and can load images.
export function resolvePublicImageSrc(src: string, userId: string, baseUrl = ""): string {
    const m = /\/api\/media\/([^/]+)\/file/.exec(src || "");
    if (m && userId) return `${baseUrl.replace(/\/$/, "")}/api/public/${userId}/media/${m[1]}/file`;
    return src;
}

type PMNode = { type?: string; attrs?: Record<string, any>; marks?: any[]; text?: string; content?: PMNode[] };

const LIST_TAGS: Record<string, "ul" | "ol"> = { bulletListItem: "ul", toggleListItem: "ul", numberedListItem: "ol" };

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

const COLORS: Record<string, [string, string]> = { gray: ["#676767", "#e8e8e8"], brown: ["#7b5540", "#f1e5df"], red: ["#994a37", "#ffdfd6"], orange: ["#8f5509", "#fbe3cd"], yellow: ["#796300", "#f0e8cb"], green: ["#48722d", "#ddeed4"], blue: ["#006d9a", "#cfedff"], purple: ["#6f549a", "#ece2ff"], pink: ["#904873", "#fddeee"] };
const DARK_COLORS: Record<string, [string, string]> = { gray: ["#a3a3a3", "#383838"], brown: ["#c79d86", "#473328"], red: ["#e69783", "#5a2619"], orange: ["#daa168", "#532d00"], yellow: ["#c2ad61", "#453700"], green: ["#92bc7c", "#254112"], blue: ["#6ab8e4", "#003d5b"], purple: ["#b7a0e4", "#3f2d5b"], pink: ["#dc94bc", "#542541"] };

/** Overrides the note colors for dark pages. */
export const DARK_NOTE_COLORS_CSS = Object.entries(DARK_COLORS).map(([name, [text, bg]]) => `--note-${name}:${text};--note-${name}-bg:${bg};`).join("");

function noteColor(value: unknown, background: boolean): string | null {
    if (typeof value !== "string" || !value || value === "default") return null;
    if (Object.hasOwn(COLORS, value)) {
        const [text, bg] = COLORS[value]!;
        return background ? `var(--note-${value}-bg, ${bg})` : `var(--note-${value}, ${text})`;
    }
    return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) ? value : null;
}

function alignAttr(attrs?: Record<string, any>): string {
    const styles: string[] = [];
    const a = attrs?.textAlignment;
    if (a === "center" || a === "right" || a === "justify") styles.push(`text-align:${a}`);
    const color = noteColor(attrs?.textColor, false);
    if (color) styles.push(`color:${color}`);
    const bg = noteColor(attrs?.backgroundColor, true);
    if (bg) styles.push(`background-color:${bg}`);
    return styles.length ? ` style="${styles.join(";")}"` : "";
}

function plainText(node: PMNode | null): string {
    if (!node) return "";
    if (node.text) return node.text;
    return (node.content || []).map(plainText).join("");
}

function listTagFor(type?: string): "ul" | "ol" | undefined {
    if (!type) return undefined;
    if (type === "listItem") return "ul";
    return LIST_TAGS[type];
}

function renderInline(nodes: PMNode[] | undefined): string {
    if (!Array.isArray(nodes)) return "";
    let html = "";
    for (const n of nodes) {
        if (!n || n.type === "blockGroup") continue;
        if (n.type === "hardBreak") { html += "<br>"; continue; }
        if (n.type === "text") {
            let text = escapeHtml(n.text || "");
            for (const mark of n.marks || []) {
                switch (mark.type) {
                    case "bold": text = `<strong>${text}</strong>`; break;
                    case "italic": text = `<em>${text}</em>`; break;
                    case "underline": text = `<u>${text}</u>`; break;
                    case "strike": text = `<s>${text}</s>`; break;
                    case "code": text = `<code>${text}</code>`; break;
                    case "textColor": {
                        const color = noteColor(mark.attrs?.stringValue, false);
                        if (color) text = `<span style="color:${color}">${text}</span>`;
                        break;
                    }
                    case "backgroundColor": {
                        const bg = noteColor(mark.attrs?.stringValue, true);
                        if (bg) text = `<span style="background-color:${bg}">${text}</span>`;
                        break;
                    }
                    case "link": text = `<a href="${escapeHtml(safeUrl(mark.attrs?.href || ""))}" rel="noopener nofollow">${text}</a>`; break;
                }
            }
            html += text;
        } else if (n.type === "link") {
            html += `<a href="${escapeHtml(safeUrl(n.attrs?.href || ""))}" rel="noopener nofollow">${renderInline(n.content)}</a>`;
        } else {
            html += renderInline(n.content);
        }
    }
    return html;
}

function renderNestedGroups(groups: PMNode[], transformImage?: (src: string) => string): string {
    const items: PMNode[] = [];
    for (const g of groups) if (Array.isArray(g.content)) items.push(...g.content);
    return items.length ? renderSequence(items, transformImage) : "";
}

function renderSequence(items: PMNode[], transformImage?: (src: string) => string): string {
    let html = "";
    for (let i = 0; i < items.length; i++) {
        const { inner } = unwrapBlock(items[i]);
        if (!inner) continue;

        if (inner.type === "checkListItem" || inner.type === "taskItem") {
            const lis: string[] = [];
            while (i < items.length) {
                const item = unwrapBlock(items[i]);
                if (!item.inner || (item.inner.type !== "checkListItem" && item.inner.type !== "taskItem")) break;
                const checked = item.inner.attrs?.checked ? " checked" : "";
                const sub = renderNestedGroups(item.nested, transformImage);
                lis.push(`<li${alignAttr(item.inner.attrs)}><input type="checkbox" disabled${checked}> ${renderInline(item.inner.content)}${sub}</li>`);
                i++;
            }
            i--;
            html += `<ul class="task-list">${lis.join("")}</ul>`;
            continue;
        }

        const tag = listTagFor(inner.type);
        if (tag) {
            const lis: string[] = [];
            while (i < items.length) {
                const item = unwrapBlock(items[i]);
                if (!item.inner || listTagFor(item.inner.type) !== tag) break;
                const sub = renderNestedGroups(item.nested, transformImage);
                const body = item.inner.type === "listItem"
                    ? renderSequence(item.inner.content || [], transformImage)
                    : renderInline(item.inner.content);
                lis.push(`<li${alignAttr(item.inner.attrs)}>${body}${sub}</li>`);
                i++;
            }
            i--;
            const start = parseInt(inner.attrs?.start, 10);
            html += `<${tag}${tag === "ol" && Number.isFinite(start) && start >= 0 && start !== 1 ? ` start="${start}"` : ""}>${lis.join("")}</${tag}>`;
            continue;
        }

        html += renderBlock(items[i], transformImage);
    }
    return html;
}

function renderBlock(node: PMNode, transformImage?: (src: string) => string): string {
    if (!node) return "";
    const { inner, nested } = unwrapBlock(node);
    if (!inner) return renderNestedGroups(nested, transformImage);
    const body = renderInnerEntity(inner, transformImage);
    const sub = renderNestedGroups(nested, transformImage);
    return body + sub;
}

function renderInnerEntity(inner: PMNode, transformImage?: (src: string) => string): string {
    switch (inner.type) {
        case "paragraph":
            return `<p${alignAttr(inner.attrs)}>${renderInline(inner.content) || "<br>"}</p>`;
        case "heading": {
            const level = Math.min(6, Math.max(1, parseInt(inner.attrs?.level, 10) || 2));
            return `<h${level}${alignAttr(inner.attrs)}>${renderInline(inner.content)}</h${level}>`;
        }
        case "quote":
            return `<blockquote${alignAttr(inner.attrs)}>${renderInline(inner.content)}</blockquote>`;
        case "blockquote":
            return `<blockquote>${renderSequence(inner.content || [], transformImage)}</blockquote>`;
        case "codeBlock":
            return `<pre><code>${escapeHtml(plainText(inner))}</code></pre>`;
        case "divider":
        case "horizontalRule":
            return "<hr>";
        case "image": {
            const rawSrc = inner.attrs?.url || inner.attrs?.src || "";
            if (!rawSrc) return "";
            const finalSrc = transformImage ? transformImage(rawSrc) : rawSrc;
            const safeSrc = safeUrl(finalSrc);
            if (safeSrc === "#") return "";
            const width = Math.round(Number(inner.attrs?.previewWidth));
            const sized = width > 0 && width < 10000;
            const align = inner.attrs?.textAlignment;
            const caption = inner.attrs?.caption;
            const styles: string[] = [];
            if (sized) styles.push(`width:${width}px`, "max-width:100%", "height:auto");
            if (!caption && (align === "center" || align === "right")) styles.push("display:block", align === "center" ? "margin-left:auto;margin-right:auto" : "margin-left:auto");
            const img = `<img src="${escapeHtml(safeSrc)}" alt="${escapeHtml(caption || inner.attrs?.name || inner.attrs?.alt || "")}"${sized ? ` width="${width}"` : ""}${styles.length ? ` style="${styles.join(";")}"` : ""} loading="lazy" />`;
            const figureAlign = align === "center" || align === "right" ? ` style="text-align:${align}"` : "";
            return caption ? `<figure${figureAlign}>${img}<figcaption>${escapeHtml(caption)}</figcaption></figure>` : img;
        }
        case "table":
        case "blockTable": {
            const rows = (inner.content || []).filter((r) => r.type === "tableRow");
            const body = rows.map((r) => {
                const cells = (r.content || []).map((c) => {
                    const tag = c.type === "tableHeader" ? "th" : "td";
                    const cs = parseInt(c.attrs?.colspan, 10) || 1;
                    const rs = parseInt(c.attrs?.rowspan, 10) || 1;
                    const attrs = `${cs > 1 ? ` colspan="${Math.min(50, cs)}"` : ""}${rs > 1 ? ` rowspan="${Math.min(50, rs)}"` : ""}${alignAttr(c.attrs)}`;
                    const content = renderSequence(c.content || [], transformImage);
                    return `<${tag}${attrs}>${content || "<br>"}</${tag}>`;
                }).join("");
                return `<tr>${cells}</tr>`;
            }).join("");
            return `<table><tbody>${body}</tbody></table>`;
        }
        case "hardBreak":
            return "<br>";
        case "text":
            return renderInline([inner]);
        default:
            if (inner.content?.some((child) => child.type === "text" || child.type === "link" || child.type === "hardBreak")) {
                return `<p${alignAttr(inner.attrs)}>${renderInline(inner.content)}</p>`;
            }
            return renderSequence(inner.content || [], transformImage);
    }
}

export function renderContentHtml(
    content: string,
    options?: { transformImageSrc?: (src: string) => string; maxBlocks?: number }
): string {
    try {
        const doc = typeof content === "string" ? JSON.parse(content) : content;
        if (!doc) return "";
        const blocks = topLevelItems(doc);
        return renderSequence(options?.maxBlocks == null ? blocks : blocks.slice(0, options.maxBlocks), options?.transformImageSrc);
    } catch {
        return escapeHtml(content || "");
    }
}
