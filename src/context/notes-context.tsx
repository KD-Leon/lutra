import { createContext, useContext, useEffect, useState, useCallback, useRef, useMemo, type ReactNode } from "react";
import { isImeComposing } from "@/lib/hotkeys";
import { useAdapter } from "./adapter-context";
import { useAuth } from "./auth-context";
import { toast } from "sonner";
import type { Note } from "@/lib/adapter";
import { sortNotesByUpdated } from "@/lib/note-file-utils";
import { t, type TranslationKey } from "@/i18n";
import { DEFAULT_NOTE_TITLE, isDefaultNoteTitle } from "@/lib/note-preview";

export type { Note };

type NotesContextType = {
    notes: Note[];
    trash: Note[];
    trashStatus: "loading" | "ready" | "error";
    loading: boolean;
    loadFailed: boolean;
    createNote: (id: string, folderId?: string | null) => Promise<Note>;
    deleteNote: (id: string) => Promise<void>;
    restoreNote: (id: string | string[]) => Promise<void>;
    permanentlyDeleteNote: (id: string) => Promise<void>;
    emptyTrash: () => Promise<void>;
    updateNote: (id: string, data: Partial<Pick<Note, "title" | "content">>) => void;
    patchNote: (id: string, data: Partial<Note>) => void;
    saveNote: (id: string, title: string, content: string, folderId?: string | null) => Promise<void>;
    moveNoteToFolder: (noteId: string, folderId: string | null) => void;
    setNoteSyncMode: (noteId: string, mode: "cloud" | "local") => void;
    setNoteFavorite: (noteId: string, favorite: boolean) => void;
    loadTrash: () => void;
    revalidate: () => Promise<void>;
    releaseFolder: (folderId: string, parent?: string | null) => Promise<void>;
};

type NotesActionsType = Pick<NotesContextType,
    "createNote" | "deleteNote" | "restoreNote" | "permanentlyDeleteNote" | "emptyTrash" |
    "updateNote" | "patchNote" | "saveNote" | "moveNoteToFolder" | "setNoteSyncMode" | "setNoteFavorite" |
    "loadTrash" | "revalidate" | "releaseFolder"
>;

const NotesContext = createContext<NotesContextType | null>(null);
const NotesActionsContext = createContext<NotesActionsType | null>(null);

const UNDO_DELAY_MS = 5000;

