import { collaboratorImage } from "@/lib/lutra-account";
import { lazy, memo, Suspense, useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useCreateBlockNote, RenderInPortalElement } from "@blocknote/react";
import { CommentMarkers } from "./comment-markers";
import { NoteReview } from "./note-review";
import { CommentsSidebarPanel } from "./comments-sidebar";
import { BlockNoteView } from "@blocknote/mantine";
import { createUserStore, type BlockNoteEditor } from "@blocknote/core";
import { CommentsExtension, ThreadStoreAuth, type CommentData, type ThreadData } from "@blocknote/core/comments";
import "@blocknote/mantine/style.css";
import "@/styles/blocknote-overrides.css";
import { withCollaboration, YjsThreadStore } from "@blocknote/core/yjs";
import { zh as zhDictionary, en as enDictionary } from "@blocknote/core/locales";
import { useDebouncedCallback } from "use-debounce";
import { normalizeNoteTitle } from "@/lib/note-preview";
import { columnTitleToText, isDocTitleMigrated, markDocTitleMigrated, readDocTitle, textToColumnTitle, writeDocTitle } from "@/lib/note-title-doc";
import { uploadImageFile } from "@/lib/upload-media";
import { SaveIndicator } from "./sync-status";
import { CollaboratorAvatar, type Collaborator } from "./collaborator-avatar";
import { CommentPopovers } from "./comment-popovers";
import { registerNoteFlusher } from "@/lib/note-flush";
import * as Y from "yjs";
import { ySyncPluginKey } from "y-prosemirror";
import type { Awareness } from "y-protocols/awareness";
import { KernProvider } from "@/lib/yjs-provider";
import { apiUrl } from "@/lib/cloud-config";
import { useNotesActions } from "@/context/notes-context";
import { useAdapter } from "@/context/adapter-context";
import { useAuth } from "@/context/auth-context";
import { recordVisit } from "@/lib/recent-notes";
import type { Note } from "@/lib/adapter";
import { hashStr } from "@/lib/note-style";
import { useLanguage, useT } from "@/i18n";
import { useIsDark } from "@/lib/dark-mode";
import type { EditorAiContext } from "@/lib/ai-context";
import { AI_ENABLED } from "@/lib/ai-enabled";

type EditorInstance = BlockNoteEditor;
const AiAssistant = lazy(() => import("@/components/ai-assistant").then((module) => ({ default: module.AiAssistant })));

function useCollaborators(awareness: Awareness, localClientId: number, users: ReturnType<typeof createUserStore>) {
    const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
    useEffect(() => {
        const update = () => {
            // Dedupe by user id so the same account in multiple tabs only shows once.
            const others = new Map<string, Collaborator>();
            awareness.getStates().forEach((state, clientId) => {
                const user = state.user;
                if (clientId !== localClientId && typeof user?.name === "string") {
                    const id = typeof user.id === "string" && user.id ? user.id : `client:${clientId}`;
                    const editing = Boolean((state as { editing?: unknown }).editing);
                    const existing = others.get(id);
                    if (!existing) others.set(id, {
                        id, name: user.name, color: user.color, editing,
                        avatarUrl: users.getUser(id)?.avatarUrl,
                    });
                    else if (editing) existing.editing = true;
                }
            });
            setCollaborators([...others.values()]);
        };
        const unsubscribe = users.store.subscribe(update);
        awareness.on("change", update);
        update();
        return () => {
            unsubscribe();
            awareness.off("change", update);
        };
    }, [awareness, localClientId, users]);

    const visibleIds = collaborators.slice(0, 4).map(({ id }) => id).filter(id => /^[a-zA-Z0-9_-]+$/.test(id)).join(",");
    useEffect(() => {
        if (visibleIds) void users.loadUsers(visibleIds.split(","));
    }, [visibleIds, users]);
    return collaborators;
}

// Older anonymous accounts share the name "Anonymous" — add a short suffix so
// collaborators can tell each other apart in the presence bar and cursor labels.
function collabDisplayName(user: { id?: string; name?: string } | null | undefined, anonymousLabel: string): string {
    const raw = user?.name?.trim();
    if (raw && raw !== "Anonymous") return raw;
    const suffix = (user?.id || "anon").slice(-4).toUpperCase();
    return `${anonymousLabel} ${suffix}`;
}

function isLightColor(hex: string): boolean {
    const h = hex.charAt(0) === "#" ? hex.substring(1, 7) : hex;
    const r = parseInt(h.substring(0, 2), 16) / 255;
    const g = parseInt(h.substring(2, 4), 16) / 255;
    const b = parseInt(h.substring(4, 6), 16) / 255;
    const lin = [r, g, b].map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2] > 0.179;
}

