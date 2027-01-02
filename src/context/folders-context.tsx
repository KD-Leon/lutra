import { createContext, useContext, useEffect, useRef, useState, useCallback, useMemo, type ReactNode } from "react";
import { toast } from "sonner";
import { useAdapter } from "./adapter-context";
import { useAuth } from "./auth-context";
import { useNotesActions } from "./notes-context";
import type { Folder } from "@/lib/adapter";
import { t } from "@/i18n";

/** Virtual views stored in `selectedFolderId` alongside real folder ids. */
export const FAVORITES_VIEW_ID = "__favorites__";
export const UNCATEGORIZED_FOLDER_ID = "__uncategorized__";

export function isSystemFolderId(id: string | null | undefined): boolean {
    return id === FAVORITES_VIEW_ID || id === UNCATEGORIZED_FOLDER_ID;
}

export const DEFAULT_FOLDER_COLOR = "#8A8F98";
export const FOLDER_COLORS = [DEFAULT_FOLDER_COLOR, "#EF4444", "#F59E0B", "#10B981", "#3B82F6", "#8B5CF6", "#EC4899", "#F97316", "#06B6D4"];

export type FolderEdit = Partial<Pick<Folder, "name" | "description" | "color" | "icon" | "parent_id">>;

type FoldersContextType = {
    folders: Folder[];
    allFolders: Folder[];
    spaces: Folder[];
    space: Folder | null;
    switchSpace: (id: string | null) => void;
    createSpace: (name: string) => Promise<Folder>;
    destination: string | null;
    includesNote: (note: { folder_id?: string | null }) => boolean;
    selectedFolderId: string | null;
    loading: boolean;
    deletedFolderIds: ReadonlySet<string>;
    selectFolder: (id: string | null) => void;
    createFolder: (name: string, color: string, description?: string, icon?: string, parentId?: string) => Promise<Folder>;
    deleteFolder: (id: string) => Promise<void>;
    renameFolder: (id: string, name: string) => Promise<boolean>;
    updateFolderDescription: (id: string, description: string) => Promise<boolean>;
    updateFolderColor: (id: string, color: string) => Promise<boolean>;
    editFolder: (id: string, changes: FolderEdit) => Promise<boolean>;
    moveFolder: (id: string, index: number) => Promise<void>;
};

const FoldersContext = createContext<FoldersContextType | null>(null);

