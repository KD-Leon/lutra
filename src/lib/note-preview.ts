// Shared, dependency-free derivation of a note's display name + preview from
// its TipTap JSON. Used both server-side (DO list endpoint, debounced save) and
// client-side (editor title extraction) so they never disagree.

type TipTapNode = { type?: string; text?: string; attrs?: { url?: string; src?: string }; content?: TipTapNode[] };

export const DEFAULT_NOTE_TITLE = "Untitled";

export function isDefaultNoteTitle(title: string | null | undefined): boolean {
	const trimmed = title?.trim();
	return !trimmed || trimmed === DEFAULT_NOTE_TITLE;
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

/**
 * Returns the note's title (first non-empty block of text) and a short preview
 * (the next few non-empty blocks, joined). Both are plain strings, safe to ship
 * in a list payload. `title` is "" only when the note has genuinely no text.
 * Accepts BlockNote's ProseMirror JSON (or a Block[] snapshot / legacy PM JSON).
 */
export function deriveTitleAndPreview(
    content: string | object | null | undefined,
): { title: string; preview: string } {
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
        if (lines.length >= 6) break; // enough for a title + a snippet
    }

    const title = lines[0] ?? "";
    const preview = lines.slice(1).join("  ·  ").slice(0, 160);
    return { title, preview };
}

/** Title with the "Untitled" fallback applied — for places that need a name. */
export function deriveTitle(content: string | object | null | undefined): string {
    return deriveTitleAndPreview(content).title || DEFAULT_NOTE_TITLE;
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
 * Flattens a note's body into plain text for the full-text index. Unlike
 * {@link deriveTitleAndPreview} this keeps *every* block — search must find a
 * word on page 40, not just the snippet shown in a list row.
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
    title: string;
    preview: string;
    searchText: string;
} {
    const { title, preview } = deriveTitleAndPreview(content);
    return { title, preview, searchText: deriveSearchText(content) };
}
