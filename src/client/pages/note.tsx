import { folderTree } from "@/lib/folder-tree";
import { documentCacheName } from "@/lib/account-cache";
import { lazy, Suspense, useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { useLocation, useParams, useNavigate, useSearchParams } from "react-router";
import { Maximize2, Minimize2, Search, ListTree, ArrowLeft, Check, ChevronRight, Share2, History, Trash2, FolderInput, FolderMinus, ChevronLeft, PanelLeft, Star, MessageSquare, Lock, FileQuestion, WifiOff, Palette } from "lucide-react";
import { FolderIcon } from "@/components/folder-icon";
import { Otter } from "@/components/otter";
import { InlineSignIn } from "@/components/auth-section";
import { UnavailableState } from "@/components/unavailable-state";
import { ShareDialog } from "@/components/share-dialog";
import { CollaboratorAvatar, type Collaborator } from "@/components/collaborator-avatar";
import { AccessRequest, SharedBy, WorkspaceLink } from "@/components/access-request";
import { useCollaboration } from "@/context/collaboration-context";
import { X } from "lucide-react";
import { NoteIndex } from "@/components/note-index";
import { NoteHistory } from "@/components/note-history";
import { NoteStylePanel } from "@/components/note-style-panel";
import { useNotes } from "@/context/notes-context";
import { useFolders } from "@/context/folders-context";
import { useSpaceMoves } from "@/components/space-picker";
import { useAdapter } from "@/context/adapter-context";
import type { Note, NoteVisit } from "@/lib/adapter";
import { useAuth } from "@/context/auth-context";
import { isImeComposing, useHotkeys } from "@/lib/hotkeys";
import { StorageBadge, OfflineBanner } from "@/components/sync-status";
import { useT } from "@/i18n";
import { isDefaultNoteTitle } from "@/lib/note-preview";
import { turnBook } from "@/lib/book-motion";
import { usePageTitle } from "@/lib/use-page-title";
import { useLayoutControls } from "@/context/layout-context";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { popover, enter } from "@/lib/motion";
import { useTouchDevice } from "@/lib/touch-device";
import type { EditorAiContext } from "@/lib/ai-context";
import { AI_ENABLED } from "@/lib/ai-enabled";
import { paperColors, readNoteEditorStyle, wallpaperImage, writeNoteEditorStyle, SYNC_WALLPAPER_KEY, EDITOR_WALLPAPER_KEY, type NoteEditorStyle } from "@/lib/editor-style";
import { toast } from "sonner";
import { NoteLoading } from "@/components/note-loading";
import "@blocknote/mantine/style.css";
import "@/styles/blocknote-overrides.css";

const Editor = lazy(() => import("@/components/editor").then((m) => ({ default: m.Editor })));

function NoteMenu({
    style,
    noteId,
    currentFolderId,
    isOwner,
    artifact,
    showFind,
    onFocusMode,
    onShowHistory,
    onClose,
}: {
    style: NoteEditorStyle;
    noteId: string;
    currentFolderId?: string | null;
    isOwner: boolean;
    artifact: boolean;
    showFind: boolean;
    onFocusMode: () => void;
    onShowHistory: () => void;
    onClose: () => void;
}) {
    const t = useT();
    const navigate = useNavigate();
    const { allFolders } = useFolders();
    const current = allFolders.find(f => f.id === currentFolderId);
    const root = current?.is_space ? current.id : current?.space_id ?? null;
    const folders = allFolders.filter(f => !f.is_space && (f.space_id ?? null) === root);
    const tree = folderTree(folders);
    const spaceMoves = useSpaceMoves();
    const { deleteNote, moveNoteToFolder } = useNotes();
    const [showFolders, setShowFolders] = useState(false);
    const handleDelete = () => {
        deleteNote(noteId);
        navigate("/", { viewTransition: true });
    };

    const handleMove = (folderId: string | null) => {
        moveNoteToFolder(noteId, folderId);
        onClose();
    };

    const updateStyle = (change: Partial<NoteEditorStyle>) => {
        if (!writeNoteEditorStyle(noteId, change)) {
            toast.error(t("settings.styleSaveFailed"));
            return;
        }
        const global = change.syncWallpaper !== undefined || (style.syncWallpaper && change.wallpaper);
        window.dispatchEvent(new CustomEvent("kern:editor-style-change", { detail: global ? {} : { noteId } }));
    };

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (isImeComposing(e) || e.key !== "Escape" || (e.target instanceof Element && e.target.closest('[role="dialog"]'))) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            onClose();
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [onClose]);

    const folderRow = (folderId: string | null, name: string, icon: React.ReactNode) => (
        <button key={folderId ?? "none"} onClick={() => handleMove(folderId)} aria-current={folderId === (currentFolderId ?? null)} className="ui-menu-item">
            {icon}
            <span className="min-w-0 flex-1 truncate">{name}</span>
            {folderId === (currentFolderId ?? null) && <Check size={13} strokeWidth={2.2} className="text-[var(--color-ink)]!" />}
        </button>
    );

    return (
        <>
            <motion.div
                variants={popover}
                initial="hidden"
                animate="show"
                className="ui-menu ui-menu-page-style sm:absolute sm:right-0 sm:top-full z-50 sm:mt-1 sm:origin-top-right overflow-y-auto"
            >
                {showFolders ? (
                    <>
                        <button autoFocus onClick={() => setShowFolders(false)} className="ui-menu-item text-[var(--color-ink-muted)]">
                            <ChevronLeft size={14} /> {t("common.back")}
                        </button>
                        <div className="ui-menu-sep" />
                        {folderRow(root, t("editor.note.noFolder"), <FolderMinus size={14} />)}
                        {!artifact && tree.ordered.map((f) => folderRow(f.id, tree.path(f.id).map(p => p.name).join(" / "),
                            <span className="inline-flex shrink-0" style={{ color: f.color }}><FolderIcon name={f.icon} size={14} /></span>))}
                        {spaceMoves(noteId, currentFolderId).map((item, index) => item.type === "action" && (
                            <button key={index} className="ui-menu-item" onClick={() => { item.onSelect(); onClose(); }}>{item.icon}<span className="truncate">{item.label}</span></button>
                        ))}
                    </>
                ) : (
                    <>
                        <NoteStylePanel style={style} onChange={updateStyle} />
                        <div className="mt-4">
                            <div className="ui-menu-sep" />
                        </div>
                        {showFind && <button className="ui-menu-item" onClick={() => { onClose(); onFocusMode(); }}>
                            <Maximize2 size={14} />{t("editor.focusMode")}
                        </button>}
                        {showFind && <button className="ui-menu-item" onClick={() => { onClose(); window.dispatchEvent(new Event("lutra:find")); }}>
                            <Search size={14} />{t("editor.find.title")}
                        </button>}
                        <button onClick={() => setShowFolders(true)} className="ui-menu-item">
                            <FolderInput size={14} />
                            <span className="flex-1">{t("editor.note.moveToFolder")}</span>
                            <ChevronRight size={13} />
                        </button>
                        {/* Mobile-only: show controls that are hidden from the top bar */}
                        {isOwner && (
                            <button onClick={() => { onShowHistory(); onClose(); }} className="ui-menu-item sm:hidden">
                                <History size={14} /> {t("editor.history.title")}
                            </button>
                        )}
                        <div className="ui-menu-sep" />
                        <button onClick={handleDelete} className="ui-menu-item" data-danger>
                            <Trash2 size={14} /> {t("editor.note.delete")}
                        </button>
                    </>
                )}
            </motion.div>
        </>
    );
}

