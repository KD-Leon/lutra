export type WriteState = "idle" | "saving" | "saved" | "retrying" | "error";
export type SyncState = "pending" | "confirmed" | "interrupted";

export function visibleSaveState(write: WriteState, sync: SyncState, online: boolean) {
    if (!online) return "offline";
    if (write === "error" || write === "saving" || write === "retrying") return write;
    return sync === "confirmed" ? write : sync;
}

// Registry of open editors' flush functions. Lets actions that depend on the
// server having the latest content (publish, share) force a save first instead
// of racing the debounced autosave.

const flushers = new Map<string, { flush: () => Promise<void>; snapshot?: () => string }>();

export function registerNoteFlusher(noteId: string, flush: () => Promise<void>, snapshot?: () => string) {
    const entry = { flush, snapshot };
    flushers.set(noteId, entry);
    return () => {
        if (flushers.get(noteId) === entry) flushers.delete(noteId);
    };
}

export function readOpenNoteContent(noteId: string) {
    return flushers.get(noteId)?.snapshot?.();
}

/** Flush the open editor for a note, if any. Resolves even if no editor is open. */
export async function flushNote(noteId: string): Promise<void> {
    await flushers.get(noteId)?.flush();
}

export async function flushOpenNotes() {
    await Promise.all(Array.from(flushers.values(), entry => entry.flush()));
}

export function createNoteSaveQueue() {
    type Write = () => Promise<void>;
    let active: Promise<void> | undefined;
    let next: Write | undefined;
    async function drain(current: Write) {
        try {
            for (;;) {
                try {
                    await current();
                } catch (error) {
                    if (!next) throw error;
                }
                if (!next) return;
                current = next;
                next = undefined;
            }
        } finally {
            active = undefined;
        }
    }
    return (write: Write) => {
        if (active) next = write;
        else active = drain(write);
        return active;
    };
}