export function NotesProvider({ children }: { children: ReactNode }) {
    const { user, loading: authLoading } = useAuth();
    const adapter = useAdapter();
    const [notes, setNotes] = useState<Note[]>([]);
    const [trash, setTrash] = useState<Note[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const listRequest = useRef(0);
    const localEditsRef = useRef<Map<string, Note>>(new Map());
    const pendingDeleteRef = useRef(new Set<string>());
    const undoDeletes = useRef(new Map<string, string | number>());
    const [trashStatus, setTrashStatus] = useState<NotesContextType["trashStatus"]>("loading");
    const trashRequest = useRef(0);
    const trashIds = useRef(new Set<string>());
    const loadTrash = useCallback(() => {
        if (!user?.id) return;
        const request = ++trashRequest.current;
        setTrashStatus(s => s === "ready" ? s : "loading");
        adapter.getTrash().then(rows => {
            if (request !== trashRequest.current) return;
            trashIds.current = new Set(rows.map(row => row.id));
            setTrash(rows);
            setTrashStatus("ready");
        }).catch(() => {
            if (request === trashRequest.current) setTrashStatus("error");
        });
    }, [adapter, user?.id]);

    useEffect(() => {
        setTrash([]);
        setTrashStatus("loading");
        loadTrash();
        return () => {
            trashRequest.current++;
            trashIds.current.clear();
            for (const id of undoDeletes.current.values()) toast.dismiss(id);
            undoDeletes.current.clear();
        };
    }, [loadTrash]);

    const fetchNotes = useCallback(async () => {
        const request = ++listRequest.current;
        try {
            const serverNotes = await adapter.getNotesList();
            if (request !== listRequest.current) return;
            setLoadFailed(false);
            setNotes((prev) => {
                const merged = new Map<string, Note>();
                for (const n of serverNotes) merged.set(n.id, n);
                for (const [id, local] of localEditsRef.current) {
                    const server = merged.get(id);
                    if (!server || local.updated_at > (server.updated_at || 0)) {
                        merged.set(id, local);
                    } else {
                        localEditsRef.current.delete(id);
                    }
                }
                for (const id of pendingDeleteRef.current.keys()) {
                    merged.delete(id);
                }
                return sortNotesByUpdated(Array.from(merged.values()));
            });
        } catch {
            if (request === listRequest.current) setLoadFailed(true);
        } finally {
            if (request === listRequest.current) setLoading(false);
        }
    }, [adapter]);

    useEffect(() => {
        if (!user) {
            // Auth settled without a user (sign-in failed) — stop the skeleton
            // so the page renders its empty/error state instead of spinning.
            if (!authLoading) setLoading(false);
            return;
        }

        let cancelled = false;
        (async () => {
            const cached = await adapter.getCachedNotesList?.().catch(() => undefined);
            if (cancelled) return;
            if (cached?.length) {
                setNotes(sortNotesByUpdated(cached));
                setLoading(false);
            }
            await fetchNotes();
        })();

        window.addEventListener("online", fetchNotes);
        return () => {
            cancelled = true;
            listRequest.current++;
            window.removeEventListener("online", fetchNotes);
        };
    }, [user, authLoading, fetchNotes, adapter]);

    // Live sync: subscribe to server-pushed note changes so the list stays fresh
    // across devices/tabs (and for notes that persist via the Yjs path) without a
    // manual refresh. note-updated is coalesced into a debounced revalidate so the
    // list gets the server's canonical title/preview; note-deleted removes
    // optimistically. Media events are re-dispatched for media-context to consume.
    useEffect(() => {
        if (!user || !adapter.subscribeToNoteEvents) return;
        let debounceTimer: ReturnType<typeof setTimeout> | undefined;
        const scheduleRevalidate = () => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => { void fetchNotes(); }, 300);
        };
        const unsub = adapter.subscribeToNoteEvents((evt) => {
            if (evt.type === "note-deleted") {
                if (!pendingDeleteRef.current.has(evt.id)) {
                    setNotes((prev) => prev.filter((n) => n.id !== evt.id));
                    loadTrash();
                }
                localEditsRef.current.delete(evt.id);
            } else if (evt.type === "note-updated") {
                // Apply the pushed row in place instead of refetching the whole
                // list on every autosave. Local optimistic edits win until their
                // own save response reconciles; unknown notes fall back to a fetch.
                const incoming = evt.note;
                if (incoming?.id && trashIds.current.has(incoming.id)) loadTrash();
                if (!incoming?.id || localEditsRef.current.has(incoming.id)) return;
                if (pendingDeleteRef.current.has(incoming.id)) return;
                setNotes((prev) => {
                    const index = prev.findIndex((n) => n.id === incoming.id);
                    if (index === -1) {
                        scheduleRevalidate();
                        return prev;
                    }
                    // The pushed row carries no content (server strips it from
                    // broadcasts); keep the local copy and take title/preview.
                    const merged: Note = {
                        ...prev[index],
                        ...incoming,
                        content: prev[index].content,
                        title: incoming.title || prev[index].title || DEFAULT_NOTE_TITLE,
                        preview: incoming.preview ?? prev[index].preview ?? "",
                    };
                    const next = [...prev];
                    next[index] = merged;
                    return sortNotesByUpdated(next);
                });
            } else if (evt.type === "media-added" || evt.type === "media-deleted") {
                try { window.dispatchEvent(new CustomEvent("kern:media-event", { detail: evt })); } catch {}
            } else if (evt.type === "shares-changed") {
                window.dispatchEvent(new Event("kern:shares-changed"));
            } else if (evt.type === "notification" || evt.type === "notifications-changed") {
                window.dispatchEvent(new CustomEvent("kern:notifications", { detail: evt.type === "notification" ? evt.id : null }));
            } else if (evt.type === "folders-changed" || evt.type === "reconnected") {
                window.dispatchEvent(new Event("kern:folders-changed"));
                if (evt.type === "reconnected") {
                    scheduleRevalidate();
                    window.dispatchEvent(new Event("kern:shares-changed"));
                    window.dispatchEvent(new CustomEvent("kern:notifications", { detail: null }));
                }
            }
        });
        return () => { clearTimeout(debounceTimer); unsub(); };
    }, [user, adapter, fetchNotes, loadTrash]);

    const removeFromTrash = useCallback((id: string) => {
        const toastId = undoDeletes.current.get(id);
        if (toastId !== undefined) toast.dismiss(toastId);
        undoDeletes.current.delete(id);
        trashIds.current.delete(id);
        setTrash(prev => prev.filter(n => n.id !== id));
    }, []);

    const restoreNote = useCallback(async (target: string | string[]) => {
        const ids = Array.isArray(target) ? target : [target];
        const restored = new Map<string, Note>();
        try {
            for (const id of ids) {
                const note = await adapter.restoreNote(id);
                if (!note) throw new Error("Missing restored note");
                restored.set(id, note);
                trashIds.current.delete(id);
            }
            toast.success(ids.length === 1 ? t("common.noteRestored") : t("trash.restored", { count: ids.length }));
        } catch {
            toast.error(t("errors.adapter.restoreNote"));
        } finally {
            if (restored.size) {
                setNotes(prev => sortNotesByUpdated([...restored.values(), ...prev.filter(n => !restored.has(n.id))]));
                setTrash(prev => prev.filter(n => !restored.has(n.id)));
            }
            loadTrash();
        }
    }, [adapter, loadTrash]);

    const deleteNote = useCallback(async (id: string) => {
        if (pendingDeleteRef.current.has(id)) return;
        pendingDeleteRef.current.add(id);
        const note = notes.find(n => n.id === id) ?? localEditsRef.current.get(id);
        const pendingEdit = localEditsRef.current.get(id);
        localEditsRef.current.delete(id);
        setNotes(prev => prev.filter(n => n.id !== id));
        try {
            await adapter.deleteNote(id);
        } catch {
            if (pendingEdit) localEditsRef.current.set(id, pendingEdit);
            if (note) setNotes(prev => sortNotesByUpdated([note, ...prev.filter(n => n.id !== id)]));
            toast.error(t("errors.adapter.deleteNote"));
            return;
        } finally {
            pendingDeleteRef.current.delete(id);
            loadTrash();
        }
        const title = !note || isDefaultNoteTitle(note.title) ? t("common.untitled") : note.title.trim();
        const forget = () => { if (undoDeletes.current.get(id) === toastId) undoDeletes.current.delete(id); };
        const toastId = toast(t("common.movedToTrash", { title }), {
            action: { label: t("common.undo"), onClick: () => { forget(); void restoreNote(id); } },
            onAutoClose: forget,
            onDismiss: forget,
            duration: UNDO_DELAY_MS,
        });
        undoDeletes.current.set(id, toastId);
    }, [notes, adapter, loadTrash, restoreNote]);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.defaultPrevented || isImeComposing(e) || e.altKey || e.key !== "z" || !(e.metaKey || e.ctrlKey) || e.shiftKey) return;
            const target = e.target as HTMLElement;
            if (target.closest("input, textarea, select, [role=dialog], [role=alertdialog], [role=textbox]") || target.isContentEditable) return;
            const id = Array.from(undoDeletes.current.keys()).at(-1);
            if (!id) return;
            e.preventDefault();
            toast.dismiss(undoDeletes.current.get(id));
            undoDeletes.current.delete(id);
            void restoreNote(id);
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [restoreNote]);

    const purge = useCallback(async (ids: string[]) => {
        try {
            for (const id of ids) {
                await adapter.permanentlyDeleteNote(id);
                removeFromTrash(id);
            }
        } catch {
            toast.error(t("errors.adapter.permanentDeleteNote"));
        } finally {
            loadTrash();
        }
    }, [adapter, loadTrash, removeFromTrash]);

    const permanentlyDeleteNote = useCallback((id: string) => purge([id]), [purge]);
    const emptyTrash = useCallback(() => purge(trash.map(n => n.id)), [purge, trash]);

    const saveNote = useCallback(async (id: string, title: string, content: string, folderId?: string | null) => {
        // Seconds, to match the server's unixepoch() everywhere. Using ms here
        // made every optimistic note's updated_at ~1000x larger than any server
        // timestamp, so the fetchNotes merge (local.updated_at > server) always
        // kept the local copy and never reconciled server truth — cross-device
        // edits, server-derived titles, and publish state stayed invisible.
        const now = Math.floor(Date.now() / 1000);
        const note: Note = { id, title, content, folder_id: folderId, created_at: now, updated_at: now };

        localEditsRef.current.set(id, note);

        setNotes((prev) => {
            const exists = prev.find((n) => n.id === id);
            if (exists) {
                const updated = { ...exists, title, content, updated_at: now, ...(folderId !== undefined ? { folder_id: folderId } : {}) };
                localEditsRef.current.set(id, updated);
                return prev.map((n) => (n.id === id ? updated : n));
            }
            return [note, ...prev];
        });

        const result = await adapter.saveNote(id, title, content, folderId);
        // Reconcile with the server's authoritative row (server timestamps)
        // and drop the local override so future revalidations can bring in
        // cross-device changes. Keep our title: the server may not store an
        // HTTP title while a live Yjs doc owns it, and the next Yjs persist
        // (or already-persisted state) writes the real title to the column.
        const saved = (result as any)?.note;
        if (saved?.id === id) {
            const current = localEditsRef.current.get(id);
            if (current && current.content === content && current.title === title) {
                localEditsRef.current.delete(id);
                setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, ...saved, title } : n)));
            }
        }
    }, [adapter]);

    const createNote = useCallback(async (id: string, folderId?: string | null): Promise<Note> => {
        const now = Math.floor(Date.now() / 1000);
        const note: Note = { id, title: DEFAULT_NOTE_TITLE, content: "", folder_id: folderId, created_at: now, updated_at: now };
        localEditsRef.current.set(id, note);
        setNotes((prev) => [note, ...prev]);
        await adapter.saveNote(id, DEFAULT_NOTE_TITLE, "", folderId);
        return note;
    }, [adapter]);

    const updateNote = useCallback((id: string, data: Partial<Pick<Note, "title" | "content">>) => {
        setNotes((prev) =>
            prev.map((n) => (n.id === id ? { ...n, ...data, updated_at: Math.floor(Date.now() / 1000) } : n))
        );
    }, []);

    const patchNote = useCallback((id: string, data: Partial<Note>) => {
        localEditsRef.current.delete(id);
        setNotes((prev) =>
            prev.map((n) => (n.id === id ? { ...n, ...data } : n))
        );
    }, []);

    const releaseFolder = useCallback((folderId: string, parent: string | null = null) => {
        for (const [id, note] of localEditsRef.current) {
            if (note.folder_id === folderId) localEditsRef.current.set(id, { ...note, folder_id: parent });
        }
        const release = (list: Note[]) => list.map((n) => (n.folder_id === folderId ? { ...n, folder_id: parent } : n));
        setNotes(release);
        setTrash(release);
        return fetchNotes();
    }, [fetchNotes]);

    const notesRef = useRef(notes);
    notesRef.current = notes;

    const optimisticUpdate = useCallback(<K extends "folder_id" | "sync_mode" | "favorite">(
        id: string, key: K, value: Note[K], save: () => Promise<void> | undefined, errorKey: TranslationKey,
    ) => {
        const before = notesRef.current.find((n) => n.id === id);
        const updatedAt = key === "favorite" ? before?.updated_at : Math.floor(Date.now() / 1000);
        patchNote(id, { [key]: value, ...(updatedAt !== undefined && { updated_at: updatedAt }),
            ...(key === "favorite" && { favorite_at: value ? Math.floor(Date.now() / 1000) : null }) });
        save()?.catch(() => {
            toast.error(t(errorKey));
            if (!before) return;
            setNotes((prev) => prev.map((n) => (n.id === id && n[key] === value
                ? { ...n, [key]: before[key], updated_at: before.updated_at, ...(key === "favorite" && { favorite_at: before.favorite_at }) } : n)));
        });
    }, [patchNote]);

    const moveNoteToFolder = useCallback((noteId: string, folderId: string | null) => {
        optimisticUpdate(noteId, "folder_id", folderId, () => adapter.moveNoteToFolder(noteId, folderId), "errors.adapter.moveNote");
    }, [adapter, optimisticUpdate]);

    const setNoteSyncMode = useCallback((noteId: string, mode: "cloud" | "local") => {
        optimisticUpdate(noteId, "sync_mode", mode, () => adapter.setNoteSyncMode(noteId, mode), "errors.adapter.setSyncMode");
    }, [adapter, optimisticUpdate]);

    const setNoteFavorite = useCallback((noteId: string, favorite: boolean) => {
        optimisticUpdate(noteId, "favorite", favorite ? 1 : 0, () => adapter.setNoteFavorite?.(noteId, favorite), "errors.adapter.setFavorite");
    }, [adapter, optimisticUpdate]);

    const actions = useMemo<NotesActionsType>(() => ({
        createNote, deleteNote, restoreNote, permanentlyDeleteNote, emptyTrash,
        updateNote, patchNote, saveNote, moveNoteToFolder, setNoteSyncMode, setNoteFavorite, loadTrash, revalidate: fetchNotes, releaseFolder,
    }), [releaseFolder, createNote, deleteNote, restoreNote, permanentlyDeleteNote, emptyTrash, updateNote, patchNote, saveNote, moveNoteToFolder, setNoteSyncMode, setNoteFavorite, loadTrash, fetchNotes]);

    const value = useMemo<NotesContextType>(() => ({ notes, trash, trashStatus, loading, loadFailed, ...actions }), [notes, trash, trashStatus, loading, loadFailed, actions]);

    return (
        <NotesActionsContext.Provider value={actions}>
            <NotesContext.Provider value={value}>
                {children}
            </NotesContext.Provider>
        </NotesActionsContext.Provider>
    );
}

export function useNotes() {
    const ctx = useContext(NotesContext);
    if (!ctx) throw new Error("useNotes must be used within NotesProvider");
    return ctx;
}

export function useNotesActions() {
    const ctx = useContext(NotesActionsContext);
    if (!ctx) throw new Error("useNotesActions must be used within NotesProvider");
    return ctx;
}
