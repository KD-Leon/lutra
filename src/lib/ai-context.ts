import type { NoteReviewHandle } from "@/components/note-review";
import type { NoteBlock } from "./note-edits";

export const AI_CONTEXT_MAX_CHARACTERS = 50_000;

export type EditorAiContext = {
	noteId: string;
	readBlocks: () => NoteBlock[];
	readSelectionText: () => string;
	/** Shows proposed changes in the note for the user to accept or reject. */
	review: NoteReviewHandle;
};

export type AiContextAttachment = {
	includeDocument: boolean;
	selectionText: string | null;
};

/** What one request carries: the note as it is at that moment, if included. */
export type AiRequestContext = {
	blocks: NoteBlock[] | null;
	selectionText: string | null;
};
