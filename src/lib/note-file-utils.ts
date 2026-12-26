import type { Note } from "./adapter";

export function sortNotesByUpdated(notes: Note[]): Note[] {
    return [...notes].sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
}
