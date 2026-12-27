import { documentCacheName } from "@/lib/account-cache";
import { lazy, Suspense, useState, useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate, useSearchParams, Link } from "react-router";
import { ArrowLeft, LayoutGrid, Share2, History, MoreVertical, Trash2, FolderInput, ChevronLeft, Menu, AlignJustify, Star, MessageSquare } from "lucide-react";
import { Otter } from "@/components/otter";
import { ShareDialog } from "@/components/share-dialog";
import { CollaboratorAvatar, type Collaborator } from "@/components/collaborator-avatar";
import { NoteHistory } from "@/components/note-history";
import { useNotes } from "@/context/notes-context";
import { useFolders } from "@/context/folders-context";
import { useAdapter } from "@/context/adapter-context";
import type { Note } from "@/lib/adapter";
import { useAuth } from "@/context/auth-context";
import { useHotkeys } from "@/lib/hotkeys";
import { StorageBadge, OfflineBanner } from "@/components/sync-status";
import { useT } from "@/i18n";
import { isDefaultNoteTitle } from "@/lib/note-preview";
import { useLayoutControls } from "@/context/layout-context";
import { AnimatePresence, motion } from "motion/react";
import { popover } from "@/lib/motion";
import { useTouchDevice } from "@/lib/touch-device";
import type { EditorAiContext } from "@/lib/ai-context";
import { AI_ENABLED } from "@/lib/ai-enabled";

const Editor = lazy(() => import("@/components/editor").then((m) => ({ default: m.Editor })));

function NoteMenu({
    noteId,
    currentFolderId,
    isOwner,
    onShowHistory,
    onClose,
}: {
    noteId: string;
    currentFolderId?: string | null;
    isOwner: boolean;
    onShowHistory: () => void;
    onClose: () => void;
}) {
    const t = useT();
    const navigate = useNavigate();
    const { folders } = useFolders();
    const { deleteNote, moveNoteToFolder } = useNotes();
    const [showFolders, setShowFolders] = useState(false);
    const [ruled, setRuled] = useState<boolean>(() => {
        try { return localStorage.getItem("kern-show-lines") === "true"; } catch { return false; }
    });

    const handleDelete = () => {
        deleteNote(noteId);
        navigate("/", { viewTransition: true });
    };

    const handleMove = (folderId: string | null) => {
        moveNoteToFolder(noteId, folderId);
        onClose();
    };

    return (
        <>
            <div className="fixed inset-0 z-50" onClick={onClose} />
            <motion.div
                variants={popover}
                initial="hidden"
                animate="show"
                className="absolute right-0 top-full mt-1 w-52 rounded-xl bg-[var(--color-card)] border border-[var(--color-border-warm)] shadow-[var(--shadow-floating)] z-50 overflow-hidden py-1 origin-top-right"
            >
                {showFolders ? (
                    <>
                        <button
                            onClick={() => setShowFolders(false)}
                            className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-[var(--color-ink-muted)] hover:bg-[var(--color-sidebar-active)] transition-colors"
                        >
                            <ChevronLeft size={14} /> {t("common.back")}
                        </button>
                        <div className="h-px bg-[var(--color-border-warm)] mx-2 my-1" />
                        <button
                            onClick={() => handleMove(null)}
                            disabled={!currentFolderId}
                            className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)] transition-colors disabled:opacity-30"
                        >
                            {t("editor.note.noFolder")}
                        </button>
                        {folders.map((f) => (
                            <button
                                key={f.id}
                                onClick={() => handleMove(f.id)}
                                disabled={f.id === currentFolderId}
                                className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)] transition-colors disabled:opacity-30"
                            >
                                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: f.color }} />
                                <span className="truncate">{f.name}</span>
                            </button>
                        ))}
                    </>
                ) : (
                    <>
                        <button
                            onClick={() => setShowFolders(true)}
                            className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)] transition-colors"
                        >
                            <FolderInput size={14} /> {t("editor.note.moveToFolder")}
                        </button>
                        <button
                            onClick={() => { window.dispatchEvent(new CustomEvent("kern:toggle-ruled-lines")); setRuled((v) => !v); onClose(); }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)] transition-colors"
                        >
                            <AlignJustify size={14} /> {ruled ? t("editor.hideLines") : t("editor.showLines")}
                        </button>
                        {/* Mobile-only: show controls that are hidden from the top bar */}
                        {isOwner && (
                            <button
                                onClick={() => { onShowHistory(); onClose(); }}
                                className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)] transition-colors sm:hidden"
                            >
                                <History size={14} /> {t("editor.history.title")}
                            </button>
                        )}
                        <div className="h-px bg-[var(--color-border-warm)] mx-2 my-1" />
                        <button
                            onClick={handleDelete}
                            className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-red-500 hover:bg-red-500/10 transition-colors"
                        >
                            <Trash2 size={14} /> {t("editor.note.delete")}
                        </button>
                    </>
                )}
            </motion.div>
        </>
    );
}

