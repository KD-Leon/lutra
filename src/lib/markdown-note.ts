import type { Nodes, PhrasingContent, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

type Mark = { type: string; attrs?: Record<string, unknown> };
type Node = { type: string; attrs?: Record<string, unknown>; marks?: Mark[]; text?: string; content?: Node[] };

function text(value: string, marks: Mark[] = []): Node[] {
    if (!value) return [];
    return [marks.length ? { type: "text", text: value, marks } : { type: "text", text: value }];
}

function safeHref(url: string) {
    return /^(https?:\/\/|mailto:)/i.test(url) ? url : null;
}

function withMark(marks: Mark[], mark: Mark) {
    return marks.some(existing => existing.type === mark.type) ? marks : [...marks, mark];
}

const HTML_MARKS: Record<string, string> = { u: "underline", ins: "underline", strong: "bold", b: "bold", em: "italic", i: "italic", del: "strike", s: "strike" };

function htmlTag(node: PhrasingContent): { mark: string; close: boolean } | null {
    if (node.type !== "html") return null;
    const match = /^<(\/?)([a-z]+)>$/i.exec(node.value.trim());
    const mark = match && HTML_MARKS[match[2]!.toLowerCase()];
    return mark ? { mark, close: !!match![1] } : null;
}

function inline(nodes: PhrasingContent[], marks: Mark[] = []): Node[] {
    const out: Node[] = [];
    for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i]!;
        const tag = htmlTag(node);
        if (tag && !tag.close) {
            let depth = 0;
            const end = nodes.findIndex((other, j) => {
                if (j <= i) return false;
                const t = htmlTag(other);
                if (t?.mark !== tag.mark) return false;
                if (!t.close) depth++;
                else if (depth-- === 0) return true;
                return false;
            });
            if (end > i) {
                out.push(...inline(nodes.slice(i + 1, end), withMark(marks, { type: tag.mark })));
                i = end;
                continue;
            }
        }
        out.push(...inlineNode(node, marks));
    }
    return out;
}

function inlineNode(node: PhrasingContent, marks: Mark[]): Node[] {
    switch (node.type) {
        case "text": return text(node.value.replace(/\s*\n\s*/g, " "), marks);
        case "html": return text(node.value, marks);
        case "break": return [{ type: "hardBreak" }];
        // BlockNote's code mark excludes every other mark.
        case "inlineCode": return text(node.value, [{ type: "code" }]);
        case "strong": return inline(node.children, withMark(marks, { type: "bold" }));
        case "emphasis": return inline(node.children, withMark(marks, { type: "italic" }));
        case "delete": return inline(node.children, withMark(marks, { type: "strike" }));
        case "link": {
            const href = safeHref(node.url);
            return inline(node.children, href ? withMark(marks, { type: "link", attrs: { href } }) : marks);
        }
        // Images become links: an embedded remote image would be requested
        // as soon as the note opens, which could leak data written by an AI.
        case "image": {
            const href = safeHref(node.url);
            return text(node.alt || node.url, href ? withMark(marks, { type: "link", attrs: { href } }) : marks);
        }
        default: return text(plain(node), marks);
    }
}

function plain(node: Nodes): string {
    if ("value" in node) return node.value;
    if ("children" in node) return (node.children as Nodes[]).map(plain).join("");
    if ("alt" in node && node.alt) return node.alt;
    return "label" in node && node.label ? node.label : "";
}

function container(type: string, content: Node[], attrs?: Record<string, unknown>, children: Node[] = []): Node {
    const block: Node = { type, ...(attrs && { attrs }), ...(content.length && { content }) };
    return {
        type: "blockContainer",
        attrs: { id: crypto.randomUUID() },
        content: children.length ? [block, { type: "blockGroup", content: children }] : [block],
    };
}

export function clippingContent(selection: string, href: string) {
    const paragraphs = selection.split(/\r?\n/).filter(Boolean).map(line => container("paragraph", text(line)));
    paragraphs.push(container("paragraph", text(href, [{ type: "link", attrs: { href } }])));
    return JSON.stringify({ type: "doc", content: [{ type: "blockGroup", content: paragraphs }] });
}

export type KnownImages = Map<string, Node>;

function knownImage(node: RootContent, images: KnownImages | undefined) {
    if (!images || node.type !== "paragraph") return null;
    const children = node.children.filter(child => !(child.type === "text" && !child.value.trim()));
    const [only] = children;
    return children.length === 1 && only.type === "image" ? images.get(only.url) ?? null : null;
}