class EditorThreadStoreAuth extends ThreadStoreAuth {
    constructor(private readonly userId: () => string, private readonly canEdit: () => boolean) {
        super();
    }
    canCreateThread() { return this.canEdit(); }
    canAddComment(_thread: ThreadData) { return this.canEdit(); }
    canUpdateComment(comment: CommentData) { return this.canEdit() && comment.userId === this.userId(); }
    canDeleteComment(_comment: CommentData) { return this.canEdit(); }
    canDeleteThread(_thread: ThreadData) { return this.canEdit(); }
    canResolveThread(_thread: ThreadData) { return this.canEdit(); }
    canUnresolveThread(_thread: ThreadData) { return this.canEdit(); }
    canAddReaction(comment: CommentData, emoji?: string) {
        return this.canEdit() && (!emoji || !comment.reactions.some((r) => r.emoji === emoji && r.userIds.includes(this.userId())));
    }
    canDeleteReaction(comment: CommentData, emoji?: string) {
        return this.canEdit() && (!emoji || comment.reactions.some((r) => r.emoji === emoji && r.userIds.includes(this.userId())));
    }
}

// Custom remote cursor with an always-visible name tag (BlockNote's default
// only fades the label in briefly on activity).
function renderCollabCursor(user: { name?: string; color?: string }): HTMLElement {
    const color = typeof user?.color === "string" && /^#[0-9a-fA-F]{6}$/.test(user.color) ? user.color : "#F59E0B";
    const wrap = document.createElement("span");
    wrap.className = "kern-collab-cursor";
    wrap.setAttribute("aria-hidden", "true");
    const bar = document.createElement("span");
    bar.className = "kern-collab-cursor__bar";
    bar.style.backgroundColor = color;
    const label = document.createElement("span");
    label.className = "kern-collab-cursor__label";
    label.style.backgroundColor = color;
    label.style.color = isLightColor(color) ? "#111827" : "#ffffff";
    label.textContent = user?.name || "Collaborator";
    wrap.appendChild(document.createTextNode("\u2060"));
    wrap.appendChild(bar);
    wrap.appendChild(label);
    wrap.appendChild(document.createTextNode("\u2060"));
    return wrap;
}

const CURSOR_COLORS = [
    "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899",
    "#06B6D4", "#10B981", "#F97316", "#6366F1",
    "#14B8A6", "#E11D48", "#7C3AED", "#0EA5E9",
];

const SESSION_IDLE_MS = 2 * 60 * 1000;
const TYPING_IDLE_MS = 1500;
const MAX_NOTE_TITLE = 500;

