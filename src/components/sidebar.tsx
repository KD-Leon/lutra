import { useState, useRef, useEffect, useMemo } from "react";
import { useNavigate, useLocation } from "react-router";
import {
    ChevronDown,
    ChevronRight,
    Clock3,
    FilePlus,
    FileText,
    Folder,
    FolderMinus,
    FolderOpen,
    FolderPlus,
    Globe,
    Library,
    MoreHorizontal,
    PanelLeft,
    Pencil,
    Search,
    Settings,
    Share2,
    SquarePen,
    Star,
    Trash2,
    Users,
} from "lucide-react";
import { useFolders, FAVORITES_VIEW_ID, UNCATEGORIZED_FOLDER_ID, isSystemFolderId } from "@/context/folders-context";
import { useNotes } from "@/context/notes-context";
import { useAdapter } from "@/context/adapter-context";
import { useAuth } from "@/context/auth-context";
import { AnimatePresence, motion } from "motion/react";
import { DarkModeToggle } from "./dark-mode-toggle";
import { BrandMark } from "./brand";
import { FolderIcon } from "./folder-icon";
import { useContextMenu, type ContextMenuItem } from "./context-menu";
import { collapse, popover } from "@/lib/motion";
import { AuthSection } from "./auth-section";
import { useLayoutControls } from "@/context/layout-context";
import type { Folder as FolderType, SharedNote } from "@/lib/adapter";
import { useT } from "@/i18n";
import { isMac } from "@/lib/hotkeys";
import { isDefaultNoteTitle } from "@/lib/note-preview";

const FOLDER_COLORS = [
    "#EF4444", "#F59E0B", "#10B981", "#3B82F6",
    "#8B5CF6", "#EC4899", "#F97316", "#06B6D4",
];