function blocks(nodes: RootContent[], images?: KnownImages): Node[] {
    const out: Node[] = [];
    for (let i = 0; i < nodes.length; i++) {
        const image = knownImage(nodes[i], images);
        if (image) {
            const block = structuredClone(image);
            const caption = block.attrs?.caption;
            const next = nodes[i + 1];
            if (caption && next?.type === "paragraph" && next.children.length === 1 && next.children[0].type === "emphasis" && plain(next) === caption) i++;
            out.push({ type: "blockContainer", attrs: { id: crypto.randomUUID() }, content: [block] });
            continue;
        }
        out.push(...block(nodes[i], images));
    }
    return out;
}

function block(node: RootContent, images?: KnownImages): Node[] {
    switch (node.type) {
        case "paragraph": return [container("paragraph", inline(node.children))];
        case "heading": return [container("heading", inline(node.children), { level: node.depth })];
        case "thematicBreak": return [container("divider", [])];
        case "code": return [container("codeBlock", text(node.value), { language: node.lang || "text" })];
        case "blockquote": return node.children.flatMap(child => child.type === "paragraph"
            ? [container("quote", inline(child.children))] : blocks([child], images));
        case "list": return node.children.map((item, index) => {
            const [first, ...rest] = item.children;
            const lead = first?.type === "paragraph" ? inline(first.children) : [];
            const nested = blocks(first?.type === "paragraph" ? rest : item.children, images);
            if (typeof item.checked === "boolean") return container("checkListItem", lead, { checked: item.checked }, nested);
            if (!node.ordered) return container("bulletListItem", lead, undefined, nested);
            const start = index === 0 && node.start && node.start !== 1 ? { start: node.start } : undefined;
            return container("numberedListItem", lead, start, nested);
        });
        case "table": {
            const width = Math.max(1, ...node.children.map(row => row.children.length));
            const rows = node.children.map((row, rowIndex): Node => ({
                type: "tableRow",
                content: Array.from({ length: width }, (_, column): Node => {
                    const content = inline(row.children[column]?.children ?? []);
                    return {
                        type: rowIndex === 0 ? "tableHeader" : "tableCell",
                        content: [{ type: "tableParagraph", ...(content.length && { content }) }],
                    };
                }),
            }));
            return [container("table", rows)];
        }
        case "definition": return [];
        default: {
            const value = plain(node);
            return value ? [container("paragraph", text(value))] : [];
        }
    }
}

/** Split Markdown into its top-level blocks, keeping each list item separate. */
export function markdownChunks(markdown: string): { start: number; end: number }[] {
    const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
    const chunks: { start: number; end: number }[] = [];
    const add = (node: Nodes) => {
        const start = node.position?.start.offset, end = node.position?.end.offset;
        if (start !== undefined && end !== undefined) chunks.push({ start, end });
    };
    for (const node of tree.children) {
        if (node.type === "list") node.children.forEach(add);
        else add(node);
    }
    return chunks;
}

/** Body blocks from Markdown. Images already in the note keep their original block. */
export function markdownToBlocks(markdown: string, images?: KnownImages): Node[] {
    const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
    return blocks(tree.children, images);
}

/** Build stored body content from Markdown; the title lives in the separate title field. */
export function markdownToNoteContent(title: string, markdown: string, images?: KnownImages): string {
    const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
    const [first] = tree.children;
    const repeatsTitle = first?.type === "heading" && first.depth === 1 && plain(first).trim() === title.trim();
    const body = blocks(repeatsTitle ? tree.children.slice(1) : tree.children, images);
    return JSON.stringify({
        type: "doc",
        content: [{
            type: "blockGroup",
            content: body.length ? body : [container("paragraph", [])],
        }],
    });
}

/** The leading level-one heading and the image URLs of a Markdown file. */
export function inspectMarkdown(markdown: string): { title: string; images: { url: string; alt: string }[] } {
    const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
    const [first] = tree.children;
    const images: { url: string; alt: string }[] = [];
    const visit = (node: Nodes) => {
        if (node.type === "image") images.push({ url: node.url, alt: node.alt || "" });
        if ("children" in node) (node.children as Nodes[]).forEach(visit);
    };
    visit(tree);
    return { title: first?.type === "heading" && first.depth === 1 ? plain(first).trim() : "", images };
}
