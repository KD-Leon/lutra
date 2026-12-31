import { type KnownImages, markdownChunks, markdownToBlocks } from "../lib/markdown-note";
import { noteMarkdownBlocks } from "../lib/note-export";

type Node = { type?: string; attrs?: Record<string, any>; text?: string; content?: Node[] };

/** Replace `remove` top-level blocks at `index` with `insert`. */
export type BlockSplice = { index: number; remove: number; insert: Node[] };

function collectImages(nodes: Node[], images = new Map<string, Node>()) {
    for (const node of nodes) {
        if (node.type === "image" && typeof node.attrs?.url === "string" && node.attrs.url) images.set(node.attrs.url, node);
        if (node.content) collectImages(node.content, images);
    }
    return images;
}

const innerType = (node: Node | undefined) => node?.content?.find(child => child.type !== "blockGroup")?.type;

/** List numbers shift when an earlier item goes, so they are not part of a block's identity. */
const matchKey = (text: string) => text.replace(/^\d+[.)](?=\s|$)/, "1.");

const STYLE_ATTRS = ["textColor", "backgroundColor", "textAlignment"];

/** An edited block keeps its id and styling when it stays the same kind of block. */
function keepStyle(previous: Node, next: Node) {
    const was = previous.content?.[0], now = next.content?.[0];
    if (was?.type === "toggleListItem" && now?.type === "bulletListItem") now.type = "toggleListItem";
    if (!was || !now || was.type !== now.type || previous.type !== "blockContainer") return;
    if (was.type === "heading" && was.attrs?.isToggleable) now.attrs = { ...now.attrs, isToggleable: was.attrs.isToggleable };
    if (previous.attrs?.id) next.attrs = { ...next.attrs, id: previous.attrs.id };
    for (const key of STYLE_ATTRS) {
        if (was.attrs?.[key] != null) now.attrs = { ...now.attrs, [key]: was.attrs[key] };
    }
}

/**
 * Work out which top-level blocks change when the body becomes `next`.
 * Blocks whose Markdown is untouched are left alone, so comments, colors and
 * images in them survive the edit.
 */
export function planBodyEdit(items: Node[], next: string, uploaded?: KnownImages): BlockSplice[] {
    const { markdown, spans } = noteMarkdownBlocks(items);
    const target = next.replace(/\r\n?/g, "\n").trim();
    if (target === markdown) return [];

    const old = spans.flatMap((span, index) => span ? [{ index, text: markdown.slice(span.start, span.end).trim() }] : []);
    const images = collectImages(items, new Map<string, Node>(uploaded)) as KnownImages;

    // Chunks of the new body, merging those that together form one old block,
    // such as an image with its caption or a paragraph with nested children.
    const chunks = markdownChunks(target);
    const known = new Set(old.map(block => block.text));
    const firstLine = (text: string) => text.slice(0, text.indexOf("\n") < 0 ? text.length : text.indexOf("\n"));
    const longest = new Map<string, number>();
    for (const { text } of old) {
        if (text.includes("\n")) longest.set(firstLine(text), Math.max(longest.get(firstLine(text)) ?? 0, text.length));
    }
    const fresh: { start: number; end: number; text: string }[] = [];
    for (let i = 0; i < chunks.length; i++) {
        const { start } = chunks[i];
        let last = i;
        const limit = longest.get(firstLine(target.slice(start, chunks[i].end).trim())) ?? 0;
        for (let j = i + 1; j < chunks.length && chunks[j].end - start <= limit + 2; j++) {
            if (known.has(target.slice(start, chunks[j].end).trim())) last = j;
        }
        const { end } = chunks[last];
        fresh.push({ start, end, text: target.slice(start, end).trim() });
        i = last;
    }

    const matches = matchBlocks(old.map(block => matchKey(block.text)), fresh.map(chunk => matchKey(chunk.text)));
    const splices: BlockSplice[] = [];
    let o = 0, f = 0;
    for (const [mo, mf] of [...matches, [old.length, fresh.length] as const]) {
        if (mo > o || mf > f) {
            const from = o < old.length ? old[o].index : old.length ? old[old.length - 1].index + 1 : 0;
            const to = mo > o ? old[mo - 1].index + 1 : from;
            const insert = mf > f ? markdownToBlocks(target.slice(fresh[f].start, fresh[mf - 1].end), images) as Node[] : [];
            const before = items[from - 1];
            const first = insert[0]?.content?.[0];
            if (first?.type === "numberedListItem" && innerType(before) === "numberedListItem") delete first.attrs;
            if (to - from === 1 && insert.length === 1) keepStyle(items[from], insert[0]);
            if (to > from || insert.length) splices.push({ index: from, remove: to - from, insert });
        }
        o = mo + 1;
        f = mf + 1;
    }
    return splices;
}

/** Longest common subsequence of block texts, falling back to prefix and suffix on very large notes. */
function matchBlocks(a: string[], b: string[]): (readonly [number, number])[] {
    const pairs: (readonly [number, number])[] = [];
    let head = 0;
    while (head < a.length && head < b.length && a[head] === b[head]) pairs.push([head, head++]);
    let tail = 0;
    while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
    const n = a.length - head - tail, m = b.length - head - tail;
    if (n && m && n * m <= 4_000_000) {
        const width = m + 1;
        const table = new Uint32Array((n + 1) * width);
        for (let i = n - 1; i >= 0; i--) {
            for (let j = m - 1; j >= 0; j--) {
                table[i * width + j] = a[head + i] === b[head + j]
                    ? table[(i + 1) * width + j + 1] + 1
                    : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
            }
        }
        let i = 0, j = 0;
        while (i < n && j < m) {
            if (a[head + i] === b[head + j]) pairs.push([head + i++, head + j++]);
            else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i++;
            else j++;
        }
    }
    for (let k = tail; k > 0; k--) pairs.push([a.length - k, b.length - k]);
    return pairs;
}
