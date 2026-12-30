// Shared, dependency-free derivation of a note's body preview and search text
// from its TipTap JSON. Titles live in their own `notes.title` column and never
// derive from body blocks.

type TipTapNode = { type?: string; attrs?: { level?: number | string; url?: string; src?: string }; text?: string; content?: TipTapNode[] };

export const DEFAULT_NOTE_TITLE = "Untitled";

export function isDefaultNoteTitle(title: string | null | undefined): boolean {
	const trimmed = title?.trim();
	return !trimmed || trimmed === DEFAULT_NOTE_TITLE;
}

export function normalizeNoteTitle(title: string | null | undefined): string {
	return (title ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Remove a leading H1 only when it is the legacy title heading duplicating
 * `title`. Body paragraphs are never removed.
 */
export function withoutDuplicateTitleHeading(content: string, title: string): string {
    const trimmedTitle = normalizeNoteTitle(title);
    if (!trimmedTitle || trimmedTitle === DEFAULT_NOTE_TITLE) return content;
    try {
        const doc = JSON.parse(content);
        const group = doc?.type === "doc" && Array.isArray(doc.content) && doc.content[0]?.type === "blockGroup" ? doc.content[0] : null;
        const containers: any[] | undefined = group ? group.content : (Array.isArray(doc?.content) ? doc.content : undefined);
        if (!Array.isArray(containers) || !containers.length) return content;
        const firstContainer = containers[0];
        const firstBlock = firstContainer?.type === "blockContainer" ? firstContainer.content?.[0] : firstContainer;
        if (firstBlock?.type !== "heading") return content;
        if (firstContainer?.type === "blockContainer" && firstContainer.content?.length !== 1) return content;
        if (blockOwnText(firstBlock) !== trimmedTitle) return content;
        const rest = containers.slice(1);
        if (!rest.length) return content;
        return JSON.stringify({ ...doc, content: group ? [{ ...group, content: rest }, ...doc.content.slice(1)] : rest });
    } catch {
        return content;
    }
}

function inlineText(node: TipTapNode): string {
    if (node.text) return node.text;
    if (!node.content) return "";
    // Ignore nested child block groups (they are separate blocks in the list).
    return node.content.filter((c) => c.type !== "blockGroup").map(inlineText).join("");
}

// Collect entity blocks in document order, unwrapping BlockNote's layout
// wrappers (doc -> blockGroup -> blockContainer -> entityBlock [+ blockGroup]).
// Bare non-wrapper nodes are also accepted as entity blocks (backward-friendly).
function collectEntityBlocks(node: TipTapNode, out: TipTapNode[]): void {
    if (!node) return;
    if (node.type === "doc" || node.type === "blockGroup") {
        for (const child of node.content ?? []) collectEntityBlocks(child, out);
        return;
    }
    if (node.type === "blockContainer") {
        for (const child of node.content ?? []) {
            if (child.type === "blockGroup") collectEntityBlocks(child, out);
            else out.push(child);
        }
        return;
    }
    out.push(node);
}

function getEntityBlocks(doc: TipTapNode | TipTapNode[] | null): TipTapNode[] {
    if (!doc) return [];
    const out: TipTapNode[] = [];
    if (Array.isArray(doc)) {
        for (const block of doc) {
            // Partial Block[] snapshots carry `type` + `content` inline or `children` for nested blocks.
            out.push(block);
            if (Array.isArray((block as any).children) && (block as any).children.length) {
                collectEntityBlocks({ type: "doc", content: (block as any).children }, out);
            }
        }
        return out;
    }
    collectEntityBlocks(doc, out);
    return out;
}

function blockOwnText(block: TipTapNode): string {
    return inlineText(block).replace(/\s+/g, " ").trim();
}

export function getFirstHeadingText(content: string | object | null | undefined): { text: string; isFirstBlock: boolean } | null {
    if (!content) return null;
    let doc: TipTapNode | null = null;
    try {
        doc = typeof content === "string" ? JSON.parse(content) : (content as TipTapNode);
    } catch {
        return null;
    }
    const entities = getEntityBlocks(doc);
    const first = entities[0];
    if (!first || first.type !== "heading") return { text: "", isFirstBlock: false };
    const text = blockOwnText(first);
    return { text, isFirstBlock: true };
}

/**
 * Short body snippet for list rows and excerpts: the first few non-empty body
 * blocks joined together, truncated to 160 chars.
 */
export function deriveBodyPreview(
    content: string | object | null | undefined,
): string {
    let doc: TipTapNode | null = null;
    try {
        doc = typeof content === "string"
            ? (content ? (JSON.parse(content) as TipTapNode) : null)
            : (content as TipTapNode | null);
    } catch {
        doc = null;
    }

    const entities = getEntityBlocks(doc as TipTapNode | TipTapNode[]);
    const lines: string[] = [];
    for (const b of entities) {
        const t = blockOwnText(b);
        if (t) lines.push(t);
        if (lines.length >= 6) break;
    }
    return lines.join("  ·  ").slice(0, 160);
}

/** All non-empty entity block texts in order (used by OG images, version diffs). */
export function getEntityBlockTexts(content: string | object | null | undefined): string[] {
    if (!content) return [];
    let parsed: any = content;
    if (typeof content === "string") {
        try { parsed = JSON.parse(content); } catch { return [content.trim()].filter(Boolean); }
    }
    const entities = getEntityBlocks(parsed);
    const out: string[] = [];
    for (const block of entities) {
        const t = blockOwnText(block);
        if (t) out.push(t);
    }
    return out;
}

export function isEmptyDoc(content: string | object | null | undefined): boolean {
    if (!content) return true;
    let doc: TipTapNode;
    try {
        doc = typeof content === "string" ? JSON.parse(content) : content;
    } catch {
        return true;
    }
    return !getEntityBlocks(doc).some(block => blockOwnText(block) ||
        (block.type === "image" && (block.attrs?.url || block.attrs?.src)));
}

// Bodies larger than this are truncated in the search index. A note long enough
// to hit it is not a note anyone full-text searches past the first 200k chars.
const SEARCH_TEXT_MAX = 200_000;

/**
 * Flattens a note's body into plain text for the full-text index, keeping every
 * block rather than just the snippet shown in a list row.
 */
export function deriveSearchText(content: string | object | null | undefined): string {
    let doc: TipTapNode | null = null;
    try {
        doc = typeof content === "string"
            ? (content ? (JSON.parse(content) as TipTapNode) : null)
            : (content as TipTapNode | null);
    } catch {
        doc = null;
    }
    if (!doc) return "";

    const parts: string[] = [];
    let length = 0;
    const walk = (node: TipTapNode) => {
        if (length >= SEARCH_TEXT_MAX) return;
        if (node.text) {
            parts.push(node.text);
            length += node.text.length;
        }
        for (const child of node.content ?? []) walk(child);
    };
    walk(doc);
    return parts.join(" ").replace(/\s+/g, " ").trim().slice(0, SEARCH_TEXT_MAX);
}

/**
 * Every derived column a note row needs, computed in one pass. Write paths use
 * this instead of calling the derivers separately so `preview` and `search_text`
 * can never drift apart.
 */
export function deriveNoteFields(content: string | object | null | undefined): {
    preview: string;
    searchText: string;
} {
    return { preview: deriveBodyPreview(content), searchText: deriveSearchText(content) };
}

/** Counts each CJK character as a word. */
export function countWords(text: string): number {
    const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
    const characters = text.match(cjk)?.length ?? 0;
    const words = text.replace(cjk, " ").match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)?.length ?? 0;
    return characters + words;
}
