import { folderTree, folderLimit } from "@/lib/folder-tree";
import { toast } from "sonner";
import { Popover } from "radix-ui";
import { openCommandPalette } from "./command-palette";
import { lazy, Suspense, useState, useRef, useEffect, useMemo } from "react";
import { useCollaboration } from "@/context/collaboration-context";
import { SpacePicker, useSpaceMoves } from "./space-picker";
import { NotificationsButton } from "./notifications";
import { useNavigate, useLocation } from "react-router";
import {
    ChevronDown,
    ArrowDown,
    ArrowUp,
    ChevronRight,
    Clock3,
    FilePlus,
    FileText,
    Folder,
    FolderMinus,
    FolderOpen,
    FolderPlus,
    Globe,
    LayoutGrid,
    Library,
    LockKeyhole,
    MoreHorizontal,
    PanelLeft,
    Pencil,
    Search,
    Settings,
    Settings2,
    Share2,
    SquarePen,
    Star,
    Trash2,
    UserMinus,
    Users,
} from "lucide-react";
import { useFolders, FOLDER_COLORS, FAVORITES_VIEW_ID, UNCATEGORIZED_FOLDER_ID } from "@/context/folders-context";
import { useNotes } from "@/context/notes-context";
import { useAdapter } from "@/context/adapter-context";
import { useAuth } from "@/context/auth-context";
import { AnimatePresence, motion } from "motion/react";
import { Dialog } from "./dialog";
import { BrandMark } from "./brand";
import { FolderIcon } from "./folder-icon";
import { useContextMenu, type ContextMenuItem } from "./context-menu";
import { collapse } from "@/lib/motion";
import { AuthSection } from "./auth-section";
import { useLayoutControls } from "@/context/layout-context";
import type { Folder as FolderType, SharedNote } from "@/lib/adapter";
import { useT } from "@/i18n";
import { isImeComposing, isMac } from "@/lib/hotkeys";
import { isDefaultNoteTitle } from "@/lib/note-preview";
import { draggedNoteId, endNoteDrag, NOTE_DRAG_TYPE, noteDragProps } from "@/lib/note-drag";

const ShareDialog = lazy(() => import("./share-dialog").then((m) => ({ default: m.ShareDialog })));

const sidebarRow = "flex h-11 items-center rounded-lg transition-colors duration-100 md:pointer-fine:h-8";
const sidebarButton = `${sidebarRow} w-full gap-2 px-2 text-sm focus-visible:-outline-offset-2`;
const rowTone = (active: boolean) => active
    ? "bg-[var(--color-sidebar-active)]/70 text-[var(--color-ink)] font-medium"
    : "text-[var(--color-ink)]/80 hover:bg-hover hover:text-[var(--color-ink)]";

const FOLDER_DRAG_TYPE = "application/x-lutra-folder";
const canDrag = typeof window === "undefined" || !window.matchMedia?.("(pointer: coarse)").matches;

const countTone = "min-w-4 shrink-0 text-center text-xs font-medium leading-none tabular-nums tracking-tight text-[var(--color-ink-muted)]";

const dropTone = "bg-pressed text-[var(--color-ink)] ring-1 ring-inset ring-[var(--color-accent)]";

function NavRow({
    icon,
    label,
    active = false,
    popover,
    count,
    dot,
    onClick,
}: {
    dot?: string;
    icon: React.ReactNode;
    label: string;
    active?: boolean;
    popover?: boolean;
    count?: number;
    onClick?: () => void;
}) {
    const button = (
        <button
            onClick={onClick}
            aria-current={active && !popover ? "page" : undefined}
            className={`group/row ${sidebarButton} ${rowTone(active)}`}
        >
            <span className={`inline-flex shrink-0 transition-colors duration-100 ${active ? "text-[var(--color-ink)]" : "text-[var(--color-ink-muted)] group-hover/row:text-[var(--color-ink)]"}`}>{icon}</span>
            <span className="flex-1 truncate text-left">{label}</span>
            {dot ? <span role="img" aria-label={dot} className="mr-1 size-1.5 shrink-0 rounded-full bg-[var(--color-accent)]" />
                : !!count && <span className={countTone}>{count}</span>}
            {popover && <ChevronRight size={13} aria-hidden className="shrink-0 text-[var(--color-ink-muted)]" />}
        </button>
    );
    return popover ? <Popover.Trigger asChild>{button}</Popover.Trigger> : button;
}

function FolderToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
    const t = useT();
    return (
        <button
            onClick={onToggle}
            className="ml-0.5 flex h-6 w-5 shrink-0 items-center justify-center rounded text-[var(--color-ink-muted)]/70 hover:bg-hover hover:text-[var(--color-ink)] focus-visible:-outline-offset-2"
            aria-label={open ? t("sidebar.collapseFolder") : t("sidebar.expandFolder")}
            aria-expanded={open}
        >
            <ChevronRight size={12} strokeWidth={2} aria-hidden className={`motion-safe:transition-transform motion-safe:duration-150 ${open ? "rotate-90" : ""}`} />
        </button>
    );
}

