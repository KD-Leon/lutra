import * as Y from "yjs";
import { DEFAULT_NOTE_TITLE, isDefaultNoteTitle, normalizeNoteTitle } from "./note-preview";

const TITLE_META_KEY = "titleMigrated";

export function isDocTitleMigrated(doc: Y.Doc): boolean {
	return Boolean(doc.getMap("meta").get(TITLE_META_KEY));
}

export function markDocTitleMigrated(doc: Y.Doc) {
	doc.getMap("meta").set(TITLE_META_KEY, true);
}

/** Title text for the input / Yjs doc: "" when untitled (column stores "Untitled"). */
export function columnTitleToText(storedTitle: string | null | undefined): string {
	if (isDefaultNoteTitle(storedTitle)) return "";
	return normalizeNoteTitle(storedTitle);
}

/** Title text for the DB column: non-empty, "Untitled" when blank. */
export function textToColumnTitle(title: string | null | undefined): string {
	return normalizeNoteTitle(title) || DEFAULT_NOTE_TITLE;
}

export function readDocTitle(doc: Y.Doc): string {
	return doc.getText("title").toString();
}

/** Minimal-diff update so remote typing and Yjs undo merge cleanly. */
export function writeDocTitle(doc: Y.Doc, nextTitle: string, markMigrated = true) {
	const title = doc.getText("title");
	const next = nextTitle.replace(/\r?\n/g, " ");
	const prev = title.toString();
	if (prev === next && (!markMigrated || isDocTitleMigrated(doc))) return;
	let start = 0;
	while (start < prev.length && start < next.length && prev[start] === next[start]) start++;
	let endPrev = prev.length;
	let endNext = next.length;
	while (endPrev > start && endNext > start && prev[endPrev - 1] === next[endNext - 1]) {
		endPrev--;
		endNext--;
	}
	doc.transact(() => {
		if (endPrev > start) title.delete(start, endPrev - start);
		if (endNext > start) title.insert(start, next.slice(start, endNext));
		if (markMigrated) markDocTitleMigrated(doc);
	});
}
