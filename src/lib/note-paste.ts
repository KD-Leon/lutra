import { markdownToBlocks } from "./markdown-note";

export function pastedCodeLanguage(metadata: string) {
    if (!metadata || metadata.length > 4096) return;
    try {
        const data: unknown = JSON.parse(metadata);
        if (data && typeof data === "object" && "mode" in data && typeof data.mode === "string") return data.mode;
    } catch {
        return;
    }
}

export function spreadsheetRows(plain: string) {
    if (plain.length > 100_000 || !plain.includes("\t") || plain.includes('"')) return;
    const lines = plain.replace(/\r?\n$/, "").split(/\r?\n/);
    if (lines.length < 2 || lines.length > 200) return;
    const rows = lines.map(line => line.split("\t"));
    const width = rows[0]!.length;
    if (width < 2 || width > 32 || rows.some(row => row.length !== width) || rows.every(row => !row[0]?.trim())) return;
    return rows;
}

const LIST_BLOCK_TYPES = new Set(["numberedListItem", "bulletListItem", "checkListItem"]);

/**
 * BlockNote's built-in Markdown detector only matches one-line list items, so
 * a pasted list whose items wrap onto several lines falls back to the
 * clipboard HTML (e.g. one <div> per line from a textarea or chat composer)
 * and becomes plain paragraphs. Detect that case from the plain text instead.
 */
export function isMultilineMarkdownList(plain: string, html: string): boolean {
    if (!plain.trim() || !html) return false;
    if (/<(?:ol|ul|li)\b/i.test(html)) return false;
    try {
        const listItems = markdownToBlocks(plain).filter((block) => LIST_BLOCK_TYPES.has(block.content?.[0]?.type ?? ""));
        return listItems.length >= 2;
    } catch {
        return false;
    }
}