export function Sidebar({ onClose }: { onClose?: () => void }) {
    const t = useT();
    const navigate = useNavigate();
    const location = useLocation();
    const { folders, space, destination, includesNote, selectedFolderId, selectFolder, deleteFolder, renameFolder, updateFolderColor, moveFolder, editFolder } = useFolders();
    const { notes: library, trash, trashStatus, moveNoteToFolder, deleteNote, setNoteFavorite } = useNotes();
    const adapter = useAdapter();
    const { user } = useAuth();
    const { notes: sharedNotes, folders: sharedFolders, refresh: refreshShared } = useCollaboration();
    const notes = useMemo(() => library.filter(n => includesNote(n) && n.kind !== "artifact"), [library, includesNote]);
    const spaceMoves = useSpaceMoves();
    const [switching, setSwitching] = useState(false);
    const [sharingFolder, setSharingFolder] = useState<FolderType | null>(null);
    const search = new URLSearchParams(location.search);
    const sharedNoteActive = location.pathname.startsWith("/note/") && (!!search.get("share") || search.get("shared") === "1");
    const sharingActive = location.pathname === "/shared-by-me" || location.pathname === "/published";
    const [moreOpen, setMoreOpen] = useState(false);
    const artifactsActive = location.pathname === "/artifacts" || location.pathname.startsWith("/artifact/");
    const trashLabel = trashStatus === "ready" ? t("sidebar.trashCount", { count: trash.length }) : t("sidebar.trash");
    const incomingActive = sharedNoteActive || location.pathname === "/shared-with-me";
    const tree = useMemo(() => folderTree(folders), [folders]);
    const positions = useMemo(() => new Map(folders.map((f,i) => [f.id,i])), [folders]);
    const key = "lutra.openFolders." + user?.id + "." + (space?.id ?? "personal");
    const [expanded, setExpanded] = useState<{ key: string; ids: Set<string> }>();
    const expandedFolders = useMemo(() => {
        if (expanded?.key === key) return expanded.ids;
        try { return new Set<string>(JSON.parse(localStorage.getItem(key) ?? "[]")); }
        catch { return new Set<string>(); }
    }, [key, expanded]);
    function setExpandedFolders(change: (ids: Set<string>) => Set<string>) {
        const ids = change(expandedFolders);
        if (ids === expandedFolders) return;
        setExpanded({ key, ids });
        try { localStorage.setItem(key, JSON.stringify([...ids])); } catch {}
    }
    const visibleRows = tree.ordered.filter(f => tree.path(f.id).slice(0,-1).every(a => expandedFolders.has(a.id)));
    const pathLabel = (id: string) => tree.path(id).map(f => f.name).join(" / ");
    function nest(id: string, parent: string | null) {
        if (!tree.accepts(id, parent)) return toast.error(t("sidebar.treeLimit"));
        void editFolder(id, { parent_id: parent }).then(ok => {
            if (ok && parent) setExpandedFolders(prev => new Set([...prev, ...tree.path(parent).map(f => f.id)]));
        });
    }
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editValue, setEditValue] = useState("");
    const [pendingDelete, setPendingDelete] = useState<FolderType | null>(null);
    const [deleteOpen, setDeleteOpen] = useState(false);
    const [pendingLeave, setPendingLeave] = useState<SharedNote | null>(null);
    const [leaveOpen, setLeaveOpen] = useState(false);
    const layoutControls = useLayoutControls();
    const setNewFolderOpen = layoutControls?.setNewFolderOpen ?? (() => {});
    const { openMenu, activeId: menuActiveId } = useContextMenu();
    const editRef = useRef<HTMLInputElement>(null);
    const [dropTarget, setDropTarget] = useState<string | null>(null);
    const draggedFolder = useRef<string | null>(null);
    const [reorderAt, setReorderAt] = useState<number | null>(null);
    const [announcement, setAnnouncement] = useState("");

    const reorderFolder = (folder: FolderType, index: number) => {
        if (folders[index]?.id === folder.id) return;
        void moveFolder(folder.id, index);
        setAnnouncement("");
        window.setTimeout(() => setAnnouncement(t("sidebar.folderMoved", { name: folder.name, position: index + 1, total: folders.length })), 500);
    };

    useEffect(() => {
        const clear = () => { setDropTarget(null); setReorderAt(null); draggedFolder.current = null; };
        window.addEventListener("dragend", clear);
        window.addEventListener("drop", clear);
        return () => {
            window.removeEventListener("dragend", clear);
            window.removeEventListener("drop", clear);
        };
    }, []);


    useEffect(() => {
        if (editingId && editRef.current) editRef.current.focus();
    }, [editingId]);

    useEffect(() => {
        if (!selectedFolderId) return;
        setExpandedFolders((prev) => {
            const ancestors = tree.path(selectedFolderId);
            if (prev.has(selectedFolderId) && ancestors.every(f => prev.has(f.id))) return prev;
            const next = new Set(prev);
            for (const f of ancestors) next.add(f.id);
            next.add(selectedFolderId);
            return next;
        });
    }, [selectedFolderId, key, tree]);

    const notesByFolder = useMemo(() => {
        const map = new Map<string, typeof notes>();
        for (const note of notes) {
            if (!note.folder_id) continue;
            const list = map.get(note.folder_id) ?? [];
            list.push(note);
            map.set(note.folder_id, list);
        }
        for (const list of map.values()) list.sort((a, b) => b.updated_at - a.updated_at);
        return map;
    }, [notes]);

    const uncategorizedNotes = useMemo(
        () => notes.filter((n) => (n.folder_id ?? null) === (space?.id ?? null)).sort((a, b) => b.updated_at - a.updated_at),
        [notes, space]
    );

    const toggleFolder = (id: string) => {
        setExpandedFolders((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const closeOnMobile = () => {
        if (window.innerWidth < 768) onClose?.();
    };

    const displayNoteTitle = (title?: string | null) =>
        isDefaultNoteTitle(title) ? t("common.untitled") : title!.trim();

    const createAndNavigate = () => {
        const id = crypto.randomUUID();
        navigate(`/note/${id}${destination ? `?folder=${destination}` : ""}`, { state: { newNoteId: id } });
        closeOnMobile();
    };

    const startRename = (id: string, name: string) => {
        setEditingId(id);
        setEditValue(name);
    };

    const commitRename = () => {
        if (editingId && editValue.trim()) renameFolder(editingId, editValue.trim());
        setEditingId(null);
    };

    const startCreateFolder = () => setNewFolderOpen(true);

    const folderMenuItems = (folder: FolderType): ContextMenuItem[] => [
        {
            type: "action", label: t("sidebar.newNote"), icon: <FilePlus size={14} />, onSelect: () => {
                const id = crypto.randomUUID();
                navigate(`/note/${id}?folder=${folder.id}`, { state: { newNoteId: id } });
                closeOnMobile();
            },
        },
        {
            type: "action", label: t("sidebar.newChild"), icon: <FolderPlus size={14} />,
            onSelect: () => {
                if (tree.path(folder.id).length >= folderLimit) return toast.error(t("sidebar.treeLimit"));
                setExpandedFolders(prev => new Set(prev).add(folder.id));
                setNewFolderOpen(true, folder);
            },
        },
        {
            type: "swatches", colors: FOLDER_COLORS, activeColor: folder.color,
            onSelectColor: (c) => { void updateFolderColor(folder.id, c); },
        },

        { type: "separator" },
        { type: "action", label: t("sidebar.renameFolder"), icon: <Pencil size={14} />, onSelect: () => startRename(folder.id, folder.name) },
        { type: "action", label: t("sidebar.editFolder"), icon: <Settings2 size={14} />, onSelect: () => layoutControls?.editFolder(folder) },
        ...(() => {
            const siblings = tree.children.get(folder.parent_id ?? null) ?? [];
            const index = siblings.indexOf(folder);
            const moves: ContextMenuItem[] = [];
            const targets: ContextMenuItem[] = tree.ordered.filter(f => f.id !== folder.parent_id && tree.accepts(folder.id, f.id)).map(f => ({
                type: "action", label: pathLabel(f.id), onSelect: () => nest(folder.id, f.id),
            }));
            if (folder.parent_id) targets.unshift({ type: "action", label: t("sidebar.rootFolder"), onSelect: () => nest(folder.id, null) });
            if (targets.length) moves.push({ type: "submenu", label: t("sidebar.moveTo"), icon: <Folder size={14} />, items: targets });
            if (index > 0) moves.push({ type: "action", label: t("sidebar.moveFolderUp"), icon: <ArrowUp size={14} />, onSelect: () => reorderFolder(folder, positions.get(siblings[index-1].id)!) });
            if (index + 1 < siblings.length) moves.push({ type: "action", label: t("sidebar.moveFolderDown"), icon: <ArrowDown size={14} />, onSelect: () => reorderFolder(folder, positions.get(siblings[index+1].id)!) });
            return moves;
        })(),
        { type: "separator" },
        { type: "action", label: t("sidebar.deleteFolder"), icon: <Trash2 size={14} />, danger: true, onSelect: () => { if (tree.children.has(folder.id)) return toast.error(t("sidebar.hasChildren")); setPendingDelete(folder); setDeleteOpen(true); } },
    ];

    const noteMenuItems = (noteId: string, noteFolderId?: string | null): ContextMenuItem[] => {
        const moveTargets: ContextMenuItem[] = [
            ...spaceMoves(noteId, noteFolderId),
            ...(noteFolderId && noteFolderId !== space?.id ? [{
                type: "action" as const,
                label: t("sidebar.moveOutOfFolder"),
                icon: <FolderMinus size={14} />,
                onSelect: () => moveNoteToFolder(noteId, space?.id ?? null),
            }] : []),
            ...folders.filter((f) => f.id !== noteFolderId).map((f) => ({
                type: "action" as const,
                label: pathLabel(f.id),
                icon: <span className="inline-flex" style={{ color: f.color }}><FolderIcon name={f.icon} size={14} /></span>,
                onSelect: () => moveNoteToFolder(noteId, f.id),
            })),
        ];
        const items: ContextMenuItem[] = [];
        const note = notes.find((n) => n.id === noteId);
        const isFavorite = !!(note as any)?.favorite;
        items.push({
            type: "action",
            label: isFavorite ? t("sidebar.unfavorite") : t("sidebar.favorite"),
            icon: <Star size={14} fill={isFavorite ? "currentColor" : "none"} />,
            onSelect: () => setNoteFavorite(noteId, !isFavorite),
        });
        if (moveTargets.length > 0) {
            items.push({ type: "submenu", label: t("sidebar.moveTo"), icon: <Folder size={14} />, items: moveTargets });
        }
        items.push({ type: "separator" });
        items.push({ type: "action", label: t("common.delete"), icon: <Trash2 size={14} />, danger: true, onSelect: () => { void deleteNote(noteId); } });
        return items;
    };

    const sharedMenuItems = (note: SharedNote): ContextMenuItem[] => [
        { type: "action", label: t("sidebar.leaveShared"), icon: <UserMinus size={14} />, danger: true, onSelect: () => { setPendingLeave(note); setLeaveOpen(true); } },
    ];
    const leaveShared = async (note: SharedNote) => {
        setLeaveOpen(false);
        try {
            if (location.pathname === `/note/${note.id}`) navigate("/");
            await adapter.leaveSharedNote?.(note.id);
            refreshShared();
        } catch {
            toast.error(t("errors.adapter.deleteShare"));
        }
    };

    const libraryActive = location.pathname === "/" || (location.pathname.startsWith("/note/") && !sharedNoteActive);
    const browse = (path: string, folder: string | null = null) => {
        setMoreOpen(false);
        selectFolder(folder);
        navigate(path);
        closeOnMobile();
    };

    const dropProps = (folderId: string | null) => {
        const key = folderId ?? UNCATEGORIZED_FOLDER_ID;
        const accepts = (e: React.DragEvent) => {
            if (!e.dataTransfer.types.includes(NOTE_DRAG_TYPE)) return false;
            const note = notes.find((n) => n.id === draggedNoteId());
            return !!note && (note.folder_id || null) !== folderId;
        };
        const shouldNest = (e: React.DragEvent<HTMLElement>) => {
            if (!folderId) return true;
            const rect = e.currentTarget.getBoundingClientRect();
            const y = (e.clientY - rect.top) / rect.height;
            return (y > 0.22 && y < 0.78) || folders[positions.get(draggedFolder.current!)!]?.parent_id !== folders[positions.get(folderId)!]?.parent_id;
        };
        const reorderSlot = (e: React.DragEvent<HTMLElement>) => {
            const from = folders.findIndex((f) => f.id === draggedFolder.current);
            if (folderId === null) return from > 0 ? 0 : null;
            const index = folders.findIndex((f) => f.id === folderId);
            const rect = e.currentTarget.getBoundingClientRect();
            const slot = index + (e.clientY > rect.top + rect.height / 2 ? 1 : 0);
            return from < 0 || slot === from || slot === from + 1 ? null : slot;
        };
        return {
            onDragOver: (e: React.DragEvent<HTMLElement>) => {
                if (draggedFolder.current && e.dataTransfer.types.includes(FOLDER_DRAG_TYPE)) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    const nesting = shouldNest(e);
                    setDropTarget(nesting ? key : null);
                    const next = nesting ? null : reorderSlot(e);
                    if (reorderAt !== next) setReorderAt(next);
                    return;
                }
                if (!accepts(e)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (dropTarget !== key) setDropTarget(key);
            },
            onDragLeave: (e: React.DragEvent<HTMLElement>) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget((current) => current === key ? null : current);
            },
            onDrop: (e: React.DragEvent<HTMLElement>) => {
                if (draggedFolder.current && e.dataTransfer.types.includes(FOLDER_DRAG_TYPE)) {
                    e.preventDefault();
                    const from = folders.findIndex((f) => f.id === draggedFolder.current);
                    const nesting = shouldNest(e);
                    if (nesting) nest(draggedFolder.current, folderId);
                    const slot = nesting ? null : reorderSlot(e);
                    if (slot !== null) reorderFolder(folders[from]!, slot > from ? slot - 1 : slot);
                    draggedFolder.current = null;
                    setReorderAt(null);
                    return;
                }
                if (!accepts(e)) return;
                e.preventDefault();
                setDropTarget(null);
                const id = draggedNoteId()!;
                endNoteDrag();
                moveNoteToFolder(id, folderId ?? space?.id ?? null);
            },
        };
    };

    const noteRows = (list: typeof notes) => (
        <div className="relative my-0.5 ml-[20px] space-y-px">
            {list.map((note) => {
                const active = location.pathname === `/note/${note.id}`;
                return (
                    <button
                        key={note.id}
                        {...noteDragProps(note.id)}
                        onClick={() => { navigate(`/note/${note.id}`); closeOnMobile(); }}
                        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openMenu({ x: e.clientX, y: e.clientY, id: note.id, items: noteMenuItems(note.id, note.folder_id) }); }}
                        aria-current={active ? "page" : undefined}
                        className={`${sidebarButton} ${rowTone(active || menuActiveId === note.id)}`}
                    >
                        <FileText size={14} strokeWidth={1.7} className="shrink-0 text-[var(--color-ink-muted)]" />
                        <span className="truncate">{displayNoteTitle(note.title)}</span>
                    </button>
                );
            })}
        </div>
    );
    const emptyFolder = <p className="my-0.5 ml-[36px] py-1 text-xs text-[var(--color-ink-muted)]/80">{t("sidebar.emptyFolder")}</p>;
    const favoriteCount = notes.filter((n) => !!n.favorite).length;
    const hasUnread = sharedNotes.some((n) => n.unread) || sharedFolders.some((f) => f.unread);
    const pinnedShared: { key: string; to: string; label: string; icon: React.ReactNode; unread: boolean; note?: SharedNote }[] = [];
    for (const folder of sharedFolders) {
        if (!folder.unread) continue;
        pinnedShared.push({ key: `f:${folder.owner_id}:${folder.id}`, to: `/shared-with-me?folder=${encodeURIComponent(`${folder.owner_id}:${folder.id}`)}`, label: folder.name, unread: true,
            icon: <span className="inline-flex shrink-0" style={{ color: folder.color }}><FolderIcon name={folder.icon} size={14} /></span> });
    }
    for (const note of sharedNotes) {
        const current = sharedNoteActive && location.pathname === `/note/${note.id}`;
        if (!current && (!note.unread || note.folder)) continue;
        pinnedShared.push({ key: note.id, to: `/note/${note.id}?shared=1`, label: displayNoteTitle(note.title), unread: !!note.unread && !current, note,
            icon: <FileText size={14} strokeWidth={1.7} className="shrink-0 text-[var(--color-ink-muted)]" /> });
    }
    pinnedShared.splice(5);
    const openSearch = () => {
        closeOnMobile();
        openCommandPalette();
    };

    return (
        <aside
            className="sidebar antialiased flex h-dvh w-[248px] shrink-0 select-none flex-col overflow-y-auto scrollbar-hide"
        >
            {/* Workspace */}
            <div className="group flex h-12 shrink-0 items-center justify-between px-2.5 pt-1.5">
                <button
                    onClick={() => setSwitching(true)}
                    className="flex h-8 min-w-0 items-center gap-2 rounded-md px-1.5 transition-colors duration-100 hover:bg-hover"
                >
                    <BrandMark size={20} />
                    <ChevronDown size={13} className="order-last shrink-0" />
                    <span className="truncate text-[13px] font-semibold tracking-tight text-[var(--color-ink)]">
                        {space?.name ?? t("sidebar.workspace")}
                    </span>
                </button>
                <div className="flex shrink-0 items-center gap-0.5">
                {user && <NotificationsButton onNavigate={closeOnMobile} />}
                <button
                    onClick={onClose}
                    className="sidebar-icon-button md:pointer-fine:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100!"
                    aria-label={t("sidebar.collapse")}
                    data-tip={t("sidebar.collapse")}
                    data-tip-keys={isMac ? "⌘\\" : "Ctrl+\\"}
                >
                    <PanelLeft size={15} strokeWidth={1.7} />
                </button>
                </div>
            </div>

            {/* Search + new document */}
            <div className="flex shrink-0 gap-1.5 px-2.5 pt-1">
                <button
                    onClick={openSearch}
                    aria-label={t("sidebar.search")}
                    className="ui-btn ui-btn-secondary ui-btn-field min-w-0 flex-1 shrink justify-start px-2 font-normal text-[var(--color-ink-muted)]"
                >
                    <Search size={14} strokeWidth={1.8} className="shrink-0" />
                    <span className="flex-1 truncate text-left">{t("sidebar.search")}</span>
                    <kbd className="ui-kbd hidden md:inline-flex">{isMac ? "⌘K" : "Ctrl K"}</kbd>
                </button>
                <button
                    onClick={createAndNavigate}
                    aria-label={t("sidebar.newNote")}
                    data-tip={t("sidebar.newNote")}
                    data-tip-keys="N"
                    className="ui-btn ui-btn-secondary w-[30px] px-0 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] pointer-coarse:w-9"
                >
                    <SquarePen size={14} strokeWidth={1.8} />
                </button>
            </div>

            {/* Primary navigation */}
            <div className="min-h-0 flex-1 overflow-y-auto scrollbar-hide">
            <nav className="mt-3 space-y-px px-2.5">
                <NavRow
                    icon={<Library size={15} strokeWidth={1.7} />}
                    label={t("sidebar.allNotes")}
                    count={notes.length}
                    active={libraryActive && selectedFolderId === null}
                    onClick={() => browse("/")}
                />
                <NavRow
                    icon={<Clock3 size={15} strokeWidth={1.7} />}
                    label={t("home.recentlyAccessed")}
                    active={location.pathname === "/recent"}
                    onClick={() => browse("/recent")}
                />
                <NavRow
                    icon={<Star size={15} strokeWidth={1.7} fill={selectedFolderId === FAVORITES_VIEW_ID ? "currentColor" : "none"} />}
                    label={t("sidebar.favorites")}
                    count={favoriteCount}
                    active={libraryActive && selectedFolderId === FAVORITES_VIEW_ID}
                    onClick={() => browse("/", FAVORITES_VIEW_ID)}
                />
                <NavRow icon={<LayoutGrid size={15} strokeWidth={1.7} />} label={t("sidebar.artifacts")}
                    active={artifactsActive} onClick={() => browse("/artifacts")} />
                <Popover.Root open={moreOpen} onOpenChange={setMoreOpen}>
                    <NavRow popover icon={<MoreHorizontal size={15} />} label={t("sidebar.more")}
                        active={moreOpen || incomingActive || sharingActive}
                        dot={hasUnread ? t("collab.unread") : undefined} />
                    <Popover.Portal>
                        <Popover.Content side={window.innerWidth < 768 ? "bottom" : "right"} align="start" sideOffset={8} collisionPadding={8}
                            aria-label={t("sidebar.more")}
                            className="ui-menu ui-pop z-50 max-h-[var(--radix-popover-content-available-height)] w-56 max-w-[calc(100vw-1rem)] space-y-px overflow-y-auto">
                            {(sharedNotes.length > 0 || sharedFolders.length > 0 || incomingActive) && <>
                                <NavRow
                                    icon={<Users size={15} strokeWidth={1.7} />}
                                    label={t("sidebar.sharedWithMe")}
                                    count={sharedNotes.length}
                                    dot={hasUnread ? t("collab.unread") : undefined}
                                    active={location.pathname === "/shared-with-me"}
                                    onClick={() => browse("/shared-with-me")}
                                />
                                {pinnedShared.length > 0 && (
                                    <div className="relative my-0.5 ml-[20px] space-y-px">
                                        {pinnedShared.map((item) => {
                                            const active = item.note ? sharedNoteActive && location.pathname === `/note/${item.note.id}` : false;
                                            const note = item.note && !item.note.folder ? item.note : null;
                                            return (
                                                <button key={item.key}
                                                    onClick={() => { setMoreOpen(false); navigate(item.to); closeOnMobile(); }}
                                                    onContextMenu={note && adapter.leaveSharedNote ? (e) => { e.preventDefault(); e.stopPropagation(); openMenu({ x: e.clientX, y: e.clientY, id: note.id, items: sharedMenuItems(note) }); } : undefined}
                                                    aria-current={active ? "page" : undefined}
                                                    className={`${sidebarButton} ${rowTone(active || (!!note && menuActiveId === note.id))}`}>
                                                    {item.icon}
                                                    <span className={`min-w-0 flex-1 truncate text-left ${item.unread ? "font-medium text-[var(--color-ink)]" : ""}`}>{item.label}</span>
                                                    {item.unread && <span role="img" aria-label={t("collab.unread")} className="size-1.5 shrink-0 rounded-full bg-[var(--color-accent)]" />}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </>}
                            {adapter.getSharedByMe && <>
                                <div className="sidebar-divider" />
                                <div className="px-2 py-1 text-xs font-medium text-[var(--color-ink-muted)]">{t("sidebar.sharing")}</div>
                                <NavRow icon={<Share2 size={15} strokeWidth={1.7} />} label={t("sidebar.sharedByMe")}
                                    active={location.pathname === "/shared-by-me"} onClick={() => browse("/shared-by-me")} />
                                <NavRow icon={<Globe size={15} strokeWidth={1.7} />} label={t("sidebar.published")}
                                    active={location.pathname === "/published"} onClick={() => browse("/published")} />
                            </>}
                        </Popover.Content>
                    </Popover.Portal>
                </Popover.Root>
            </nav>

            {/* Folders */}
            <div className="px-2.5 pb-3 pt-3">
                <div className="mb-1 flex h-6 items-center justify-between pl-2 pr-0.5">
                    <span className="text-xs font-medium text-[var(--color-ink-muted)]">{t("sidebar.folders")}</span>
                    <button
                        onClick={startCreateFolder}
                        className="sidebar-icon-button size-6!"
                        aria-label={t("sidebar.newFolder")}
                        data-tip={t("sidebar.newFolder")}
                    >
                        <FolderPlus size={14} strokeWidth={1.7} />
                    </button>
                </div>

                <p className="sr-only" aria-live="polite">{announcement}</p>
                <div className="space-y-px" onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setReorderAt(null); }}>
                    {(() => {
                        const isOpen = expandedFolders.has(UNCATEGORIZED_FOLDER_ID);
                        const isSelected = selectedFolderId === UNCATEGORIZED_FOLDER_ID;
                        return (
                            <div className="relative" {...dropProps(null)}>
                                <div className={`group relative ${sidebarRow} ${dropTarget === UNCATEGORIZED_FOLDER_ID ? dropTone : rowTone(isSelected)}`}>
                                    <FolderToggle open={isOpen} onToggle={() => toggleFolder(UNCATEGORIZED_FOLDER_ID)} />
                                    <button
                                        onClick={() => browse("/", UNCATEGORIZED_FOLDER_ID)}
                                        data-tip={space ? undefined : t("sidebar.uncategorizedHint")}
                                        aria-description={space ? undefined : t("sidebar.uncategorizedHint")}
                                        className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg pl-0.5 pr-2 text-left text-sm focus-visible:-outline-offset-2"
                                    >
                                        <span className="flex size-4 shrink-0 items-center justify-center text-[var(--color-ink-muted)]">
                                            <FolderOpen size={15} strokeWidth={1.7} />
                                        </span>
                                        <span className="flex min-w-0 flex-1 items-center gap-1.5">
                                            <span className="truncate font-medium">{t("sidebar.uncategorized")}</span>
                                            {!space && <LockKeyhole aria-hidden size={12} strokeWidth={1.7} className="shrink-0 text-[var(--color-ink-muted)]" />}
                                        </span>
                                        {uncategorizedNotes.length > 0 && (
                                            <span className={countTone}>{uncategorizedNotes.length}</span>
                                        )}
                                    </button>
                                </div>
                                <AnimatePresence initial={false}>
                                    {isOpen && uncategorizedNotes.length > 0 && (
                                        <motion.div key="uncategorized-notes" variants={collapse} initial="hidden" animate="show" exit="exit" className="overflow-hidden">
                                            {noteRows(uncategorizedNotes)}
                                        </motion.div>
                                    )}
                                </AnimatePresence>
                                {isOpen && uncategorizedNotes.length === 0 && emptyFolder}
                            </div>
                        );
                    })()}

                    {visibleRows.map(folder => {
                        const folderIndex = positions.get(folder.id)!;
                        const folderNotes = notesByFolder.get(folder.id) ?? [];
                        const isOpen = expandedFolders.has(folder.id);
                        const isSelected = selectedFolderId === folder.id;
                        const menuOpen = menuActiveId === folder.id;
                        return (
                            <div key={folder.id} style={{ marginInlineStart: (tree.path(folder.id).length - 1) * 12 }} className="relative" {...dropProps(folder.id)}>
                                {reorderAt === folderIndex && <span aria-hidden className="pointer-events-none absolute inset-x-1 -top-px z-10 h-0.5 rounded-full bg-[var(--color-accent)] forced-colors:bg-[Highlight]" />}
                                {reorderAt === folders.length && folderIndex === folders.length - 1 && <span aria-hidden className="pointer-events-none absolute inset-x-1 -bottom-px z-10 h-0.5 rounded-full bg-[var(--color-accent)] forced-colors:bg-[Highlight]" />}
                                <div
                                    draggable={folders.length > 1 && editingId !== folder.id && canDrag}
                                    onDragStart={(e) => {
                                        draggedFolder.current = folder.id;
                                        e.dataTransfer.effectAllowed = "move";
                                        e.dataTransfer.setData(FOLDER_DRAG_TYPE, folder.id);
                                        e.currentTarget.dataset.dragging = "";
                                    }}
                                    onDragEnd={(e) => { delete e.currentTarget.dataset.dragging; }}
                                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openMenu({ x: e.clientX, y: e.clientY, id: folder.id, items: folderMenuItems(folder) }); }}
                                    className={`group relative ${sidebarRow} ${dropTarget === folder.id ? dropTone : rowTone(isSelected || menuOpen)}`}
                                >
                                    <FolderToggle open={isOpen} onToggle={() => toggleFolder(folder.id)} />
                                    {/* The rename field replaces the row button: inside it, Space would click the button. */}
                                    {editingId === folder.id ? (
                                        <div className="flex min-w-0 flex-1 items-center gap-2 pl-0.5 pr-1 text-sm">
                                            <span className="flex size-4 shrink-0 items-center justify-center" style={{ color: folder.color }}>
                                                <FolderIcon name={folder.icon} size={15} />
                                            </span>
                                            <input
                                                ref={editRef}
                                                value={editValue}
                                                aria-label={t("sidebar.renameFolder")}
                                                onChange={(e) => setEditValue(e.target.value)}
                                                onBlur={commitRename}
                                                onKeyDown={(e) => {
                                                    if (isImeComposing(e)) return;
                                                    if (e.key !== "Enter" && e.key !== "Escape") return;
                                                    e.preventDefault(); // keep page shortcuts from also handling it
                                                    if (e.key === "Enter") commitRename();
                                                    else setEditingId(null);
                                                }}
                                                className="ui-input -ml-1.5 min-h-0 min-w-0 flex-1 rounded px-1.5 py-0 font-normal"
                                            />
                                        </div>
                                    ) : (
                                        <>
                                            <button
                                                onClick={() => browse("/", folder.id)}
                                                onDoubleClick={() => startRename(folder.id, folder.name)}
                                                className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg pl-0.5 pr-2 text-left text-sm focus-visible:-outline-offset-2"
                                            >
                                                <span className="flex size-4 shrink-0 items-center justify-center" style={{ color: folder.color }}>
                                                    <FolderIcon name={folder.icon} size={15} />
                                                </span>
                                                <span className="flex-1 truncate font-medium">{folder.name}</span>
                                                {folderNotes.length > 0 && (
                                                    <span className={`${countTone} pointer-coarse:hidden group-hover:invisible group-focus-within:invisible ${menuOpen ? "invisible" : ""}`}>{folderNotes.length}</span>
                                                )}
                                            </button>
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    const rect = e.currentTarget.getBoundingClientRect();
                                                    openMenu({ x: rect.right - 208, y: rect.bottom + 4, id: folder.id, items: folderMenuItems(folder) });
                                                }}
                                                className={`sidebar-icon-button mr-1 size-6! pointer-fine:absolute pointer-fine:right-0 ${menuOpen ? "" : "pointer-fine:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}
                                                aria-label={t("sidebar.moreActions")}
                                                aria-expanded={menuOpen}
                                            >
                                                <MoreHorizontal size={14} strokeWidth={1.7} />
                                            </button>
                                        </>
                                    )}
                                </div>

                                <AnimatePresence initial={false}>
                                    {isOpen && folderNotes.length > 0 && (
                                        <motion.div key="folder-notes" variants={collapse} initial="hidden" animate="show" exit="exit" className="overflow-hidden">
                                            {noteRows(folderNotes)}
                                        </motion.div>
                                    )}
                                </AnimatePresence>
                                {isOpen && folderNotes.length === 0 && !tree.children.has(folder.id) && emptyFolder}
                            </div>
                        );
                    })}
                </div>

                {folders.length === 0 && (
                    <p className="px-2 pt-1 text-xs leading-relaxed text-[var(--color-ink-muted)]/80">
                        {t("sidebar.foldersHint")}
                    </p>
                )}
            </div>

            </div>
            {/* Account + footer */}
            <div className="shrink-0">
                <div className="sidebar-divider" />
                <div className="flex flex-wrap items-center justify-between px-2.5 pb-2.5">
                    <AuthSection />
                    <button
                        onClick={() => browse("/trash")}
                        className="sidebar-icon-button pointer-coarse:size-11! aria-[current=page]:bg-pressed aria-[current=page]:text-[var(--color-ink)]"
                        aria-current={location.pathname === "/trash" ? "page" : undefined}
                        aria-label={trashLabel}
                        data-tip={trashLabel}
                    >
                        <Trash2 size={16} strokeWidth={1.7} />
                    </button>
                    {user && (
                        <button
                            onClick={() => navigate("/settings")}
                            className="sidebar-icon-button"
                            aria-label={t("sidebar.settings")}
                            data-tip={t("sidebar.settings")}
                        >
                            <Settings size={16} strokeWidth={1.7} />
                        </button>
                    )}
                </div>
            </div>
            {switching && <SpacePicker close={() => setSwitching(false)} onChoose={() => { navigate("/"); closeOnMobile(); }} share={setSharingFolder} />}
            <AnimatePresence>{sharingFolder && (
                <Suspense key={sharingFolder.id} fallback={null}>
                    <ShareDialog noteId={`folder:${sharingFolder.id}`} documentTitle={sharingFolder.name} showDocumentTitle onClose={() => setSharingFolder(null)} />
                </Suspense>
            )}</AnimatePresence>
            <Dialog open={deleteOpen} onClose={() => setDeleteOpen(false)} title={t("sidebar.deleteFolder")} panelClassName="w-full max-w-[340px] overflow-hidden">
                {pendingDelete && (
                    <>
                        <div className="space-y-1 p-3.5">
                            <h2 className="text-[14px] font-semibold text-[var(--color-ink)] wrap-anywhere">{t("sidebar.deleteFolderQuestion", { name: pendingDelete.name })}</h2>
                            <p className="text-[13px] leading-relaxed text-xssretty text-[var(--color-ink-muted)]">
                                {notesByFolder.get(pendingDelete.id)?.length
                                    ? t("sidebar.deleteFolderWithNotes", { count: notesByFolder.get(pendingDelete.id)!.length })
                                    : t("sidebar.deleteFolderEmpty")}
                            </p>
                        </div>
                        <div className="ui-dialog-foot">
                            <button type="button" autoFocus onClick={() => setDeleteOpen(false)} className="ui-btn ui-btn-ghost">{t("common.cancel")}</button>
                            <button type="button" onClick={() => { setDeleteOpen(false); void deleteFolder(pendingDelete.id); }} className="ui-btn ui-btn-danger">{t("common.delete")}</button>
                        </div>
                    </>
                )}
            </Dialog>
            <Dialog open={leaveOpen} onClose={() => setLeaveOpen(false)} title={t("sidebar.leaveShared")} panelClassName="w-full max-w-[340px] overflow-hidden">
                {pendingLeave && (
                    <>
                        <div className="space-y-1 p-3.5">
                            <h2 className="text-[14px] font-semibold text-[var(--color-ink)] wrap-anywhere">{t("sidebar.leaveSharedQuestion", { name: displayNoteTitle(pendingLeave.title) })}</h2>
                            <p className="text-[13px] leading-relaxed text-xssretty text-[var(--color-ink-muted)]">{t("sidebar.leaveSharedHint")}</p>
                        </div>
                        <div className="ui-dialog-foot">
                            <button type="button" autoFocus onClick={() => setLeaveOpen(false)} className="ui-btn ui-btn-ghost">{t("common.cancel")}</button>
                            <button type="button" onClick={() => void leaveShared(pendingLeave)} className="ui-btn ui-btn-danger">{t("sidebar.leaveSharedConfirm")}</button>
                        </div>
                    </>
                )}
            </Dialog>
        </aside>
    );
}