function wait(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeDocString(editor: EditorInstance): string {
    try { return JSON.stringify(editor.prosemirrorState.doc.toJSON()); } catch { return ""; }
}

// True when the document holds real content (text or non-paragraph blocks like
// images, tables, code blocks) rather than just an initial blank paragraph.
function hasMeaningfulContent(json: any): boolean {
    let found = false;
    const walk = (n: any) => {
        if (found || !n) return;
        if (typeof n.text === "string" && n.text.trim()) { found = true; return; }
        if (n.type && !["doc", "blockGroup", "blockContainer", "paragraph", "text"].includes(n.type)) {
            found = true;
            return;
        }
        for (const c of n.content || []) walk(c);
    };
    walk(json);
    return found;
}

function EditorComponent({ noteId, shareToken, readOnly = false, folderId, saveGuardRef, initialMeta, onContentReset, onCollaboratorsChange, onAccessRevoked, commentsOpen = false, assistantOpen = false, noteTitle, onTitleChange, onCloseAssistant, aiContextRef }: { noteId: string; shareToken?: string; readOnly?: boolean; folderId?: string | null; saveGuardRef?: React.MutableRefObject<boolean>; initialMeta?: Partial<Note> | null; onContentReset?: () => void; onCollaboratorsChange?: (collaborators: Collaborator[]) => void; onAccessRevoked?: () => void; commentsOpen?: boolean; assistantOpen?: boolean; noteTitle?: string; onTitleChange?: (title: string) => void; onCloseAssistant?: () => void; aiContextRef?: React.MutableRefObject<EditorAiContext | null> }) {
    const t = useT();
    const language = useLanguage();
    const dark = useIsDark();
    const { saveNote } = useNotesActions();    const adapter = useAdapter();
    const { user } = useAuth();
    const shared = !!shareToken || initialMeta?.permission === "view" || initialMeta?.permission === "edit";
    const [ready, setReady] = useState(false);
    useEffect(() => {
        if (ready && user?.id) recordVisit(user.id, noteId, shared);
    }, [ready, noteId, user?.id, shared]);
    const [syncDelayed, setSyncDelayed] = useState(false);
    const [commentsSidebarEl, setCommentsSidebarEl] = useState<HTMLElement | null>(null);
    const editorRef = useRef<EditorInstance | null>(null);
    const latestContentRef = useRef<string>("");
    const lastSavedRef = useRef<string>("");
    // True once we've finished loading the note's content (IndexedDB + server).
    const contentLoadedRef = useRef(false);
    const folderIdRef = useRef(folderId);
    folderIdRef.current = folderId;
    const readOnlyRef = useRef(readOnly);
    readOnlyRef.current = readOnly;
    const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
    const [titleText, setTitleText] = useState(() => columnTitleToText(noteTitle ?? initialMeta?.title));
    const initialTitlePropRef = useRef(noteTitle ?? initialMeta?.title);
    const titleTextRef = useRef(titleText);
    const titleInputRef = useRef<HTMLTextAreaElement>(null);
    const lastSavedTitleRef = useRef(titleText);
    const [focusTick, setFocusTick] = useState(0);
    const autoFocusRef = useRef(false);
    const canvasRef = useRef<HTMLDivElement>(null);
    const savedTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
    const sessionRef = useRef<string | null>(null);
    const sessionStartingRef = useRef<Promise<string | null> | null>(null);
    const savePromiseRef = useRef<Promise<void> | null>(null);
    const sessionIdleTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

    const [showLines, setShowLines] = useState<boolean>(() => {
        try { return localStorage.getItem("kern-show-lines") === "true"; } catch { return false; }
    });

    // Toggled from the note's top-right "..." menu via a custom event.
    useEffect(() => {
        const handler = () => {
            setShowLines((prev) => {
                const next = !prev;
                try { localStorage.setItem("kern-show-lines", String(next)); } catch {}
                return next;
            });
        };
        window.addEventListener("kern:toggle-ruled-lines", handler);
        return () => window.removeEventListener("kern:toggle-ruled-lines", handler);
    }, []);

    const debouncedSyncBaseline = useDebouncedCallback(() => {
        lastSavedRef.current = latestContentRef.current;
    }, 300);

    const ydoc = useMemo(() => new Y.Doc(), [noteId]);
    const contentResetRef = useRef(onContentReset);
    contentResetRef.current = onContentReset;
    const accessRevokedRef = useRef(onAccessRevoked);
    accessRevokedRef.current = onAccessRevoked;
    const userName = collabDisplayName(user, t("editor.anonymous"));
    const userColor = CURSOR_COLORS[hashStr(user?.id || "anon") % CURSOR_COLORS.length];

    const provider = useMemo(
        () => new KernProvider(noteId, ydoc, {
            connect: false,
            cacheOwner: user?.id,
            shared,
            shareToken,
            onContentReset: () => {
                if (saveGuardRef) saveGuardRef.current = true;
                contentResetRef.current?.();
            },
            onAccessRevoked: () => {
                if (saveGuardRef) saveGuardRef.current = true;
                accessRevokedRef.current?.();
            },
        }),
        [noteId, ydoc, shareToken, shared, saveGuardRef, user?.id]
    );

    const userIdRef = useRef(user?.id || "anon");
    userIdRef.current = user?.id || "anon";
    const commentThreadStore = useMemo(() => {
        const auth = new EditorThreadStoreAuth(() => userIdRef.current, () => !readOnlyRef.current);
        return new YjsThreadStore(userIdRef.current, ydoc.getMap("threads"), auth);
    }, [ydoc]);
    const userStore = useMemo(() => createUserStore(async (ids) => {
        const users = await adapter.resolveUsers(ids);
        return users.map((u) => ({
            id: u.id,
            username: collabDisplayName({ id: u.id, name: u.name ?? undefined }, t("editor.anonymous")),
            avatarUrl: collaboratorImage(u.image),
        }));
    }), [adapter, t]);

    const dictionary = useMemo(() => {
        const base = language === "zh" ? zhDictionary : enDictionary;
        return {
            ...base,
            placeholders: {
                ...base.placeholders,
                default: t("editor.startWriting"),
            },
        };
    }, [language, t]);
    // Use the classic `yjs` + `y-prosemirror` collaboration extension from
    // `@blocknote/core/yjs` (NOT the default `collaboration` option, which targets
    // the optional `@y/*` peer packages we do not install).
    const editor = useCreateBlockNote(withCollaboration({
        dictionary,
        isEditable: !readOnlyRef.current,
        uploadFile: (file: File) => uploadImageFile(file, noteId, shareToken),
        extensions: [CommentsExtension({ threadStore: commentThreadStore, resolveUsers: userStore }), CommentMarkers(), ...(AI_ENABLED ? [NoteReview()] : [])],
        collaboration: {
            fragment: ydoc.getXmlFragment("default"),
            provider: { awareness: provider.awareness },
            user: { name: userName, color: userColor, id: user?.id || "anon" },
            showCursorLabels: "always",
            renderCursor: renderCollabCursor,
        } as any,
    }) as any, [noteId, ydoc, language]) as EditorInstance;

    useEffect(() => {
        const el = titleInputRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${el.scrollHeight}px`;
    }, [titleText, ready]);

    useEffect(() => {
        editor.isEditable = !readOnly;
    }, [editor, readOnly]);

    const assistantAvailable = Boolean(user?.id && aiContextRef && onCloseAssistant);
    const assistantMountedRef = useRef(false);
    if (assistantOpen && assistantAvailable) assistantMountedRef.current = true;

    useEffect(() => {
        if (!aiContextRef) return;
        const context: EditorAiContext = {
            noteId,
            readBlocks: () => {
                const blocks = editor.document.map((block) => ({
                    id: block.id,
                    markdown: editor.blocksToMarkdownLossy([block]).trim(),
                }));
                // The blank line kept at the end of a note isn't a place to add after.
                let end = blocks.length;
                while (end > 0 && !blocks[end - 1]!.markdown) end -= 1;
                return end > 0 ? blocks.slice(0, end) : blocks;
            },
            readSelectionText: () => {
                const { doc, selection } = editor.prosemirrorState;
                if (selection.empty) return "";
                return doc.textBetween(selection.from, selection.to, "\n\n", "\n").trim();
            },
            review: editor.getExtension(NoteReview)!.handle,
        };
        aiContextRef.current = context;
        return () => {
            if (aiContextRef.current === context) aiContextRef.current = null;
        };
    }, [editor, aiContextRef]);

    const ensureSession = useCallback(async () => {
        if (shared || readOnlyRef.current) return null;
        if (sessionRef.current) return sessionRef.current;
        if (!sessionStartingRef.current) {
            sessionStartingRef.current = adapter.beginEditSession(noteId)
                .then((session) => {
                    sessionRef.current = session.sessionId;
                    return session.sessionId;
                })
                .catch((e) => {
                    console.warn("[kern] Failed to begin edit session:", e);
                    return null;
                })
                .finally(() => {
                    sessionStartingRef.current = null;
                });
        }
        return sessionStartingRef.current;
    }, [adapter, noteId, shared]);

    const finalizeSession = useCallback(async (reason: string) => {
        clearTimeout(sessionIdleTimerRef.current);
        if (savePromiseRef.current) {
            try { await savePromiseRef.current; } catch {}
        }
        const sessionId = sessionRef.current;
        sessionRef.current = null;
        if (!sessionId || shared || readOnlyRef.current) return;
        try {
            await adapter.finalizeEditSession(noteId, sessionId, reason);
        } catch (e) {
            console.warn("[kern] Failed to finalize edit session:", e);
        }
    }, [adapter, noteId, shared]);

    const scheduleSessionIdle = useCallback(() => {
        clearTimeout(sessionIdleTimerRef.current);
        sessionIdleTimerRef.current = setTimeout(() => {
            finalizeSession("idle");
        }, SESSION_IDLE_MS);
    }, [finalizeSession]);

    const applyLocalTitle = useCallback((next: string, scheduleSave = true) => {
        const clean = next.replace(/\r?\n/g, " ").slice(0, MAX_NOTE_TITLE);
        titleTextRef.current = clean;
        setTitleText(clean);
        onTitleChange?.(textToColumnTitle(clean));
        if (readOnlyRef.current || saveGuardRef?.current) return;
        writeDocTitle(ydoc, clean);
        if (scheduleSave) debouncedSave();
    }, [onTitleChange, saveGuardRef, ydoc]);

    useEffect(() => {
        const titleType = ydoc.getText("title");
        const onRemoteTitle = () => {
            if (!contentLoadedRef.current) return;
            const next = titleType.toString();
            if (next === titleTextRef.current) return;
            titleTextRef.current = next;
            setTitleText(next);
            lastSavedTitleRef.current = next;
            onTitleChange?.(textToColumnTitle(next));
        };
        titleType.observe(onRemoteTitle);
        return () => titleType.unobserve(onRemoteTitle);
    }, [ydoc, onTitleChange]);

    // Save cached latest PM JSON to the store. Reading from latestContentRef
    // avoids touching ProseMirror state during transactions or unmount.
    const saveNow = useCallback(() => {
        if (!user || shared || readOnlyRef.current || saveGuardRef?.current || provider.reset) return Promise.resolve();
        const content = latestContentRef.current;
        if (!content) return Promise.resolve();
        const title = textToColumnTitle(titleTextRef.current);
        if (!contentLoadedRef.current && !normalizeNoteTitle(titleTextRef.current) && !content.trim()) return Promise.resolve();
        if (content === lastSavedRef.current && title === lastSavedTitleRef.current) return Promise.resolve();

        const run = (async () => {
            await ensureSession();
            setSaveState("saving");
            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    await saveNote(noteId, title, content, folderIdRef.current);
                    lastSavedRef.current = content;
                    lastSavedTitleRef.current = title;
                    clearTimeout(savedTimerRef.current);
                    setSaveState("saved");
                    savedTimerRef.current = setTimeout(() => setSaveState("idle"), 3000);
                    scheduleSessionIdle();
                    return;
                } catch (e: any) {
                    if (e?.status === 401 || attempt === 2) {
                        setSaveState("error");
                        throw e;
                    }
                    await wait(attempt === 0 ? 1000 : 3000);
                }
            }
        })();
        let tracked: Promise<void>;
        tracked = run.finally(() => {
            if (savePromiseRef.current === tracked) savePromiseRef.current = null;
        });
        savePromiseRef.current = tracked;
        return tracked;
    }, [ensureSession, noteId, saveNote, scheduleSessionIdle, shared, user, provider]);

    const debouncedSave = useDebouncedCallback(() => {
        saveNow().catch((e) => console.error("Save failed:", e));
    }, 500);

    // Broadcast "typing" through awareness: true on local edits, false after a
    // short idle window so peers see the indicator disappear when input stops.
    const typingTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
    const typingActiveRef = useRef(false);
    const setTyping = useCallback((active: boolean) => {
        if (typingActiveRef.current === active) return;
        typingActiveRef.current = active;
        provider.awareness.setLocalStateField("editing", active);
    }, [provider]);
    const stopTyping = useCallback(() => {
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = undefined;
        setTyping(false);
    }, [setTyping]);

    // Bind editor onChange once per editor instance.
    useEffect(() => {
        editorRef.current = editor;
        const initial = safeDocString(editor);
        latestContentRef.current = initial;
        lastSavedRef.current = initial;

        const unsubscribe = editor.onChange((_ed, context) => {
            let content = "";
            try { content = JSON.stringify(context.tr.doc.toJSON()); } catch {
                content = safeDocString(editor);
            }
            latestContentRef.current = content;
            const isRemote = Boolean(context?.tr?.getMeta(ySyncPluginKey)?.isChangeOrigin);
            if (isRemote) {
                debouncedSyncBaseline();
                return;
            }
            debouncedSyncBaseline.cancel();
            if (!readOnlyRef.current) {
                debouncedSave();
                setTyping(true);
                clearTimeout(typingTimerRef.current);
                typingTimerRef.current = setTimeout(() => setTyping(false), TYPING_IDLE_MS);
            }
        }, true);

        return () => {
            unsubscribe();
        };
    }, [editor, debouncedSave, debouncedSyncBaseline, setTyping]);

    useEffect(() => () => {
        clearTimeout(typingTimerRef.current);
        if (typingActiveRef.current) provider.awareness.setLocalStateField("editing", false);
    }, [provider]);

    useEffect(() => {
        const onBlur = () => saveNow().catch((e) => console.error("Save failed:", e));
        window.addEventListener("blur", onBlur);
        return () => window.removeEventListener("blur", onBlur);
    }, [saveNow]);

    useEffect(() => {
        const onVisChange = () => {
            if (document.visibilityState === "hidden") {
                saveNow().then(() => finalizeSession("hidden")).catch((e) => console.error("Save failed:", e));
            }
        };
        document.addEventListener("visibilitychange", onVisChange);
        return () => document.removeEventListener("visibilitychange", onVisChange);
    }, [finalizeSession, saveNow]);

    useEffect(() => {
        if (shared) return;
        const onBeforeUnload = () => {
            if (saveGuardRef?.current || contentLoadedRef.current === false) return;
            const content = latestContentRef.current;
            const title = textToColumnTitle(titleTextRef.current);
            if (content && (content !== lastSavedRef.current || title !== lastSavedTitleRef.current)) {
                try { navigator.sendBeacon(apiUrl("/api/notes"), new Blob([JSON.stringify({ id: noteId, title, content, fromEditor: true })], { type: "application/json" })); } catch {}
            }
        };
        window.addEventListener("beforeunload", onBeforeUnload);
        return () => window.removeEventListener("beforeunload", onBeforeUnload);
    }, [noteId, shared, saveGuardRef]);

    useEffect(() => {
        const interval = setInterval(() => {
            saveNow().catch((e) => console.error("Save failed:", e));
        }, 10000);
        return () => clearInterval(interval);
    }, [saveNow]);

    // Empty notes start with a single body paragraph so there is always a row to write in.
    const ensureStarterDoc = useCallback((): boolean => {
        const ed = editorRef.current;
        if (!ed || shared || readOnlyRef.current) return false;
        try {
            const currentJson = ed.prosemirrorState?.doc.toJSON();
            if (currentJson && hasMeaningfulContent(currentJson)) return false;
            const existing = ed.document;
            if (existing.length === 1 && existing[0]?.type === "paragraph") return false;
            ed.replaceBlocks(existing, [{ type: "paragraph", content: [] }] as any);
            return true;
        } catch (e) {
            console.warn("[kern] Failed to seed starter blocks:", e);
            return false;
        }
    }, [shared]);

    // Focus the title input on a fresh empty note once the editor is ready.
    useEffect(() => {
        if (!ready || readOnlyRef.current || shareToken || !autoFocusRef.current) return;
        autoFocusRef.current = false;
        const timer = setTimeout(() => {
            try { titleInputRef.current?.focus(); } catch {}
        }, 40);
        return () => clearTimeout(timer);
    }, [ready, focusTick, shareToken]);

    // Clicking blank space in the editor canvas focuses the nearest body block.
    const handleCanvasMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        if (readOnlyRef.current) return;
        const target = e.target as HTMLElement | null;
        if (!target || !e.currentTarget.contains(target)) return;
        if (target.closest(".ProseMirror") || target === titleInputRef.current) return;
        if (target.closest("a, button, input, textarea, [contenteditable='true'], [role='button']")) return;
        const ed = editorRef.current;
        if (!ed) return;
        const blocks = ed.document;
        if (!blocks.length) return;
        e.preventDefault();
        let targetId = blocks[blocks.length - 1].id;
        try {
            const canvasRect = canvasRef.current?.getBoundingClientRect();
            const firstRect = canvasRef.current?.querySelector<HTMLElement>(".bn-block-outer")?.getBoundingClientRect();
            if (firstRect && canvasRect && e.clientY < firstRect.top) targetId = blocks[0].id;
        } catch {}
        try {
            ed.focus();
            ed.setTextCursorPosition(targetId, "end");
        } catch (e) {
            console.warn("[kern] Failed to focus editor:", e);
        }
    }, []);

    // Lift a legacy note's leading H1 into the independent title field once.
    const migrateLegacyTitle = useCallback(() => {
        if (isDocTitleMigrated(ydoc)) return;
        if (readOnlyRef.current) return;
        const fallbackText = columnTitleToText(initialTitlePropRef.current);
        const ed = editorRef.current;
        const blocks = ed?.document ?? [];
        const first = blocks[0];
        let nextTitle = fallbackText;
        let removeFirst = false;
        if (first?.type === "heading" && Number(first.props?.level ?? 1) === 1) {
            const headingText = (ed ? ed.blocksToMarkdownLossy([first]) : "").replace(/^#+\s*/, "").replace(/\s+/g, " ").trim();
            const storedIsUntitled = !fallbackText;
            const shouldLift = !headingText || (storedIsUntitled ? Boolean(headingText) : normalizeNoteTitle(fallbackText) === headingText);
            if (shouldLift) {
                if (storedIsUntitled) nextTitle = headingText;
                removeFirst = true;
            }
        }
        ydoc.transact(() => {
            writeDocTitle(ydoc, nextTitle, false);
            markDocTitleMigrated(ydoc);
        });
        if (removeFirst && ed && first) {
            try {
                ed.removeBlocks([first.id]);
            } catch {}
        }
        titleTextRef.current = nextTitle;
        setTitleText(nextTitle);
        lastSavedTitleRef.current = textToColumnTitle(nextTitle);
        onTitleChange?.(textToColumnTitle(nextTitle));
    }, [onTitleChange, readOnlyRef, ydoc]);

    useEffect(() => {
        let cancelled = false;
        contentLoadedRef.current = false;

        if (shared) {
            const timeout = setTimeout(() => setSyncDelayed(true), 8000);
            provider.whenSynced.then(() => {
                clearTimeout(timeout);
                if (cancelled) return;
                setReady(true);
                contentLoadedRef.current = true;
                const next = readDocTitle(ydoc);
                if (!next && !isDocTitleMigrated(ydoc)) {
                    const fallbackText = columnTitleToText(initialTitlePropRef.current);
                    if (fallbackText) {
                        titleTextRef.current = fallbackText;
                        setTitleText(fallbackText);
                        onTitleChange?.(fallbackText);
                        return;
                    }
                }
                titleTextRef.current = next;
                setTitleText(next);
                onTitleChange?.(textToColumnTitle(next));
            });
            return () => {
                cancelled = true;
                clearTimeout(timeout);
            };
        }

        const persistenceReady = provider.persistence
            ? provider.persistence.whenSynced
            : Promise.resolve();
        Promise.race([persistenceReady, new Promise((r) => setTimeout(r, 150))])
            .then(() => { if (!cancelled) setReady(true); });

        // Only the server converts stored JSON to Yjs. Independently seeding
        // the same content on two clients would merge two copies of every block.
        Promise.all([persistenceReady, provider.whenSynced]).then(() => {
            if (cancelled) return;
            if (!ydoc.getXmlFragment("default").length) {
                autoFocusRef.current = true;
                setFocusTick((t) => t + 1);
                ensureStarterDoc();
            }
            migrateLegacyTitle();
            const next = readDocTitle(ydoc);
            titleTextRef.current = next;
            setTitleText(next);
            lastSavedTitleRef.current = textToColumnTitle(next);
            onTitleChange?.(textToColumnTitle(next));
            contentLoadedRef.current = true;
            const ed = editorRef.current;
            if (ed) {
                const content = safeDocString(ed);
                latestContentRef.current = content;
                lastSavedRef.current = content;
            }
        });

        return () => { cancelled = true; };
    }, [noteId, ydoc, provider, shared, ensureStarterDoc, migrateLegacyTitle, onTitleChange]);

    useEffect(() => {
        if (user) provider.connect();
    }, [user, provider]);

    const saveNowRef = useRef(saveNow);
    saveNowRef.current = saveNow;

    useEffect(() => registerNoteFlusher(noteId, async () => {
        debouncedSave.cancel();
        if (!readOnlyRef.current) await provider.flush();
        await savePromiseRef.current;
        await saveNowRef.current();
    }), [noteId, debouncedSave, provider]);

    useEffect(() => () => {
        if (saveGuardRef?.current) {
            debouncedSave.cancel();
            saveGuardRef.current = false;
        } else {
            stopTyping();
            debouncedSave.flush();
            const savePromise = latestContentRef.current ? saveNowRef.current() : Promise.resolve();
            void savePromise.finally(() => finalizeSession("unmount"));
        }
        if (provider.persistence) {
            provider.persistence.whenSynced.then(() => {
                provider.destroy();
                ydoc.destroy();
            });
        } else {
            provider.destroy();
            ydoc.destroy();
        }
    }, [provider, ydoc, debouncedSave, finalizeSession, stopTyping]);

    const collaborators = useCollaborators(provider.awareness, ydoc.clientID, userStore);

    useEffect(() => {
        onCollaboratorsChange?.(collaborators);
    }, [collaborators, onCollaboratorsChange]);

    if (!ready) {
        return (
            <div className="flex items-center justify-center min-h-[500px] text-[var(--color-ink-muted)] text-sm">
                {syncDelayed ? (
                    <div role="alert" className="space-y-4 text-center">
                        <p>{t("editor.note.loadFailed")}</p>
                        <button className="text-[var(--color-ink)] underline" onClick={() => window.location.reload()}>{t("common.retry")}</button>
                    </div>
                ) : t("editor.loading")}
            </div>
        );
    }

    const showCommentsSidebar = commentsOpen;

    return (
        <div
            className={`relative mx-auto w-full ${assistantOpen ? "max-w-[1240px]" : "max-w-[1120px]"}`}
            data-font="sans"
        >
            <div className="flex flex-col md:flex-row items-start gap-4">
                <div
                    ref={canvasRef}
                    onMouseDown={handleCanvasMouseDown}
                    className={`relative min-h-[500px] w-full md:flex-1 min-w-0 max-w-[760px] mx-auto ${readOnly ? "" : "cursor-text"}`}
                >
                    {!onCollaboratorsChange && collaborators.length > 0 && (
                        <div className="absolute top-5 right-6 z-20 flex items-center -space-x-2">
                            {collaborators.map((c) => (
                                <div key={c.id} className="relative group">
                                    <CollaboratorAvatar collaborator={c} size="large" />
                                    <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded text-[10px] whitespace-nowrap bg-[var(--color-ink)] text-[var(--color-paper)] opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                                        {c.name}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}

                    <div className="kern-bn-page">
                        <div className="kern-note-title-row">
                            <textarea
                                ref={titleInputRef}
                                value={titleText}
                                rows={1}
                                readOnly={readOnly}
                                aria-label={t("editor.titleLabel")}
                                placeholder={t("editor.titlePlaceholder")}
                                onChange={(e) => applyLocalTitle(e.target.value)}
                                onBlur={() => {
                                    const clean = normalizeNoteTitle(titleTextRef.current);
                                    if (clean !== titleTextRef.current) applyLocalTitle(clean);
                                    saveNow().catch((e) => console.error("Save failed:", e));
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                                        e.preventDefault();
                                        const firstBlock = editor.document[0];
                                        if (firstBlock) {
                                            try {
                                                editor.focus();
                                                editor.setTextCursorPosition(firstBlock.id, "start");
                                            } catch {}
                                        }
                                    } else if (e.key === "ArrowDown" && !e.nativeEvent.isComposing) {
                                        const firstBlock = editor.document[0];
                                        if (firstBlock && e.currentTarget.selectionStart === titleText.length) {
                                            e.preventDefault();
                                            try {
                                                editor.focus();
                                                editor.setTextCursorPosition(firstBlock.id, "start");
                                            } catch {}
                                        }
                                    } else if (e.key === "Escape") {
                                        e.preventDefault();
                                        e.currentTarget.blur();
                                    }
                                }}
                                className="kern-note-title-input"
                            />
                        </div>
                        <div className={`kern-bn-body ${showLines ? "editor-ruled-bg" : ""}`}>
                        <BlockNoteView
                            editor={editor}
                            theme={dark ? "dark" : "light"}
                            editable={!readOnly}
                            comments={false}
                            className={`kern-blocknote ${readOnly ? "kern-readonly select-text" : ""}`}
                        >
                            <CommentPopovers />
                            {showCommentsSidebar && commentsSidebarEl && (
                                <RenderInPortalElement target={commentsSidebarEl}>
                                    <CommentsSidebarPanel />
                                </RenderInPortalElement>
                            )}
                        </BlockNoteView>
                        </div>
                    </div>

                    {!readOnly && !shareToken && (
                        <div className="pointer-events-none absolute bottom-4 right-6 z-10">
                            <SaveIndicator saveState={saveState} />
                        </div>
                    )}
                </div>

                {showCommentsSidebar && (
                    <aside
                        ref={setCommentsSidebarEl}
                        aria-label={t("editor.comments.title")}
                        className="w-full md:w-80 shrink-0 sticky bottom-2 z-10 md:bottom-auto md:top-16 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-card)] shadow-card overflow-x-hidden max-h-[38dvh] md:max-h-[calc(100vh-7rem)] overflow-y-auto"
                    />
                )}

                {assistantMountedRef.current && user?.id && aiContextRef && onCloseAssistant && (
                    <div className={assistantOpen ? "contents" : "hidden"}>
                        <Suspense
                            fallback={
                                <aside
                                    aria-label={t("ai.title")}
                                    className="kern-ai-panel kern-ai-panel--loading flex w-full shrink-0 items-center justify-center rounded-2xl border p-6 text-sm text-[var(--color-ink-muted)] md:sticky md:top-16 md:w-[360px] xl:w-[380px]"
                                >
                                    {t("common.loading")}
                                </aside>
                            }
                        >
                            <AiAssistant
                                userId={user.id}
                                noteTitle={noteTitle}
                                editorContext={aiContextRef}
                                onClose={onCloseAssistant!}
                            />
                        </Suspense>
                    </div>
                )}
            </div>
        </div>
    );
}

export const Editor = memo(EditorComponent);
