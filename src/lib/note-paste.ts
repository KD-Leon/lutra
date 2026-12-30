import { markdownToBlocks } from "./markdown-note";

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