function NavRow({
    icon,
    label,
    active = false,
    expanded,
    variant = "navigation",
    onClick,
}: {
    icon: React.ReactNode;
    label: string;
    active?: boolean;
    expanded?: boolean;
    variant?: "navigation" | "create";
    onClick: () => void;
}) {
    return (
        <button
            onClick={onClick}
            aria-current={active && expanded === undefined ? "page" : undefined}
            aria-expanded={expanded}
            className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-sidebar-row transition-colors duration-150 focus-visible:-outline-offset-2 ${
                variant === "create"
                    ? "border border-[var(--color-sidebar-border)] bg-[var(--color-card)] text-[var(--color-ink)] font-medium shadow-hairline hover:bg-[var(--color-sidebar-active)]/50"
                    : active
                        ? "bg-[var(--color-sidebar-active)]/70 text-[var(--color-ink)] font-medium"
                        : "text-[var(--color-ink)]/80 hover:bg-[var(--color-sidebar-active)]/40"
            }`}
        >
            <span className={`shrink-0 ${active ? "text-[var(--color-ink)]/80" : "text-[var(--color-ink-muted)]/85"}`}>{icon}</span>
            <span className="flex-1 text-left truncate">{label}</span>
            {expanded !== undefined && (expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}
        </button>
    );
}

export function Sidebar({ onClose }: { onClose?: () => void }) {
    const t = useT();
    const navigate = useNavigate();
    const location = useLocation();
    const { folders, selectedFolderId, selectFolder, deleteFolder, renameFolder, updateFolderColor } = useFolders();
    const { notes, trash, trashStatus, moveNoteToFolder, deleteNote, setNoteFavorite } = useNotes();
    const adapter = useAdapter();
    const { user } = useAuth();
    const [sharedNotes, setSharedNotes] = useState<SharedNote[]>([]);
    const search = new URLSearchParams(location.search);
    const sharedNoteActive = location.pathname.startsWith("/note/") && (!!search.get("share") || search.get("shared") === "1");
    const sharingActive = sharedNoteActive || location.pathname === "/shared-by-me" || location.pathname === "/published";
    const [sharingOpen, setSharingOpen] = useState(sharingActive);
    const [incomingOpen, setIncomingOpen] = useState(sharedNoteActive);
    const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editValue, setEditValue] = useState("");
    const layoutControls = useLayoutControls();
    const setNewFolderOpen = layoutControls?.setNewFolderOpen ?? (() => {});
    const { openMenu, activeId: menuActiveId } = useContextMenu();
    const editRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (!user) return;
        let cancelled = false;
        const refresh = () => {
            adapter.getSharedWithMe().then((list) => {
                if (!cancelled) setSharedNotes(list);
            }).catch(() => {});
        };
        const id = window.setTimeout(refresh, 1200);
        window.addEventListener("kern:shares-changed", refresh);
        return () => {
            cancelled = true;
            window.clearTimeout(id);
            window.removeEventListener("kern:shares-changed", refresh);
        };
    }, [user, adapter]);

    useEffect(() => {
        if (editingId && editRef.current) editRef.current.focus();
    }, [editingId]);

    useEffect(() => {
        if (!selectedFolderId) return;
        setExpandedFolders((prev) => {
            if (prev.has(selectedFolderId)) return prev;
            const next = new Set(prev);
            next.add(selectedFolderId);
            return next;
        });
    }, [selectedFolderId]);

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
        () => notes.filter((n) => !n.folder_id).sort((a, b) => b.updated_at - a.updated_at),
        [notes]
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
        navigate(`/note/${id}${selectedFolderId && !isSystemFolderId(selectedFolderId) ? `?folder=${selectedFolderId}` : ""}`);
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
                navigate(`/note/${id}?folder=${folder.id}`);
                closeOnMobile();
            },
        },
        {
            type: "swatches", colors: FOLDER_COLORS, activeColor: folder.color,
            onSelectColor: (c) => { void updateFolderColor(folder.id, c); },
        },
        { type: "separator" },
        { type: "action", label: t("sidebar.renameFolder"), icon: <Pencil size={14} />, onSelect: () => startRename(folder.id, folder.name) },
        { type: "separator" },
        { type: "action", label: t("sidebar.deleteFolder"), icon: <Trash2 size={14} />, danger: true, onSelect: () => { void deleteFolder(folder.id); } },
    ];

    const noteMenuItems = (noteId: string, noteFolderId?: string | null): ContextMenuItem[] => {
        const moveTargets: ContextMenuItem[] = [
            ...(noteFolderId ? [{
                type: "action" as const,
                label: t("sidebar.moveOutOfFolder"),
                icon: <FolderMinus size={14} />,
                onSelect: () => moveNoteToFolder(noteId, null),
            }] : []),
            ...folders.filter((f) => f.id !== noteFolderId).map((f) => ({
                type: "action" as const,
                label: f.name,
                icon: <Folder size={14} />,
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
        items.push({ type: "action", label: t("common.delete"), icon: <Trash2 size={14} />, danger: true, onSelect: () => { void deleteNote(noteId); } });
        return items;
    };

    const libraryActive = location.pathname === "/" || (location.pathname.startsWith("/note/") && !sharedNoteActive);
    const browse = (path: string, folder: string | null = null) => {
        selectFolder(folder);
        navigate(path);
        closeOnMobile();
    };

    return (
        <aside
            className="sidebar w-[264px] h-dvh flex flex-col shrink-0 select-none overflow-y-auto scrollbar-hide"
        >
            {/* Workspace */}
            <div className="group px-3.5 pt-4 pb-1.5 flex items-center justify-between">
                <button
                    onClick={() => browse("/")}
                    className="flex items-center gap-2.5 min-w-0 -ml-1 px-1.5 py-1 rounded-[8px] hover:bg-[var(--color-sidebar-active)]/40 transition-colors"
                >
                    <BrandMark />
                    <span className="text-[13px] font-semibold tracking-tight text-[var(--color-ink)] truncate">
                        {t("sidebar.workspace")}
                    </span>
                </button>
                <button
                    onClick={onClose}
                    className="sidebar-icon-button opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                    aria-label={t("sidebar.collapse")}
                    title={t("sidebar.collapseTitle", { shortcut: isMac ? "⌘\\" : "Ctrl+\\" })}
                >
                    <PanelLeft size={17} strokeWidth={1.7} />
                </button>
            </div>

            {/* New document */}
            <div className="px-3 mt-1.5">
                <NavRow
                    variant="create"
                    icon={<SquarePen size={16} strokeWidth={1.7} />}
                    label={t("sidebar.newNote")}
                    onClick={createAndNavigate}
                />
            </div>

            {/* Primary navigation */}
            <div className="flex-1 min-h-32 overflow-y-auto scrollbar-hide">
            <nav className="px-3 mt-3 space-y-0.5">
                <NavRow
                    icon={<Library size={16} strokeWidth={1.7} />}
                    label={t("sidebar.allNotes")}
                    active={libraryActive && selectedFolderId === null}
                    onClick={() => browse("/")}
                />
                <NavRow
                    icon={<Clock3 size={16} strokeWidth={1.7} />}
                    label={t("home.recentlyAccessed")}
                    active={location.pathname === "/recent"}
                    onClick={() => browse("/recent")}
                />
                <NavRow
                    icon={<Star size={16} strokeWidth={1.7} fill={selectedFolderId === FAVORITES_VIEW_ID ? "currentColor" : "none"} />}
                    label={t("sidebar.favorites")}
                    active={libraryActive && selectedFolderId === FAVORITES_VIEW_ID}
                    onClick={() => browse("/", FAVORITES_VIEW_ID)}
                />
            </nav>

            {/* Folders */}
            <div className="px-3 pt-5 pb-4">
                <div className="flex items-center justify-between pl-2.5 pr-1 mb-1.5">
                    <span className="text-[11.5px] font-medium tracking-[0.02em] text-[var(--color-ink-muted)]/90">{t("sidebar.folders")}</span>
                    <button
                        onClick={startCreateFolder}
                        className="sidebar-icon-button h-6 w-6"
                        aria-label={t("sidebar.newFolder")}
                        title={t("sidebar.newFolder")}
                    >
                        <FolderPlus size={14} strokeWidth={1.7} />
                    </button>
                </div>

                <div className="space-y-0.5">
                    {folders.map((folder) => {
                        const folderNotes = notesByFolder.get(folder.id) ?? [];
                        const isOpen = expandedFolders.has(folder.id);
                        const isSelected = selectedFolderId === folder.id;
                        return (
                            <div key={folder.id} className="relative">
                                <div
                                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openMenu({ x: e.clientX, y: e.clientY, id: folder.id, items: folderMenuItems(folder) }); }}
                                    className={`group relative flex items-center pl-1.5 rounded-[8px] transition-colors ${
                                        isSelected ? "bg-[var(--color-sidebar-active)]/70" : "hover:bg-[var(--color-sidebar-active)]/40"
                                    }`}
                                >
                                    <button
                                        onClick={() => toggleFolder(folder.id)}
                                        className="w-4 h-8 flex items-center justify-center text-[var(--color-ink-muted)]/70 shrink-0"
                                        aria-label={isOpen ? t("sidebar.collapseFolder") : t("sidebar.expandFolder")}
                                        aria-expanded={isOpen}
                                    >
                                        {isOpen ? <ChevronDown size={12} strokeWidth={2} /> : <ChevronRight size={12} strokeWidth={2} />}
                                    </button>
                                    <button
                                        onClick={() => browse("/", folder.id)}
                                        className={`flex-1 min-w-0 flex items-center gap-2 py-[6px] text-[13px] text-left ${isSelected ? "text-[var(--color-ink)]" : "text-[var(--color-ink)]/85"}`}
                                    >
                                        <span
                                            className="w-[18px] h-[18px] flex items-center justify-center shrink-0"
                                            style={{ color: folder.color }}
                                        >
                                            <FolderIcon name={folder.icon} size={16} />
                                        </span>
                                        {editingId === folder.id ? (
                                            <input
                                                ref={editRef}
                                                value={editValue}
                                                onChange={(e) => setEditValue(e.target.value)}
                                                onBlur={commitRename}
                                                onKeyDown={(e) => { if (e.key === "Enter") commitRename(); if (e.key === "Escape") setEditingId(null); }}
                                                onClick={(e) => e.stopPropagation()}
                                                className="flex-1 min-w-0 bg-[var(--color-card)] border border-[var(--color-border-warm)] rounded-[6px] px-1.5 py-0.5 outline-none text-[13px] text-[var(--color-ink)] focus:border-[var(--color-accent)]"
                                            />
                                        ) : (
                                            <span className={`truncate ${isSelected ? "font-medium" : ""}`}>{folder.name}</span>
                                        )}
                                    </button>
                                    <span className={`flex items-center pr-1 transition-opacity ${menuActiveId === folder.id ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"}`}>
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                const rect = e.currentTarget.getBoundingClientRect();
                                                openMenu({ x: rect.right - 208, y: rect.bottom + 4, id: folder.id, items: folderMenuItems(folder) });
                                            }}
                                            className="sidebar-icon-button"
                                            aria-label={t("sidebar.moreActions")}
                                            title={t("sidebar.moreActions")}
                                            aria-expanded={menuActiveId === folder.id}
                                        >
                                            <MoreHorizontal size={15} strokeWidth={1.7} />
                                        </button>
                                    </span>
                                </div>

                                <AnimatePresence initial={false}>
                                    {isOpen && folderNotes.length > 0 && (
                                        <motion.div
                                            key="folder-notes"
                                            variants={collapse}
                                            initial="hidden"
                                            animate="show"
                                            exit="exit"
                                            className="overflow-hidden"
                                        >
                                            <div className="mt-0.5 mb-1 space-y-px">
                                                {folderNotes.map((note) => (
                                                    <button
                                                        key={note.id}
                                                        onClick={() => { navigate(`/note/${note.id}`); closeOnMobile(); }}
                                                        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openMenu({ x: e.clientX, y: e.clientY, id: note.id, items: noteMenuItems(note.id, note.folder_id) }); }}
                                                        className={`w-full flex items-center gap-2 pl-8 pr-2.5 py-[5px] rounded-[8px] text-[13px] transition-colors ${
                                                            location.pathname === `/note/${note.id}`
                                                                ? "bg-[var(--color-sidebar-active)] text-[var(--color-ink)] font-medium"
                                                                : "text-[var(--color-ink)]/85 hover:bg-[var(--color-sidebar-active)]/60"
                                                        }`}
                                                    >
                                                        <FileText size={14} strokeWidth={1.7} className="shrink-0 text-[var(--color-ink-muted)]" />
                                                        <span className="truncate">{displayNoteTitle(note.title)}</span>
                                                    </button>
                                                ))}
                                            </div>
                                        </motion.div>
                                    )}
                                </AnimatePresence>
                                {isOpen && folderNotes.length === 0 && (
                                    <p className="pl-8 my-1 text-[12px] text-[var(--color-ink-muted)]/70">{t("sidebar.emptyFolder")}</p>
                                )}
                            </div>
                        );
                    })}
                </div>

                {(() => {
                    const isOpen = expandedFolders.has(UNCATEGORIZED_FOLDER_ID);
                    const isSelected = selectedFolderId === UNCATEGORIZED_FOLDER_ID;
                    return (
                        <div className="relative">
                            <div className={`group relative flex items-center pl-1.5 rounded-[8px] transition-colors ${
                                isSelected ? "bg-[var(--color-sidebar-active)]/70" : "hover:bg-[var(--color-sidebar-active)]/40"
                            }`}>
                                <button
                                    onClick={() => toggleFolder(UNCATEGORIZED_FOLDER_ID)}
                                    className="w-4 h-8 flex items-center justify-center text-[var(--color-ink-muted)]/70 shrink-0"
                                    aria-label={isOpen ? t("sidebar.collapseFolder") : t("sidebar.expandFolder")}
                                    aria-expanded={isOpen}
                                >
                                    {isOpen ? <ChevronDown size={12} strokeWidth={2} /> : <ChevronRight size={12} strokeWidth={2} />}
                                </button>
                                <button
                                    onClick={() => browse("/", UNCATEGORIZED_FOLDER_ID)}
                                    className={`flex-1 min-w-0 flex items-center gap-2 py-[6px] text-[13px] text-left ${isSelected ? "text-[var(--color-ink)]" : "text-[var(--color-ink)]/85"}`}
                                >
                                    <span className="w-[18px] h-[18px] flex items-center justify-center shrink-0 text-[var(--color-ink-muted)]">
                                        <FolderOpen size={16} strokeWidth={1.7} />
                                    </span>
                                    <span className={`truncate ${isSelected ? "font-medium" : ""}`}>{t("sidebar.uncategorized")}</span>
                                </button>
                            </div>
                            <AnimatePresence initial={false}>
                                {isOpen && uncategorizedNotes.length > 0 && (
                                    <motion.div
                                        key="uncategorized-notes"
                                        variants={collapse}
                                        initial="hidden"
                                        animate="show"
                                        exit="exit"
                                        className="overflow-hidden"
                                    >
                                        <div className="mt-0.5 mb-1 space-y-px">
                                            {uncategorizedNotes.map((note) => (
                                                <button
                                                    key={note.id}
                                                    onClick={() => { navigate(`/note/${note.id}`); closeOnMobile(); }}
                                                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openMenu({ x: e.clientX, y: e.clientY, id: note.id, items: noteMenuItems(note.id, note.folder_id) }); }}
                                                    className={`w-full flex items-center gap-2 pl-8 pr-2.5 py-[5px] rounded-[8px] text-[13px] transition-colors ${
                                                        location.pathname === `/note/${note.id}`
                                                            ? "bg-[var(--color-sidebar-active)] text-[var(--color-ink)] font-medium"
                                                            : "text-[var(--color-ink)]/85 hover:bg-[var(--color-sidebar-active)]/60"
                                                    }`}
                                                >
                                                    <FileText size={14} strokeWidth={1.7} className="shrink-0 text-[var(--color-ink-muted)]" />
                                                    <span className="truncate">{displayNoteTitle(note.title)}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                            {isOpen && uncategorizedNotes.length === 0 && (
                                <p className="pl-8 my-1 text-[12px] text-[var(--color-ink-muted)]/70">{t("sidebar.emptyFolder")}</p>
                            )}
                        </div>
                    );
                })()}

                {folders.length === 0 && (
                    <p className="px-2.5 text-[13px] leading-relaxed text-[var(--color-ink-muted)]/80">
                        {t("sidebar.foldersHint")}
                    </p>
                )}
            </div>

            </div>
            {/* Account + footer */}
            <div className="shrink-0">
                <div className="sidebar-divider" />
                <div className="px-3 pb-2 space-y-0.5">
                    {(adapter.getSharedByMe || sharedNotes.length > 0) && <>
                        <NavRow
                            icon={<Share2 size={16} strokeWidth={1.7} />}
                            label={t("sidebar.sharing")}
                            active={sharingActive && !sharingOpen}
                            expanded={sharingOpen}
                            onClick={() => setSharingOpen((open) => !open)}
                        />
                        {sharingOpen && (
                            <div className="pl-5 space-y-0.5">
                                {sharedNotes.length > 0 && <>
                                    <NavRow
                                        icon={<Users size={16} strokeWidth={1.7} />}
                                        label={t("sidebar.sharedWithMe")}
                                        active={sharedNoteActive && !incomingOpen}
                                        expanded={incomingOpen}
                                        onClick={() => setIncomingOpen((open) => !open)}
                                    />
                                    {incomingOpen && (
                                        <div className="pl-5 max-h-32 overflow-y-auto scrollbar-hide space-y-px">
                                            {sharedNotes.map((note) => (
                                                <NavRow
                                                    key={note.id}
                                                    icon={<FileText size={14} strokeWidth={1.7} />}
                                                    label={displayNoteTitle(note.title)}
                                                    active={sharedNoteActive && location.pathname === `/note/${note.id}`}
                                                    onClick={() => {
                                                        navigate(`/note/${note.id}?shared=1`);
                                                        closeOnMobile();
                                                    }}
                                                />
                                            ))}
                                        </div>
                                    )}
                                </>}
                                {adapter.getSharedByMe && <>
                                    <NavRow icon={<Share2 size={16} strokeWidth={1.7} />} label={t("sidebar.sharedByMe")}
                                        active={location.pathname === "/shared-by-me"} onClick={() => browse("/shared-by-me")} />
                                    <NavRow icon={<Globe size={16} strokeWidth={1.7} />} label={t("sidebar.published")}
                                        active={location.pathname === "/published"} onClick={() => browse("/published")} />
                                </>}
                            </div>
                        )}
                    </>}
                    <NavRow icon={<Trash2 size={16} strokeWidth={1.7} />}
                        label={trashStatus === "ready" && trash.length ? t("sidebar.trashCount", { count: trash.length }) : t("sidebar.trash")}
                        active={location.pathname === "/trash"} onClick={() => browse("/trash")} />
                </div>
                <div className="flex flex-wrap items-center justify-between border-t border-[var(--color-border-warm)]/50">
                    <AuthSection hasNotes={notes.length > 0} />
                    <div className="pr-3 pb-3 pt-2 flex items-center gap-1">
                        <button
                            onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true }))}
                            className="sidebar-icon-button"
                            aria-label={t("sidebar.search")}
                            title={t("sidebar.searchCommands", { shortcut: isMac ? "⌘K" : "Ctrl+K" })}
                        >
                            <Search size={18} strokeWidth={1.7} />
                        </button>
                        <DarkModeToggle />
                        {user && !user.isAnonymous && (
                            <button
                                onClick={() => navigate("/settings")}
                                className="sidebar-icon-button"
                                aria-label={t("sidebar.settings")}
                                title={t("sidebar.settings")}
                            >
                                <Settings size={18} strokeWidth={1.7} />
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </aside>
    );
}