export function FoldersProvider({ children }: { children: ReactNode }) {
    const { user, loading: authLoading } = useAuth();
    const adapter = useAdapter();
    const { releaseFolder } = useNotesActions();
    const [deletedFolderIds, setDeletedFolderIds] = useState<ReadonlySet<string>>(new Set());
    const [folders, setFolders] = useState<Folder[]>([]);
    // Saves read the latest folders from here: a state updater may run too late to supply them.
    const foldersRef = useRef<Folder[]>(folders);
    const applyFolders = useCallback((next: Folder[]) => {
        foldersRef.current = next;
        setFolders(next);
    }, []);
    const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const key = user?.id ? "lutra.space." + user.id : null;
    const [activeId, setActiveId] = useState<string | null>(null);
    useEffect(() => {
        setSelectedFolderId(null);
        try { setActiveId(key ? sessionStorage.getItem(key) : null); }
        catch { setActiveId(null); }
    }, [key]);
    const spaces = useMemo(() => folders.filter(f => f.is_space), [folders]);
    const space = spaces.find(f => f.id === activeId) ?? null;
    const root = space?.id ?? null;
    const visible = useMemo(() => folders.filter(f => !f.is_space && (f.space_id ?? null) === root), [folders, root]);
    const includesNote = useMemo(() => {
        const ids = new Set(visible.map(f => f.id));
        return (note: { folder_id?: string | null }) => (note.folder_id ?? null) === root || ids.has(note.folder_id ?? "");
    }, [visible, root]);
    const switchSpace = useCallback((id: string | null) => {
        setActiveId(id);
        setSelectedFolderId(null);
        if (key) {
            try { if (id) sessionStorage.setItem(key, id); else sessionStorage.removeItem(key); }
            catch { /* Storage may be unavailable in private browsing. */ }
        }
    }, [key]);
    const selectFolder = useCallback((id: string | null) => {
        const target = foldersRef.current.find(f => f.id === id);
        if (target) switchSpace(target.is_space ? target.id : target.space_id ?? null);
        setSelectedFolderId(target?.is_space ? null : id);
    }, [switchSpace]);

    const fetchFolders = useCallback(async () => {
        const data = await adapter.getFolders();
        applyFolders(data);
        setLoading(false);
    }, [adapter, applyFolders]);

    useEffect(() => {
        if (!user) {
            if (!authLoading) setLoading(false);
            return;
        }

        let cancelled = false;
        (async () => {
            if (adapter.getCachedFolders) {
                const cached = await adapter.getCachedFolders();
                if (!cancelled && cached.length > 0) {
                    applyFolders(cached);
                    setLoading(false);
                }
            }
            if (!cancelled) await fetchFolders();
        })();

        return () => { cancelled = true; };
    }, [user, authLoading, fetchFolders, adapter, applyFolders]);

    // Live refreshes wait for local writes so a stale list cannot undo them.
    const writes = useRef(0);
    const stale = useRef(false);
    const refreshRef = useRef<() => void>(() => {});
    const track = useCallback(async <T,>(write: Promise<T>): Promise<T> => {
        writes.current++;
        try {
            return await write;
        } finally {
            writes.current--;
            if (!writes.current && stale.current) refreshRef.current();
        }
    }, []);

    useEffect(() => {
        if (!user) return;
        let cancelled = false;
        let seq = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const refresh = async () => {
            if (writes.current) { stale.current = true; return; }
            stale.current = false;
            const mine = ++seq;
            const before = foldersRef.current;
            const data = await adapter.getFolders({ strict: true }).catch(() => null);
            if (cancelled || !data || mine !== seq) return;
            if (writes.current || foldersRef.current !== before) {
                if (writes.current) stale.current = true;
                else schedule();
                return;
            }
            applyFolders(data);
            setLoading(false);
            const kept = new Set(data.map((f) => f.id));
            const gone = before.filter((f) => !kept.has(f.id)).map((f) => f.id);
            if (gone.length) {
                setDeletedFolderIds((prev) => new Set([...prev, ...gone]));
                setSelectedFolderId((id) => id && gone.includes(id) ? null : id);
                for (const id of gone) void releaseFolder(id, before.find(f => f.id === id)?.space_id);
            }
        };
        const schedule = () => {
            clearTimeout(timer);
            timer = setTimeout(() => { void refresh(); }, 150);
        };
        refreshRef.current = schedule;
        window.addEventListener("kern:folders-changed", schedule);
        return () => {
            cancelled = true;
            clearTimeout(timer);
            refreshRef.current = () => {};
            window.removeEventListener("kern:folders-changed", schedule);
        };
    }, [user, adapter, applyFolders, releaseFolder]);

    const createFolder = useCallback(async (name: string, color: string, description = "", icon = "folder", parentId?: string, asSpace = false) => {
        const folder: Folder = {
            id: crypto.randomUUID(),
            name, color, description, icon, parent_id: parentId ?? null,
            is_space: asSpace ? 1 : 0, space_id: asSpace ? null : root,
            sort_order: foldersRef.current.reduce((max, f) => Math.max(max, (f.sort_order ?? 0) + 1), 0),
            created_at: Date.now(), updated_at: Date.now(),
        };
        await track(adapter.saveFolder(folder));
        applyFolders([...foldersRef.current.filter((f) => f.id !== folder.id), folder]);
        return folder;
    }, [adapter, applyFolders, track, root]);

    const deleteFolder = useCallback(async (id: string) => {
        if (isSystemFolderId(id)) return;
        const index = foldersRef.current.findIndex((f) => f.id === id);
        const removed = foldersRef.current[index];
        applyFolders(foldersRef.current.filter((f) => f.id !== id));
        if (selectedFolderId === id) setSelectedFolderId(null);
        try {
            await track(adapter.deleteFolder(id));
        } catch {
            toast.error(t("errors.adapter.deleteFolder"));
            if (removed && !foldersRef.current.some((f) => f.id === id)) applyFolders([...foldersRef.current.slice(0, index), removed, ...foldersRef.current.slice(index)]);
            return;
        }
        // The server moved this folder's notes to uncategorized.
        setDeletedFolderIds((prev) => new Set(prev).add(id));
        await releaseFolder(id, removed?.space_id);
    }, [adapter, applyFolders, selectedFolderId, releaseFolder, track]);

    const updateFolder = useCallback(async (id: string, changes: FolderEdit) => {
        const current = foldersRef.current.find((f) => f.id === id);
        if (!current) return false;
        const updated: Folder = { ...current, ...changes, updated_at: Date.now() };
        applyFolders(foldersRef.current.map((f) => (f.id === id ? updated : f)));
        try {
            await track(adapter.saveFolder({ ...updated, parent_id: changes.parent_id }));
            return true;
        } catch {
            toast.error(t("errors.adapter.saveFolder"));
            // Only undo our own edit; a newer one may have replaced it meanwhile.
            applyFolders(foldersRef.current.map((f) => (f === updated ? current : f)));
            return false;
        }
    }, [adapter, applyFolders, track]);

    const renameFolder = useCallback((id: string, name: string) => updateFolder(id, { name }), [updateFolder]);
    const updateFolderDescription = useCallback((id: string, description: string) => updateFolder(id, { description }), [updateFolder]);
    const updateFolderColor = useCallback((id: string, color: string) => updateFolder(id, { color }), [updateFolder]);

    const moveFolder = useCallback(async (id: string, index: number) => {
        const before = foldersRef.current;
        const from = before.findIndex((f) => f.id === id);
        const target = visible[index];
        if (from < 0 || !target || target.id === id) return;
        const next = before.filter((f) => f.id !== id);
        next.splice(before.indexOf(target), 0, before[from]!);
        const ordered = next.map((f, i) => ({ ...f, sort_order: i }));
        applyFolders(ordered);
        try {
            await track(adapter.reorderFolders(ordered.map((f) => f.id)));
        } catch {
            toast.error(t("errors.adapter.saveFolder"));
            if (foldersRef.current === ordered) applyFolders(before);
        }
    }, [adapter, applyFolders, track, visible]);

    return (
        <FoldersContext.Provider value={{
            folders: visible, allFolders: folders, spaces, space, switchSpace, includesNote,
            destination: visible.find(f => f.id === selectedFolderId)?.id ?? root,
            createSpace: name => createFolder(name, DEFAULT_FOLDER_COLOR, "", "folder", undefined, true),
            selectedFolderId, loading, deletedFolderIds,
            selectFolder,
            createFolder, deleteFolder, renameFolder, updateFolderDescription, updateFolderColor,
            editFolder: updateFolder, moveFolder,
        }}>
            {children}
        </FoldersContext.Provider>
    );
}

export function useFolders() {
    const ctx = useContext(FoldersContext);
    if (!ctx) throw new Error("useFolders must be used within FoldersProvider");
    return ctx;
}