export function NotePage() {
    const { id } = useParams<{ id: string }>();
    const [searchParams] = useSearchParams();
    const shareToken = searchParams.get("share") || undefined;
    const shared = !!shareToken || searchParams.get("shared") === "1";
    return <NoteWorkspace key={`${id}:${shared}:${shareToken ?? ""}`} id={id} shared={shared} shareToken={shareToken} folderId={searchParams.get("folder") ?? undefined} />;
}

export function NoteWorkspace({ id, shared, shareToken, folderId }: { id?: string; shared: boolean; shareToken?: string; folderId?: string }) {
    const t = useT();
    const navigate = useNavigate();
    const { notes, setNoteFavorite } = useNotes();
    const [params] = useSearchParams();
    const from = params.get("from");
    const { folders, selectFolder } = useFolders();
    const adapter = useAdapter();
    const { user, loading: authLoading, failed: authFailed, retry: retryAuth } = useAuth();

    const [showShare, setShowShare] = useState(false);
    const [showComments, setShowComments] = useState(false);
    const [showAssistant, setShowAssistant] = useState(false);
    const touchDevice = useTouchDevice();
    const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
    const [showHistory, setShowHistory] = useState(false);
    const [showMenu, setShowMenu] = useState(false);
    const [editorKey, setEditorKey] = useState(0);
    const [noteState, setNoteState] = useState<"checking" | "ready" | "not-found" | "failed">("checking");
    const [noteMeta, setNoteMeta] = useState<Partial<Note> | null>(null);
    const [liveTitle, setLiveTitle] = useState<string | undefined>(undefined);
    const [accessRevoked, setAccessRevoked] = useState(false);

    // Save guard: blocks editor saves during restore
    // so the old editor's unmount flush can't overwrite restored content
    const saveGuardRef = useRef(false);
    const aiContextRef = useRef<EditorAiContext | null>(null);

    const standalone = !!shareToken;
    const note = standalone ? undefined : notes.find((n) => n.id === id);
    const effectiveFolderId = folderId || note?.folder_id || null;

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
    }, [id, adapter, shared, shareToken, authLoading, user]);

    const handleBack = useCallback(() => {
        if (from === "recent" || from === "shared-by-me" || from === "published") {
            navigate(`/${from}`, { replace: true });
            return;
        }
        if (effectiveFolderId) selectFolder(effectiveFolderId);
        navigate("/", { viewTransition: true });
    }, [effectiveFolderId, selectFolder, navigate, from]);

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
            handler: () => {
                if (showAssistant && !touchDevice) setShowAssistant(false);
                else handleBack();
            },
            allowInInput: true,
        },
    ]);

    const layout = useLayoutControls();

    if (!id) return <div className="p-8 text-sm text-[var(--color-ink-muted)]">{t("editor.note.notFound")}</div>;

    const folderName = standalone ? undefined : folders.find((f) => f.id === effectiveFolderId)?.name;
    const storedTitle = note?.title || noteMeta?.title;
    const noteTitle = liveTitle !== undefined ? liveTitle : storedTitle;
    const permission = noteMeta?.permission ?? (shared ? "view" : "owner");
    const canManage = !standalone && permission === "owner";
    const canUseAssistant = AI_ENABLED && canManage && !touchDevice;
    const canEdit = permission === "edit" || permission === "owner";
    const isViewOnly = !canEdit || accessRevoked;

    // Not found / no access
    if (noteState === "not-found" || accessRevoked) {
        return (
            <div className="min-h-full flex flex-col items-center justify-center p-8">
                <div className="text-center space-y-4">
                    <h2 className="font-serif text-2xl text-[var(--color-ink)]">
                        {accessRevoked ? t("editor.note.accessRevoked") : t("editor.note.notFound")}
                    </h2>
                    <p className="text-sm text-[var(--color-ink-muted)]">
                        {accessRevoked ? t("editor.note.accessRevokedDescription") : t("editor.note.notFoundDescription")}
                    </p>
                    <button
                        onClick={() => navigate("/")}
                        className="px-4 py-2 rounded-lg bg-[var(--color-ink)] text-[var(--color-paper)] text-sm font-medium"
                    >
                        {t("editor.note.goHome")}
                    </button>
                </div>
            </div>
        );
    }

    if (noteState === "checking" || noteState === "failed") {
        if (authFailed || noteState === "failed") {
            return (
                <div className="min-h-full flex flex-col items-center justify-center gap-4 p-8 text-center">
                    <p role="alert" className="font-serif text-xl text-[var(--color-ink)]">{t("editor.note.loadFailed")}</p>
                    {authFailed && <p className="text-sm text-[var(--color-ink-muted)] max-w-sm">
                        {t("editor.note.loadFailedDescription")}
                    </p>}
                    <button
                        onClick={authFailed ? retryAuth : () => navigate(0)}
                        className="px-4 py-2 rounded-lg bg-[var(--color-ink)] text-[var(--color-paper)] text-sm font-medium"
                    >
                        {t("common.retry")}
                    </button>
                </div>
            );
        }
        return (
            <div className="min-h-full flex items-center justify-center">
                <div className="text-sm text-[var(--color-ink-muted)]">{t("common.loading")}</div>
            </div>
        );
    }

    return (
        <div className={standalone ? "min-h-full flex flex-col" : "min-h-full flex flex-col bg-[var(--color-paper)] p-3"} style={{ viewTransitionName: `note-${id}` }}>
            <div className={standalone ? "flex-1 flex flex-col" : "flex-1 flex flex-col bg-[var(--color-card)] rounded-[14px] overflow-clip border border-[var(--color-border-warm)] shadow-[var(--shadow-card)]"}>
            {/* Workspace header — breadcrumb + actions */}
            <div
                className="sticky top-0 z-30 flex h-12 items-center justify-between gap-3 px-3 sm:px-4 rounded-t-[13px] bg-[var(--color-card)]"
            >
                {!standalone && (
                    <div className="flex items-center gap-1.5 min-w-0">
                        {layout && !layout.sidebarVisible && (
                            <button
                                onClick={layout.openSidebar}
                                aria-label={t("sidebar.expand")}
                                className="sm:hidden p-1.5 -ml-1 rounded-md text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)] transition-colors shrink-0"
                            >
                                <Menu size={18} strokeWidth={1.7} />
                            </button>
                        )}
                        <button
                            onClick={handleBack}
                            aria-label={t("common.back")}
                            className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)]/70 transition-colors shrink-0"
                        >
                            <ArrowLeft size={16} strokeWidth={1.7} />
                        </button>
                        <div className="hidden sm:flex items-center gap-1.5 text-sidebar-row min-w-0">
                            {folderName && (
                                <>
                                    <span className="text-[var(--color-ink-muted)] truncate max-w-[160px]">{folderName}</span>
                                    <span className="text-[var(--color-ink-muted)]/45">/</span>
                                </>
                            )}
                            <span className={`truncate max-w-[320px] ${!isDefaultNoteTitle(noteTitle) ? "text-[var(--color-ink)]" : "text-[var(--color-ink-muted)]"}`}>
                                {isDefaultNoteTitle(noteTitle) ? t("common.untitled") : noteTitle!.trim()}
                            </span>
                        </div>
                    </div>
                )}
                <div className="ml-auto flex items-center gap-0.5 sm:gap-1 text-[var(--color-ink-muted)] shrink-0">
                    {/* Permission badges */}
                    {isViewOnly && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 font-medium">
                            {t("editor.note.viewOnly")}
                        </span>
                    )}
                    {!canManage && canEdit && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 font-medium">
                            {t("editor.note.canEdit")}
                        </span>
                    )}

                    {/* Desktop-only controls */}
                    <span className="hidden sm:flex items-center gap-0.5">
                        {!standalone && <StorageBadge syncMode={note?.sync_mode} />}

                        {canManage && (
                            <button
                                onClick={() => setShowHistory((v) => !v)}
                                data-history-trigger
                                className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)]/70 transition-colors"
                                title={t("editor.history.title")}
                                aria-label={t("editor.history.title")}
                            >
                                <History size={16} strokeWidth={1.7} />
                            </button>
                        )}
                    </span>

                    {/* Active collaborators */}
                    {collaborators.length > 0 && (() => {
                        const typingNames = collaborators.filter((c) => c.editing).map((c) => c.name);
                        const label = typingNames.length > 0
                            ? t("share.collab.typing", { name: typingNames.join("、") })
                            : t("share.collab.online", { count: collaborators.length });
                        return (
                            <div
                                className={`${standalone ? "flex" : "hidden sm:flex"} items-center gap-1.5 h-8 px-1.5 rounded-lg ${canManage ? "cursor-pointer hover:bg-[var(--color-sidebar-active)]/70 transition-colors" : ""}`}
                                title={collaborators.map((c) => c.name).join(", ")}
                                aria-label={label}
                                {...(canManage ? { onClick: () => setShowShare(true), "data-share-trigger": true } : {})}
                            >
                                <span className="flex -space-x-1.5 items-center">
                                    {collaborators.slice(0, 3).map((c) => (
                                        <CollaboratorAvatar key={c.id} collaborator={c} />
                                    ))}
                                </span>
                                <span className="hidden sm:inline max-w-40 truncate text-xs text-[var(--color-ink-muted)]">
                                    {label}
                                </span>
                            </div>
                        );
                    })()}

                    {/* Favorite */}
                    {canManage && (
                        <button
                            onClick={() => setNoteFavorite(id, !(note as any)?.favorite)}
                            className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)]/70 transition-colors"
                            title={note?.favorite ? t("sidebar.unfavorite") : t("sidebar.favorite")}
                            aria-label={note?.favorite ? t("sidebar.unfavorite") : t("sidebar.favorite")}
                            aria-pressed={!!note?.favorite}
                        >
                            <Star
                                size={16}
                                strokeWidth={1.7}
                                fill={note?.favorite ? "currentColor" : "none"}
                                className={note?.favorite ? "text-amber-500" : ""}
                            />
                        </button>
                    )}

                    <button
                        onClick={toggleComments}
                        aria-pressed={showComments}
                        className={`h-8 w-8 inline-flex items-center justify-center rounded-lg hover:text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)]/70 transition-colors ${showComments ? "text-[var(--color-ink)] bg-[var(--color-sidebar-active)]/70" : ""}`}
                        title={t("editor.comments.title")}
                        aria-label={t("editor.comments.title")}
                    >
                        <MessageSquare size={16} strokeWidth={1.7} />
                    </button>

                    {/* Share */}
                    {canManage && (
                        <button
                            onClick={() => setShowShare((v) => !v)}
                            aria-haspopup="dialog"
                            aria-expanded={showShare}
                            data-share-trigger
                            className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)]/70 transition-colors"
                            title={t("share.title")}
                            aria-label={t("share.title")}
                        >
                            <Share2 size={16} strokeWidth={1.7} />
                        </button>
                    )}

                    {/* Grid link — desktop only */}
                    {!standalone && (
                        <Link
                            to="/"
                            viewTransition
                            className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)]/70 transition-colors"
                            title={t("editor.note.backToNotes")}
                            aria-label={t("editor.note.backToNotes")}
                        >
                            <LayoutGrid size={16} strokeWidth={1.7} />
                        </Link>
                    )}

                    {/* More actions */}
                    {canManage && (
                        <div className="relative">
                            <button
                                onClick={() => setShowMenu((v) => !v)}
                                className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)]/70 transition-colors"
                                title={t("editor.note.moreActions")}
                                aria-label={t("editor.note.moreActions")}
                            >
                                <MoreVertical size={16} strokeWidth={1.7} />
                            </button>
                            {showMenu && (
                                <NoteMenu
                                    noteId={id}
                                    currentFolderId={effectiveFolderId}
                                    isOwner={canManage}
                                    onShowHistory={() => setShowHistory(true)}
                                    onClose={() => setShowMenu(false)}
                                />
                            )}
                        </div>
                    )}
                </div>
            </div>

                {/* Document */}
                <div className="flex-1 flex flex-col">
                    <Suspense fallback={<div className="flex items-center justify-center min-h-[60vh] text-sm text-[var(--color-ink-muted)]">{t("editor.note.loadingEditor")}</div>}>
                        <Editor
                            key={`${id}-${editorKey}`}
                            noteId={id}
                            shareToken={shareToken}
                            readOnly={isViewOnly}
                            folderId={folderId}
                            saveGuardRef={saveGuardRef}
                            initialMeta={noteMeta}
                            onContentReset={handleContentReset}
                            onCollaboratorsChange={setCollaborators}
                            onAccessRevoked={handleAccessRevoked}
                            commentsOpen={showComments}
                            assistantOpen={showAssistant && canUseAssistant}
                            noteTitle={noteTitle}
                            onTitleChange={setLiveTitle}
                            onCloseAssistant={() => setShowAssistant(false)}
                            aiContextRef={AI_ENABLED ? aiContextRef : undefined}
                        />
                    </Suspense>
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
            {showHistory && (
                <NoteHistory
                    noteId={id}
                    saveGuardRef={saveGuardRef}
                    onContentReset={handleContentReset}
                    onClose={() => setShowHistory(false)}
                />
            )}
            <OfflineBanner />
        </div>
    );
}
