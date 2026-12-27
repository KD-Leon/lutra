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

function inline(nodes: PhrasingContent[], marks: Mark[] = []): Node[] {
    return nodes.flatMap((node): Node[] => {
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
    });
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

function blocks(nodes: RootContent[]): Node[] {
    return nodes.flatMap((node): Node[] => {
        switch (node.type) {
            case "paragraph": return [container("paragraph", inline(node.children))];
            case "heading": return [container("heading", inline(node.children), { level: node.depth })];
            case "thematicBreak": return [container("divider", [])];
            case "code": return [container("codeBlock", text(node.value), { language: node.lang || "text" })];
            case "blockquote": return node.children.flatMap(child => child.type === "paragraph"
                ? [container("quote", inline(child.children))] : blocks([child]));
            case "list": return node.children.map((item, index) => {
                const [first, ...rest] = item.children;
                const lead = first?.type === "paragraph" ? inline(first.children) : [];
                const nested = blocks(first?.type === "paragraph" ? rest : item.children);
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
    });
}

/** Build a stored note from a title and Markdown. The title becomes the first heading, as in the editor. */
export function markdownToNoteContent(title: string, markdown: string): string {
    const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
    const [first] = tree.children;
    const repeatsTitle = first?.type === "heading" && first.depth === 1 && plain(first).trim() === title;
    const body = blocks(repeatsTitle ? tree.children.slice(1) : tree.children);
    return JSON.stringify({
        type: "doc",
        content: [{
            type: "blockGroup",
            content: [container("heading", text(title), { level: 1 }), ...(body.length ? body : [container("paragraph", [])])],
        }],
    });
}