export function NotePage({ newNoteId }: { newNoteId?: string }) {
    const { id } = useParams<{ id: string }>();
    const [searchParams] = useSearchParams();
    const shareToken = searchParams.get("share") || undefined;
    const shared = !!shareToken || searchParams.get("shared") === "1";
    return <NoteWorkspace key={`${id}:${shared}:${shareToken ?? ""}`} id={id} isNewNote={id === newNoteId} shared={shared} shareToken={shareToken} folderId={searchParams.get("folder") ?? undefined} />;
}

export function NoteWorkspace({ id, isNewNote, shared, shareToken, folderId: requestedFolderId, onBackToFolder }: { id?: string; isNewNote?: boolean; shared: boolean; shareToken?: string; folderId?: string; onBackToFolder?: () => void }) {
    const reduced = useReducedMotion();
    const t = useT();
    const navigate = useNavigate();
    const { notes, setNoteFavorite } = useNotes();
    const [params] = useSearchParams();
    const from = params.get("from");
    const { allFolders: folders, selectFolder, deletedFolderIds } = useFolders();
    const folderId = requestedFolderId && !deletedFolderIds.has(requestedFolderId) ? requestedFolderId : undefined;
    const adapter = useAdapter();
    const { user, loading: authLoading, failed: authFailed, retry: retryAuth } = useAuth();

    const [showShare, setShowShare] = useState(false);
    const [showComments, setShowComments] = useState(false);
    const [showAssistant, setShowAssistant] = useState(false);
    const touchDevice = useTouchDevice();
    const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
    const [focusId, setFocusId] = useState<string>();
    const focused = !!id && focusId === id;
    const [outlineOpen, setOutlineOpen] = useState(false);
    const articleRef = useRef<HTMLDivElement>(null);
    const [showHistory, setShowHistory] = useState(() => new URLSearchParams(window.location.search).get("history") === "1");
    const [showMenu, setShowMenu] = useState(false);
    const menuRoot = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!showMenu) return;
        const dismissOutside = (event: PointerEvent) => {
            const root = menuRoot.current;
            if (!root || root.querySelector('[aria-haspopup="dialog"][aria-expanded="true"]')) return;
            if (!event.composedPath().includes(root)) setShowMenu(false);
        };
        document.addEventListener("pointerdown", dismissOutside, true);
        return () => document.removeEventListener("pointerdown", dismissOutside, true);
    }, [showMenu]);
    const [editorKey, setEditorKey] = useState(0);
    const [editorLoading, setEditorLoading] = useState(true);
    const [noteState, setNoteState] = useState<"checking" | "ready" | "not-found" | "failed">("checking");
    const [noteMeta, setNoteMeta] = useState<Partial<Note> | null>(null);
    const [titleSlot, setTitleSlot] = useState<HTMLSpanElement | null>(null);
    const [liveTitle, setLiveTitle] = useState<string | undefined>(undefined);
    const [accessRevoked, setAccessRevoked] = useState(false);
    const [openComments, setOpenComments] = useState(0);
    const [visit, setVisit] = useState<NoteVisit | null>(null);
    const [showChanges, setShowChanges] = useState(false);
    const [accessCheck, setAccessCheck] = useState(0);
    const recheckAccess = useCallback(() => setAccessCheck((n) => n + 1), []);
    const { refreshNotices } = useCollaboration();
    const threadParam = params.get("thread");
    const manageParam = params.get("manage") === "1";
    const [noteStyle, setNoteStyle] = useState<NoteEditorStyle>(() => id ? readNoteEditorStyle(id) : { font: "system" as const, wallpaper: "plain" as const });

    useEffect(() => {
        const onStyleChange = (event: Event) => {
            const noteId = (event as CustomEvent<{ noteId?: string }>).detail?.noteId;
            if (noteId && noteId !== id) return;
            if (id) setNoteStyle(readNoteEditorStyle(id));
        };
        const onStorage = (event: StorageEvent) => {
            if (!event.key || event.key === SYNC_WALLPAPER_KEY || event.key === EDITOR_WALLPAPER_KEY) onStyleChange(event);
        };
        if (id) setNoteStyle(readNoteEditorStyle(id));
        window.addEventListener("storage", onStorage);
        window.addEventListener("kern:editor-style-change", onStyleChange);
        return () => {
            window.removeEventListener("storage", onStorage);
            window.removeEventListener("kern:editor-style-change", onStyleChange);
        };
    }, [id]);

    useLayoutEffect(() => {
        const pane = document.querySelector("main");
        if (!pane) return;
        const image = wallpaperImage(noteStyle.wallpaper);
        if (!image) return;
        pane.dataset.noteWallpaper = noteStyle.wallpaper;
        pane.style.setProperty("--note-wallpaper", `${image}, ${wallpaperImage(noteStyle.wallpaper, true)}`);
        return () => {
            delete pane.dataset.noteWallpaper;
            pane.style.removeProperty("--note-wallpaper");
        };
    }, [noteStyle.wallpaper]);

    // Save guard: blocks editor saves during restore
    // so the old editor's unmount flush can't overwrite restored content
    const saveGuardRef = useRef(false);
    const aiContextRef = useRef<EditorAiContext | null>(null);

    const standalone = !!shareToken;
    const note = standalone ? undefined : notes.find((n) => n.id === id);
    const effectiveFolderId = (note ? note.folder_id : folderId) || null;

    // Called AFTER the API call completes (guard already set by NoteHistory).
    // Cleans up stale state and remounts the editor.
    const handleContentReset = useCallback(async () => {
        if (!id) return;
        setShowHistory(false);
        if (shared || (noteMeta?.permission && noteMeta.permission !== "owner")) {
            const meta = await adapter.getNoteMeta(id, shareToken).catch(() => {
                setNoteState("failed");
                return undefined;
            });
            if (meta === undefined) return;
            if (!meta) {
                setAccessRevoked(true);
                return;
            }
            setNoteMeta(meta);
            setLiveTitle(meta?.title);
            setEditorKey(k => k + 1);
            return;
        }
        await new Promise<void>((resolve) => {
            const req = indexedDB.deleteDatabase(documentCacheName(user?.id ?? "", id));
            req.onsuccess = req.onerror = req.onblocked = () => resolve();
        });
        const meta = await adapter.getNoteMeta(id).catch(() => null);
        if (meta) {
            setNoteMeta(meta);
            setLiveTitle(meta.title);
        }
        setEditorKey((k) => k + 1);
    }, [id, adapter, shared, shareToken, noteMeta?.permission, user?.id]);

    const handleAccessRevoked = useCallback(() => {
        if (shared || (noteMeta?.permission && noteMeta.permission !== "owner")) setAccessRevoked(true);
        else setNoteState("not-found");
        try {
            if (id && user && typeof indexedDB !== "undefined") indexedDB.deleteDatabase(documentCacheName(user.id, id));
        } catch {}
    }, [id, shared, noteMeta?.permission, user?.id]);

    // Check note access + lock state — wait for auth first
    useEffect(() => {
        if (!id || authLoading || !user) return;
        if (isNewNote && !shared && !shareToken && accessCheck === 0) {
            setNoteState("ready");
            return;
        }
        let cancelled = false;
        adapter.getNoteMeta(id, shareToken).then((meta) => {
            if (cancelled) return;
            if (!meta) {
                setNoteState(shared ? "not-found" : "ready");
                return;
            }
            setNoteMeta(meta);
            setNoteState("ready");
        }).catch(() => {
            if (!cancelled) setNoteState(shared ? "failed" : "ready");
        });
        return () => { cancelled = true; };
    }, [id, adapter, shared, shareToken, authLoading, user, accessCheck, isNewNote]);

    const visited = useRef(false);
    const hasMeta = !!noteMeta;
    useEffect(() => {
        if (!id || !user || !hasMeta || visited.current) return;
        visited.current = true;
        adapter.visitNote(id, shareToken).then((result) => {
            setVisit(result);
            refreshNotices();
        }).catch(() => {});
    }, [id, user, hasMeta, adapter, shareToken, refreshNotices]);

    useEffect(() => {
        if (threadParam) { setShowAssistant(false); setShowComments(true); }
    }, [threadParam]);

    useEffect(() => {
        if (manageParam && noteMeta?.permission === "owner" && !standalone) setShowShare(true);
    }, [manageParam, noteMeta?.permission, standalone]);

    const fromShelf = useLocation().state?.fromShelf === true;
    const handleBack = useCallback(() => {
        if (from === "artifacts" || from === "recent" || from === "shared-by-me" || from === "published" || from === "shared-with-me") {
            navigate(`/${from}`, { replace: true });
            return;
        }
        if (effectiveFolderId) selectFolder(effectiveFolderId);
        if (fromShelf && id) turnBook(id, "close", () => navigate("/"));
        else navigate("/", { viewTransition: true });
    }, [effectiveFolderId, selectFolder, navigate, from, fromShelf, id]);

    const toggleComments = () => {
        if (showComments) {
            setShowComments(false);
            return;
        }
        setShowAssistant(false);
        setShowComments(true);
    };

    const toggleAssistant = () => {
        if (showAssistant) {
            setShowAssistant(false);
            return;
        }
        setShowComments(false);
        setShowAssistant(true);
    };

    useHotkeys(standalone ? [] : [
        {
            key: "escape",
            when: () => !document.querySelector("[data-editor-find]"),
            handler: () => {
                if (showAssistant && !touchDevice) setShowAssistant(false);
                else if (focused) setFocusId(undefined);
                else handleBack();
            },
            allowInInput: true,
        },
    ]);

    const layout = useLayoutControls();

    const tabTitle = liveTitle !== undefined ? liveTitle : note?.title || noteMeta?.title;
    usePageTitle(noteState === "not-found" || noteState === "failed" || accessRevoked || authFailed ? null
        : noteState === "checking" && tabTitle === undefined ? undefined
        : isDefaultNoteTitle(tabTitle) ? t("common.untitled") : tabTitle);

    if (!id) return <div className="p-8 text-sm text-[var(--color-ink-muted)]">{t("editor.note.notFound")}</div>;

    const folderName = standalone || noteMeta?.kind === "artifact" ? undefined : folders.find((f) => f.id === effectiveFolderId)?.name;
    const storedTitle = note?.title || noteMeta?.title;
    const noteTitle = liveTitle !== undefined ? liveTitle : storedTitle;
    const permission = noteMeta?.permission ?? (shared ? "view" : "owner");
    const canManage = !standalone && permission === "owner";
    const canUseAssistant = noteState === "ready" && AI_ENABLED && canManage && !touchDevice;
    const canEdit = permission === "edit" || permission === "owner";
    const isViewOnly = !canEdit || accessRevoked;
    const canComment = (canEdit || permission === "comment") && !accessRevoked;
    const canSeeHistory = canManage || (permission === "edit" && !accessRevoked);
    const changes = visit?.since && (visit.changed.length || visit.removed) ? visit : null;

    // Not found / no access
    if (noteState === "not-found" || accessRevoked) {
        const locked = standalone && !accessRevoked;
        const canRequest = shared && !accessRevoked && !!user && !user.isAnonymous;
        return (
            <UnavailableState
                standalone={standalone}
                icon={accessRevoked || locked ? Lock : FileQuestion}
                footer={locked && user?.isAnonymous ? <InlineSignIn /> : undefined}
                title={accessRevoked ? t("editor.note.accessRevoked") : locked ? t("editor.note.noAccess") : t("editor.note.notFound")}
                description={accessRevoked ? t("editor.note.accessRevokedDescription") : locked ? t("editor.note.noAccessDescription") : t("editor.note.notFoundDescription")}
            >
                {canRequest && <AccessRequest token={shareToken} noteId={id} onGranted={recheckAccess} />}
                <button type="button" onClick={() => navigate("/")} className={`ui-btn ${canRequest ? "ui-btn-secondary" : "ui-btn-primary"}`}>
                    {t("editor.note.goHome")}
                </button>
            </UnavailableState>
        );
    }

    const checking = noteState === "checking";
    if (noteState === "failed" || (checking && authFailed)) {
        return (
            <UnavailableState
                standalone={standalone}
                alert
                icon={WifiOff}
                title={t("editor.note.loadFailed")}
                description={authFailed ? t("editor.note.loadFailedDescription") : undefined}
            >
                <button type="button" onClick={authFailed ? retryAuth : () => navigate(0)} className="ui-btn ui-btn-primary">
                    {t("common.retry")}
                </button>
            </UnavailableState>
        );
    }

    const hideHeader = checking && (shared || !note);
    const showIndex = canManage && id && noteMeta?.kind !== "artifact" && !hideHeader;
    const folder = standalone ? undefined : folders.find((f) => f.id === effectiveFolderId);

    return (
        <div className="note-workspace-shell flex min-h-full flex-col" data-writing-focus={focused || undefined} data-spacing={noteStyle.spacing} data-wallpaper={noteStyle.wallpaper} style={paperColors(noteStyle)}>
            <div className="flex flex-1 flex-col">
            {/* Workspace header — breadcrumb + actions */}
            {focused ? <div className="note-workspace-bar sticky top-0 z-30 flex items-center justify-end px-3">
                <button className="ui-icon-btn" aria-label={t("editor.exitFocus")} data-tip={t("editor.exitFocus")} onClick={() => setFocusId(undefined)}>
                    <Minimize2 size={16} />
                </button>
            </div> : hideHeader ? <div className="note-workspace-bar" /> : <div className="note-workspace-bar sticky top-0 z-30 flex items-center justify-between gap-3 px-2 sm:px-3">
                {standalone && (
                    <div className="flex min-w-0 items-center gap-1.5 pl-1">
                        {onBackToFolder && (
                            <button type="button" onClick={onBackToFolder} aria-label={t("common.back")} data-tip={t("common.back")} className="ui-icon-btn -ml-1">
                                <ArrowLeft size={15} strokeWidth={1.7} />
                            </button>
                        )}
                        {noteMeta?.owner && <SharedBy owner={noteMeta.owner} />}
                    </div>
                )}
                {!standalone && (
                    <div className="flex min-w-0 items-center gap-1">
                        {layout && !layout.sidebarVisible && (
                            <button
                                onClick={layout.openSidebar}
                                aria-label={t("sidebar.expand")}
                                data-tip={t("sidebar.expand")}
                                className="ui-icon-btn"
                            >
                                <PanelLeft size={15} strokeWidth={1.7} />
                            </button>
                        )}
                        <button
                            onClick={handleBack}
                            aria-label={t("common.back")}
                            data-tip={t("common.back")}
                            data-tip-keys="Esc"
                            className="ui-icon-btn"
                        >
                            <ArrowLeft size={15} strokeWidth={1.7} />
                        </button>
                        <div className="note-workspace-crumb ml-1 hidden min-w-0 items-center gap-1.5 text-sidebar-row sm:flex">
                            {folderName && folder && (
                                <>
                                    <button onClick={handleBack} className="-mx-1 flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-[var(--color-ink-muted)] transition-colors duration-100 hover:bg-hover hover:text-[var(--color-ink)]">
                                        <span className="inline-flex shrink-0" style={{ color: folder.color }}><FolderIcon name={folder.icon} size={13} /></span>
                                        <span className="max-w-[160px] truncate">{folderName}</span>
                                    </button>
                                    <span className="text-[var(--color-ink-muted)]/40">/</span>
                                </>
                            )}
                            {!canManage && noteMeta?.owner && (
                                <>
                                    <SharedBy owner={noteMeta.owner} />
                                    <span className="text-[var(--color-ink-muted)]/40">/</span>
                                </>
                            )}
                            {noteMeta?.kind === "artifact" && canEdit && !accessRevoked ? <span ref={setTitleSlot} className="min-w-0" /> :
                            <span className={`max-w-[360px] truncate ${!isDefaultNoteTitle(noteTitle) ? "font-medium text-[var(--color-ink-muted)]" : "text-[var(--color-ink-muted)]"}`}>
                                {isDefaultNoteTitle(noteTitle) ? t("common.untitled") : noteTitle!.trim()}
                            </span>}
                        </div>
                    </div>
                )}
                <div inert={checking} className="ml-auto flex shrink-0 items-center gap-0.5 text-[var(--color-ink-muted)]">
                    {/* Permission badges */}
                    {isViewOnly && (
                        <span className="ui-badge mr-1 bg-blue-500/10 text-blue-600 dark:text-blue-400">
                            {t(canComment ? "collab.level.comment" : "editor.note.viewOnly")}
                        </span>
                    )}
                    {!canManage && canEdit && (
                        <span className="ui-badge mr-1 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                            {t("editor.note.canEdit")}
                        </span>
                    )}

                    {/* Active collaborators */}
                    {(() => {
                        const typingNames = collaborators.filter((c) => c.editing).map((c) => c.name);
                        const label = typingNames.length > 0
                            ? t("share.collab.typing", { name: typingNames.join("、") })
                            : t("share.collab.online", { count: collaborators.length });
                        return <AnimatePresence>
                            {collaborators.length > 0 && <motion.div
                                key="presence" variants={reduced ? undefined : popover} initial="hidden" animate="show" exit="exit"
                                role="group"
                                className={`${standalone ? "flex" : "hidden sm:flex"} mr-1 h-7 items-center gap-1.5 rounded-md px-1`}
                                aria-label={label}
                            >
                                <span className="relative flex -space-x-1.5 items-center">
                                    <AnimatePresence initial={false} mode="popLayout">
                                        {collaborators.slice(0, 4).map((c) => (
                                            <motion.button key={c.id} layout={reduced ? false : "position"}
                                                initial={reduced ? false : { opacity: 0, scale: 0.85 }}
                                                animate={{ opacity: 1, scale: 1 }}
                                                exit={{ opacity: 0, scale: 0.85 }} transition={reduced ? { duration: 0 } : enter} type="button"
                                                onClick={() => window.dispatchEvent(new CustomEvent("kern:jump-to-collaborator", { detail: c.id }))}
                                                aria-label={t("collab.jumpTo", { name: c.name })}
                                                data-tip={t("collab.jumpTo", { name: c.name })}
                                                className="relative inline-flex rounded-full hover:z-10 hover:-translate-y-px focus-visible:z-10 [&>span]:pointer-events-none">
                                                <CollaboratorAvatar collaborator={c} />
                                            </motion.button>
                                        ))}
                                    </AnimatePresence>
                                </span>
                                <motion.span key={label} initial={reduced ? false : { opacity: 0, y: 2 }}
                                    animate={{ opacity: 1, y: 0 }} transition={enter}
                                    className="hidden max-w-40 items-center text-xs text-ink-muted sm:flex">
                                    <span className="truncate">{label}</span>
                                    {typingNames.length > 0 && <span aria-hidden className="collab-typing"><i /><i /><i /></span>}
                                </motion.span>
                            </motion.div>}
                        </AnimatePresence>;
                    })()}

                    {showIndex && <button className="ui-icon-btn" aria-label={t("sidebar.outline")} data-tip={t("sidebar.outline")}
                        data-outline-trigger aria-expanded={outlineOpen} onClick={() => setOutlineOpen(value => !value)}><ListTree size={16} /></button>}
                    {/* Desktop-only controls */}
                    <span className="hidden items-center gap-0.5 sm:flex">
                        {!standalone && <StorageBadge syncMode={note?.sync_mode} />}

                        {canSeeHistory && (
                            <button
                                onClick={() => setShowHistory((v) => !v)}
                                data-history-trigger
                                className="ui-icon-btn"
                                aria-expanded={showHistory}
                                data-tip={t("editor.history.title")}
                                aria-label={t("editor.history.title")}
                            >
                                <History size={15} strokeWidth={1.7} />
                            </button>
                        )}
                    </span>

                    {/* Favorite */}
                    {canManage && (
                        <button
                            onClick={() => setNoteFavorite(id, !(note as any)?.favorite)}
                            className="ui-icon-btn"
                            data-tip={note?.favorite ? t("sidebar.unfavorite") : t("sidebar.favorite")}
                            aria-label={note?.favorite ? t("sidebar.unfavorite") : t("sidebar.favorite")}
                            aria-pressed={!!note?.favorite}
                        >
                            <Star
                                size={15}
                                strokeWidth={1.7}
                                fill={note?.favorite ? "currentColor" : "none"}
                                className={note?.favorite ? "text-amber-500" : ""}
                            />
                        </button>
                    )}

                    <button
                        onClick={toggleComments}
                        aria-pressed={showComments}
                        data-active={showComments}
                        className={`ui-icon-btn ${openComments ? "w-auto! gap-1 px-1.5" : ""}`}
                        data-tip={t("editor.comments.title")}
                        aria-label={openComments ? t("collab.commentsCount", { count: openComments }) : t("editor.comments.title")}
                    >
                        <MessageSquare size={15} strokeWidth={1.7} />
                        {openComments > 0 && <span aria-hidden className="text-[11.5px] font-medium tabular-nums">{openComments > 99 ? "99+" : openComments}</span>}
                    </button>

                    {canManage && (
                        <div ref={menuRoot} className="relative">
                            <button
                                onClick={() => setShowMenu((v) => !v)}
                                className="ui-icon-btn"
                                aria-expanded={showMenu}
                                data-tip={t("settings.publicSection.pageStyle")}
                                aria-label={t("settings.publicSection.pageStyle")}
                            >
                                <Palette size={16} strokeWidth={1.7} />
                            </button>
                            {showMenu && (
                                <NoteMenu
                                    style={noteStyle}
                                    noteId={id}
                                    currentFolderId={effectiveFolderId}
                                    onFocusMode={() => { setShowComments(false); setOutlineOpen(false); setShowAssistant(false); setFocusId(id); }}
                                    artifact={noteMeta?.kind === "artifact"}
                                    showFind={noteMeta?.kind !== "artifact"}
                                    isOwner={canManage}
                                    onShowHistory={() => setShowHistory(true)}
                                    onClose={() => setShowMenu(false)}
                                />
                            )}
                        </div>
                    )}

                    {/* Share */}
                    {canManage && (
                        <button
                            onClick={() => setShowShare((v) => !v)}
                            aria-haspopup="dialog"
                            aria-expanded={showShare}
                            data-share-trigger
                            className="ui-btn ui-btn-sm ml-1.5 rounded-full bg-[var(--ui-hover)] text-[var(--color-ink)] shadow-none hover:bg-[var(--ui-pressed)] aria-expanded:bg-[var(--ui-pressed)]"
                            aria-label={t("share.title")}
                        >
                            <Share2 size={13} strokeWidth={1.8} />
                            <span className="max-sm:hidden">{t("share.title")}</span>
                        </button>
                    )}
                    {standalone && <WorkspaceLink />}
                </div>
            </div>}

                {changes && (
                    <div role="status" className="mx-auto mt-2 flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-line bg-[var(--color-paper)]/70 py-1 pl-2.5 pr-1 text-xs text-[var(--color-ink)]">
                        <span aria-hidden className="size-1.5 rounded-full bg-amber-500" />
                        <span className="font-medium">{t("collab.sinceLastVisit")}</span>
                        <span className="text-[var(--color-ink-muted)] tabular-nums">
                            {[changes.changed.length ? t("collab.changedBlocks", { count: changes.changed.length }) : "", changes.removed ? t("collab.removedBlocks", { count: changes.removed }) : ""].filter(Boolean).join(" · ")}
                        </span>
                        {changes.changed.length > 0 && (
                            <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost" aria-pressed={showChanges} onClick={() => setShowChanges((v) => !v)}>
                                {t(showChanges ? "collab.hideChanges" : "collab.showChanges")}
                            </button>
                        )}
                        <button type="button" className="ui-icon-btn size-6" aria-label={t("collab.dismissChanges")} data-tip={t("collab.dismissChanges")}
                            onClick={() => { setShowChanges(false); setVisit({ ...changes, changed: [], removed: 0 }); }}>
                            <X size={13} />
                        </button>
                    </div>
                )}

                <div className="flex flex-1 items-start">
                {!focused && showIndex && <aside aria-label={t("sidebar.outline")} className="sticky top-16 z-20 w-0 shrink-0 lg:w-10">
                    <NoteIndex key={id} id={id} title={liveTitle ?? storedTitle ?? ""} article={articleRef} pinned={outlineOpen} setPinned={setOutlineOpen} />
                </aside>}
                {/* Document */}
                <div ref={articleRef} className="min-w-0 flex-1 flex flex-col self-stretch">
                    {(checking || editorLoading) && <NoteLoading title={hideHeader ? undefined : noteTitle} font={noteStyle.font} label={t("editor.note.loadingEditor")} />}
                    <Suspense fallback={null}>
                        {!checking && <Editor
                            onLoadingChange={setEditorLoading}
                            key={`${id}-${editorKey}`}
                            noteId={id}
                            shareToken={shareToken}
                            readOnly={isViewOnly}
                            canComment={canComment}
                            isOwner={permission === "owner"}
                            onCommentCountChange={setOpenComments}
                            focusThread={threadParam}
                            changedBlocks={showChanges ? changes?.changed : undefined}
                            folderId={folderId}
                            saveGuardRef={saveGuardRef}
                            initialMeta={noteMeta}
                            titleSlot={titleSlot}
                            onContentReset={handleContentReset}
                            onCollaboratorsChange={setCollaborators}
                            onAccessRevoked={handleAccessRevoked}
                            commentsOpen={showComments}
                            assistantOpen={showAssistant && canUseAssistant}
                            noteTitle={noteTitle}
                            onTitleChange={setLiveTitle}
                            onCloseAssistant={() => setShowAssistant(false)}
                            aiContextRef={AI_ENABLED ? aiContextRef : undefined}
                        />}
                    </Suspense>
                </div>
                </div>
            </div>

            {canUseAssistant && !showAssistant && (
                <button
                    type="button"
                    onClick={toggleAssistant}
                    aria-pressed={showAssistant}
                    aria-label={t("ai.title")}
                    data-ai-assistant-trigger
                    className="kern-ai-floating-trigger"
                >
                    <span className="kern-ai-floating-label">{t("ai.title")}</span>
                    <Otter />
                </button>
            )}

            <AnimatePresence>{showShare && <ShareDialog key={id} documentTitle={noteTitle} noteId={id} onClose={() => setShowShare(false)} collaborators={collaborators} />}</AnimatePresence>
            {showHistory && canSeeHistory && (
                <NoteHistory
                    noteId={id}
                    shareToken={shareToken}
                    canRestore={canManage}
                    since={visit?.since ?? null}
                    onShowChanges={changes?.changed.length ? () => { setShowChanges(true); setShowHistory(false); } : undefined}
                    saveGuardRef={saveGuardRef}
                    onContentReset={handleContentReset}
                    onClose={() => setShowHistory(false)}
                />
            )}
            <OfflineBanner />
        </div>
    );
}
