import { memo, useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useCreateBlockNote, RenderInPortalElement } from "@blocknote/react";
import { ThreadsSidebar, useThreads } from "@blocknote/react/comments";
import { BlockNoteView } from "@blocknote/mantine";
import { createUserStore, type BlockNoteEditor } from "@blocknote/core";
import { CommentsExtension, ThreadStoreAuth, type CommentData, type ThreadData } from "@blocknote/core/comments";
import "@blocknote/mantine/style.css";
import "@/styles/blocknote-overrides.css";
import { withCollaboration, _prosemirrorJSONToBlocks, blocksToYXmlFragment, YjsThreadStore } from "@blocknote/core/yjs";
import { zh as zhDictionary, en as enDictionary } from "@blocknote/core/locales";
import { useDebouncedCallback } from "use-debounce";
import { deriveTitle, isEmptyDoc } from "@/lib/note-preview";
import { uploadImageFile } from "@/lib/upload-media";
import { SaveIndicator } from "./sync-status";
import { registerNoteFlusher } from "@/lib/note-flush";
import * as Y from "yjs";
import { ySyncPluginKey } from "y-prosemirror";
import type { Awareness } from "y-protocols/awareness";
import { KernProvider } from "@/lib/yjs-provider";
import { apiUrl } from "@/lib/cloud-config";
import { useNotesActions } from "@/context/notes-context";
import { useAdapter } from "@/context/adapter-context";
import { useAuth } from "@/context/auth-context";
import type { Note } from "@/lib/adapter";
import { hashStr } from "@/lib/note-style";
import { useLanguage, useT } from "@/i18n";
import { useIsDark } from "@/lib/dark-mode";

type EditorInstance = BlockNoteEditor;
type PMJson = { type?: string; text?: string; content?: any[]; attrs?: any };

export type Collaborator = { name: string; color: string; id: string; editing?: boolean };

function useCollaborators(awareness: Awareness, localClientId: number) {
    const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
    useEffect(() => {
        const update = () => {
            // Dedupe by user id so the same account in multiple tabs only shows once.
            const others = new Map<string, Collaborator>();
            awareness.getStates().forEach((state, clientId) => {
                if (clientId !== localClientId && state.user) {
                    const user = state.user as Collaborator;
                    const id = user.id || `client:${clientId}`;
                    const editing = Boolean((state as { editing?: unknown }).editing);
                    const existing = others.get(id);
                    if (!existing) others.set(id, { ...user, id, editing });
                    else if (editing) existing.editing = true;
                }
            });
            setCollaborators([...others.values()]);
        };
        awareness.on("change", update);
        update();
        return () => awareness.off("change", update);
    }, [awareness, localClientId]);
    return collaborators;
}

function dicebearUrl(seed: string) {
    return `https://api.dicebear.com/9.x/bottts-neutral/svg?seed=${encodeURIComponent(seed)}`;
}

// Anonymous accounts all share the name "Anonymous" — add a short suffix so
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

function CommentsSidebarPanel() {
    const t = useT();
    const threads = useThreads();
    return (
        <div className="flex flex-col gap-2 p-3 text-[var(--color-ink)]">
            <div className="text-[12px] font-medium text-[var(--color-ink-muted)]">{t("editor.comments.title")}</div>
            {threads.size === 0 ? (
                <p className="text-[12.5px] text-[var(--color-ink-muted)]">{t("editor.comments.empty")}</p>
            ) : (
                <ThreadsSidebar filter="all" />
            )}
        </div>
    );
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

// Wrap any entity block into BlockNote's blockContainer structure.
function toContainer(node: any): any | null {
    if (!node) return null;
    if (node.type === "blockContainer") return node;
    if (node.type === "bulletList" || node.type === "orderedList" || node.type === "taskList") return null;
    return { type: "blockContainer", content: [node] };
}

function convertLegacyList(listNode: any): any[] {
    const isTask = listNode.type === "taskList";
    const type = isTask ? "checkListItem" : listNode.type === "orderedList" ? "numberedListItem" : "bulletListItem";
    const out: any[] = [];
    for (const item of listNode.content || []) {
        if (item.type !== "listItem" && item.type !== "taskItem") continue;
        const inner = (item.content || []).filter((c: any) => c.type !== "bulletList" && c.type !== "orderedList" && c.type !== "taskList");
        const inline = inner.flatMap((c: any) => (c.type === "paragraph" ? (c.content || []) : [c]));
        const childrenLists = (item.content || []).filter((c: any) => c.type === "bulletList" || c.type === "orderedList" || c.type === "taskList");
        const childContainers = childrenLists.flatMap(convertLegacyList);
        out.push({
            type: "blockContainer",
            content: [
                { type, attrs: isTask ? { checked: Boolean(item.attrs?.checked) } : undefined, content: inline },
                ...(childContainers.length ? [{ type: "blockGroup", content: childContainers }] : []),
            ].map((part) => {
                // Strip undefined attrs key for clean JSON
                if (part && part.attrs === undefined) {
                    const { attrs: _omit, ...rest } = part;
                    return rest;
                }
                return part;
            }),
        });
    }
    return out;
}

// Normalize stored PM JSON (BlockNote PM JSON, legacy bare PM JSON, or plain text)
// into BlockNote's doc -> blockGroup -> blockContainer structure for seeding.
function normalizeSeedDoc(raw: unknown): PMJson | null {
    if (!raw) return null;
    let parsed: any = raw;
    if (typeof raw === "string") {
        try { parsed = JSON.parse(raw); } catch {
            const paragraphs = raw.split(/\n{2,}/).map((b) => b.replace(/\n/g, " ").trim()).filter(Boolean)
                .map((text) => ({ type: "paragraph", content: [{ type: "text", text }] }));
            return paragraphs.length ? wrapContainers(paragraphs.map((p) => ({ type: "blockContainer", content: [p] }))) : null;
        }
    }
    if (!parsed || typeof parsed !== "object") return null;
    const topChildren: any[] = Array.isArray(parsed.content) ? parsed.content : [];
    if (!topChildren.length) return null;
    // Already wrapped in BlockNote's blockGroup structure
    if (topChildren.some((c) => c?.type === "blockGroup")) return parsed;

    const containers: any[] = [];
    for (const child of topChildren) {
        if (child?.type === "bulletList" || child?.type === "orderedList" || child?.type === "taskList") {
            containers.push(...convertLegacyList(child));
        } else {
            const c = toContainer(child);
            if (c) containers.push(c);
        }
    }
    return containers.length ? wrapContainers(containers) : null;
}

function wrapContainers(containers: any[]): PMJson {
    return { type: "doc", content: [{ type: "blockGroup", content: containers }] };
}

function EditorComponent({ noteId, shareToken, readOnly = false, folderId, saveGuardRef, compact = false, initialMeta, onContentReset, onCollaboratorsChange, onAccessRevoked, commentsOpen = false }: { noteId: string; shareToken?: string; readOnly?: boolean; folderId?: string | null; saveGuardRef?: React.MutableRefObject<boolean>; compact?: boolean; initialMeta?: Partial<Note> | null; onContentReset?: () => void; onCollaboratorsChange?: (collaborators: Collaborator[]) => void; onAccessRevoked?: () => void; commentsOpen?: boolean }) {
    const t = useT();
    const language = useLanguage();
    const dark = useIsDark();
    const { saveNote } = useNotesActions();
    const adapter = useAdapter();
    const { user } = useAuth();
    const isTauri = "__TAURI_INTERNALS__" in window;
    const [ready, setReady] = useState(false);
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
            skipPersistence: "__TAURI_INTERNALS__" in window,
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
        [noteId, ydoc, shareToken, saveGuardRef]
    );

    const userIdRef = useRef(user?.id || "anon");
    userIdRef.current = user?.id || "anon";
    const commentsAvailable = !isTauri;
    const commentThreadStore = useMemo(() => {
        if (!commentsAvailable) return null;
        const auth = new EditorThreadStoreAuth(() => userIdRef.current, () => !readOnlyRef.current);
        return new YjsThreadStore(userIdRef.current, ydoc.getMap("threads"), auth);
    }, [ydoc, commentsAvailable]);
    const commentUserStore = useMemo(() => createUserStore(async (ids) => {
        const users = await adapter.resolveUsers(ids);
        return users.map((u) => ({
            id: u.id,
            username: collabDisplayName({ id: u.id, name: u.name ?? undefined }, t("editor.anonymous")),
            avatarUrl: u.image || dicebearUrl(u.id),
        }));
    }), [adapter, t]);

    // Custom placeholders: first block = title, following empty blocks = body.
    const dictionary = useMemo(() => {
        const base = language === "zh" ? zhDictionary : enDictionary;
        return {
            ...base,
            placeholders: {
                ...base.placeholders,
                default: language === "zh" ? "开始写作…" : "Start writing…",
                heading: language === "zh" ? "无标题" : "Untitled",
            },
        };
    }, [language]);
    // Use the classic `yjs` + `y-prosemirror` collaboration extension from
    // `@blocknote/core/yjs` (NOT the default `collaboration` option, which targets
    // the optional `@y/*` peer packages we do not install).
    const editor = useCreateBlockNote(withCollaboration({
        dictionary,
        isEditable: !readOnlyRef.current,
        uploadFile: async (file: File) => uploadImageFile(file),
        extensions: commentThreadStore ? [CommentsExtension({ threadStore: commentThreadStore, resolveUsers: commentUserStore })] : [],
        collaboration: {
            fragment: ydoc.getXmlFragment("default"),
            provider: { awareness: provider.awareness },
            user: { name: userName, color: userColor, id: user?.id || "anon" },
            showCursorLabels: "always",
            renderCursor: renderCollabCursor,
        } as any,
    }) as any, [noteId, ydoc, language]) as EditorInstance;

    useEffect(() => {
        editor.isEditable = !readOnly;
    }, [editor, readOnly]);

    const ensureSession = useCallback(async () => {
        if (shareToken || readOnlyRef.current) return null;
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
    }, [adapter, noteId, shareToken]);

    const finalizeSession = useCallback(async (reason: string) => {
        clearTimeout(sessionIdleTimerRef.current);
        if (savePromiseRef.current) {
            try { await savePromiseRef.current; } catch {}
        }
        const sessionId = sessionRef.current;
        sessionRef.current = null;
        if (!sessionId || shareToken || readOnlyRef.current) return;
        try {
            await adapter.finalizeEditSession(noteId, sessionId, reason);
        } catch (e) {
            console.warn("[kern] Failed to finalize edit session:", e);
        }
    }, [adapter, noteId, shareToken]);

    const scheduleSessionIdle = useCallback(() => {
        clearTimeout(sessionIdleTimerRef.current);
        sessionIdleTimerRef.current = setTimeout(() => {
            finalizeSession("idle");
        }, SESSION_IDLE_MS);
    }, [finalizeSession]);

    // Save cached latest PM JSON to the store. Reading from latestContentRef
    // avoids touching ProseMirror state during transactions or unmount.
    const saveNow = useCallback(() => {
        const desktop = "__TAURI_INTERNALS__" in window;
        if ((!user && !desktop) || shareToken || readOnlyRef.current || saveGuardRef?.current || provider.reset) return Promise.resolve();
        const content = latestContentRef.current;
        if (!content) return Promise.resolve();
        if (!contentLoadedRef.current && !deriveTitle(content).trim()) return Promise.resolve();
        if (content === lastSavedRef.current) return Promise.resolve();
        const title = deriveTitle(content);

        const run = (async () => {
            await ensureSession();
            setSaveState("saving");
            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    await saveNote(noteId, title, content, folderIdRef.current);
                    lastSavedRef.current = content;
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
        return run;
    }, [ensureSession, noteId, saveNote, scheduleSessionIdle, shareToken, user]);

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
        if (shareToken) return;
        const onBeforeUnload = () => {
            if (saveGuardRef?.current || contentLoadedRef.current === false) return;
            if (!isTauri && latestContentRef.current && latestContentRef.current !== lastSavedRef.current) {
                const content = latestContentRef.current;
                try { navigator.sendBeacon(apiUrl("/api/notes"), JSON.stringify({ id: noteId, title: deriveTitle(content), content })); } catch {}
            }
        };
        window.addEventListener("beforeunload", onBeforeUnload);
        return () => window.removeEventListener("beforeunload", onBeforeUnload);
    }, [noteId, shareToken]);

    useEffect(() => {
        const interval = setInterval(() => {
            saveNow().catch((e) => console.error("Save failed:", e));
        }, 10000);
        return () => clearInterval(interval);
    }, [saveNow]);

    // Ensure an empty note starts with a title heading + body paragraph so the
    // page has a visible title row and a writable content row right away.
    const ensureStarterDoc = useCallback((): boolean => {
        const ed = editorRef.current;
        if (!ed || shareToken || readOnlyRef.current) return false;
        try {
            const currentJson = ed.prosemirrorState?.doc.toJSON();
            if (currentJson && hasMeaningfulContent(currentJson)) return false;
            const existing = ed.document;
            if (existing.length >= 2 && existing[0]?.type === "heading" && existing[1]?.type === "paragraph") return false;
            ed.replaceBlocks(existing, [
                { type: "heading", props: { level: 1 }, content: [] },
                { type: "paragraph", content: [] },
            ] as any);
            autoFocusRef.current = true;
            setFocusTick((t) => t + 1);
            return true;
        } catch (e) {
            console.warn("[kern] Failed to seed starter blocks:", e);
            return false;
        }
    }, [shareToken]);

    // Focus the title (first block) for a freshly created/empty note once the
    // BlockNote view is mounted.
    useEffect(() => {
        if (!ready || readOnlyRef.current || shareToken || !autoFocusRef.current) return;
        const timer = setTimeout(() => {
            if (!autoFocusRef.current) return;
            autoFocusRef.current = false;
            const blocks = editor.document;
            if (!blocks.length) return;
            try {
                editor.focus();
                editor.setTextCursorPosition(blocks[0].id, "start");
            } catch (e) {
                console.warn("[kern] Failed to focus title:", e);
            }
        }, 40);
        return () => clearTimeout(timer);
    }, [ready, focusTick, editor, shareToken]);

    // Clicking anywhere in the blank editor canvas should focus a sensible block:
    // the title row if clicked on it, otherwise the body paragraph.
    const handleCanvasMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        if (readOnlyRef.current) return;
        const target = e.target as HTMLElement | null;
        if (!target) return;
        if (target.closest(".ProseMirror")) return;
        if (target.closest("a, button, input, textarea, [contenteditable='true'], [role='button']")) return;
        const ed = editorRef.current;
        if (!ed) return;
        const blocks = ed.document;
        if (!blocks.length) return;
        e.preventDefault();
        let targetId = blocks[blocks.length - 1].id;
        try {
            const currentJson = ed.prosemirrorState?.doc.toJSON();
            const meaningful = currentJson ? hasMeaningfulContent(currentJson) : false;
            if (!meaningful && blocks.length > 1) {
                const titleEl = canvasRef.current?.querySelector<HTMLElement>(".bn-block-outer");
                const titleRect = titleEl?.getBoundingClientRect();
                targetId = titleRect && e.clientY <= titleRect.bottom ? blocks[0].id : blocks[1].id;
            }
        } catch {}
        try {
            ed.focus();
            ed.setTextCursorPosition(targetId, "end");
        } catch (e) {
            console.warn("[kern] Failed to focus editor:", e);
        }
    }, []);

    // Apply a stored PM JSON snapshot into the mounted BlockNote editor using
    // BlockNote's official converters so block ids/schema stay valid and sync via Yjs.
    const bootstrapRef = useRef<PMJson | null>(null);
    const applySnapshot = useCallback((parsed: PMJson | null): boolean => {
        const ed = editorRef.current;
        if (!parsed || !ed) return false;
        try {
            const currentJson = ed.prosemirrorState?.doc.toJSON();
            if (currentJson && hasMeaningfulContent(currentJson)) return true;
            const normalized = normalizeSeedDoc(parsed);
            if (!normalized) return true;
            const blocks = _prosemirrorJSONToBlocks(ed as any, normalized);
            if (!blocks || !blocks.length) return true;
            const frag = ydoc.getXmlFragment("default");
            if (frag.length > 0) frag.delete(0, frag.length);
            blocksToYXmlFragment(ed as any, blocks as any, frag);
            setTimeout(() => {
                const str = safeDocString(ed);
                latestContentRef.current = str || latestContentRef.current;
                lastSavedRef.current = latestContentRef.current;
            }, 50);
            return true;
        } catch (e) {
            console.warn("[kern] Failed to seed editor content:", e);
            return false;
        }
    }, [ydoc]);

    // Try applying a deferred bootstrap snapshot once the BlockNoteView is mounted.
    useEffect(() => {
        if (!ready || !bootstrapRef.current) return;
        const pending = bootstrapRef.current;
        if (applySnapshot(pending)) bootstrapRef.current = null;
    }, [ready, applySnapshot]);

    // Load content into the Yjs doc (preserves the original anti-duplication strategy).
    useEffect(() => {
        let cancelled = false;
        contentLoadedRef.current = false;

        const hasContent = () => {
            const fragLen = ydoc.getXmlFragment("default").length;
            let docJson: any = null;
            try { docJson = editor.prosemirrorState?.doc.toJSON(); } catch {}
            return fragLen > 1 || hasMeaningfulContent(docJson);
        };
        const seed = (raw: unknown) => {
            const parsed = normalizeSeedDoc(raw);
            if (cancelled || !parsed || hasContent()) return;
            const applied = applySnapshot(parsed);
            if (!applied) {
                bootstrapRef.current = parsed;
                // Retry next animation frame in case BlockNoteView just mounted.
                requestAnimationFrame(() => {
                    if (cancelled) return;
                    if (applySnapshot(parsed)) bootstrapRef.current = null;
                });
            } else {
                bootstrapRef.current = null;
            }
        };

        if (shareToken) {
            setReady(true);
            contentLoadedRef.current = true;
            return () => { cancelled = true; };
        }

        if (isTauri) {
            (async () => {
                let content: string | undefined;
                try {
                    const { invoke } = await import("@tauri-apps/api/core");
                    const local = await invoke<{ content?: string } | null>("get_note", { id: noteId });
                    content = local?.content;
                } catch (e) {
                    console.warn("[kern] Desktop bootstrap read failed:", e);
                }
                if (cancelled) return;
                if (content) {
                    bootstrapRef.current = normalizeSeedDoc(content);
                    if (bootstrapRef.current) applySnapshot(bootstrapRef.current);
                } else {
                    ensureStarterDoc();
                }
                contentLoadedRef.current = true;
                setReady(true);
            })();
            return () => { cancelled = true; };
        }

        const persistenceReady = provider.persistence
            ? provider.persistence.whenSynced
            : Promise.resolve();
        Promise.race([persistenceReady, new Promise((r) => setTimeout(r, compact ? 400 : 150))])
            .then(() => { if (!cancelled) setReady(true); });

        (async () => {
            try {
                const [data, meta] = await Promise.all([
                    adapter.getNote(noteId).catch((e) => { console.warn("[kern] HTTP bootstrap fetch failed:", e); return null; }),
                    initialMeta !== undefined
                        ? Promise.resolve(initialMeta)
                        : adapter.getNoteMeta(noteId).catch(() => null),
                ]);
                if (cancelled) return;
                const rawContent = (data as any)?.content;
                const definitelyFresh = meta !== null && !meta.yjs_initialized_at;

                if (!rawContent) {
                    // Empty content column: either a brand-new note or a stale row
                    // whose body lives in yjs_state. Wait for Yjs sync unless fresh.
                    if (!definitelyFresh) {
                        await Promise.race([provider.whenSynced, new Promise((r) => setTimeout(r, 3000))]);
                        await new Promise((r) => setTimeout(r, 50));
                        if (cancelled) return;
                    }
                    const hasMeaning = () => {
                        try {
                            const json: any = editor.prosemirrorState?.doc.toJSON();
                            return hasMeaningfulContent(json);
                        } catch {
                            return false;
                        }
                    };
                    if (!hasMeaning() && !readOnlyRef.current) ensureStarterDoc();
                    return;
                }

                if (hasContent()) return;
                if (!definitelyFresh) {
                    await Promise.race([provider.whenSynced, new Promise((r) => setTimeout(r, 3000))]);
                    if (cancelled || hasContent()) return;
                }
                seed(rawContent);
            } finally {
                if (!cancelled) contentLoadedRef.current = true;
            }
        })();

        return () => { cancelled = true; };
    }, [noteId, ydoc, provider, adapter, editor, compact, applySnapshot, ensureStarterDoc]);

    useEffect(() => {
        if (user && !isTauri) provider.connect();
    }, [user, provider]);

    const saveNowRef = useRef(saveNow);
    saveNowRef.current = saveNow;

    useEffect(() => registerNoteFlusher(noteId, async () => {
        debouncedSave.cancel();
        await saveNowRef.current();
    }), [noteId, debouncedSave]);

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

    const collaborators = useCollaborators(provider.awareness, ydoc.clientID);

    useEffect(() => {
        onCollaboratorsChange?.(collaborators);
    }, [collaborators, onCollaboratorsChange]);

    if (!ready) {
        return (
            <div className="flex items-center justify-center min-h-[500px] text-[var(--color-ink-muted)] text-sm">
                {t("editor.loading")}
            </div>
        );
    }

    const placeholderVars = {
        "--kern-title-placeholder": JSON.stringify(language === "zh" ? "无标题" : "Untitled"),
        "--kern-body-placeholder": JSON.stringify(language === "zh" ? "开始写作…" : "Start writing…"),
    } as React.CSSProperties;

    const showCommentsSidebar = commentsOpen && commentsAvailable && !compact;

    return (
        <div
            style={placeholderVars}
            className={compact ? "relative" : "relative mx-auto w-full max-w-[1120px]"}
            data-font="sans"
        >
            <div className={`flex ${compact ? "" : "items-start gap-4"}`}>
                <div
                    ref={canvasRef}
                    onMouseDown={handleCanvasMouseDown}
                    className={`relative ${compact ? "min-h-[200px]" : "min-h-[500px] flex-1 min-w-0 max-w-[760px] mx-auto"} ${readOnly ? "" : "cursor-text"}`}
                >
                    {!onCollaboratorsChange && collaborators.length > 0 && (
                        <div className="absolute top-5 right-6 z-20 flex items-center -space-x-2">
                            {collaborators.map((c) => (
                                <div key={c.id} className="relative group">
                                    <img
                                        src={dicebearUrl(c.id)}
                                        alt={c.name}
                                        className="w-7 h-7 rounded-full border-2 bg-[var(--color-paper)]"
                                        style={{ borderColor: c.color }}
                                    />
                                    <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded text-[10px] whitespace-nowrap bg-[var(--color-ink)] text-[var(--color-paper)] opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                                        {c.name}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}

                    <div className={`${compact ? "kern-bn-compact" : "kern-bn-page"} ${showLines ? "editor-ruled-bg" : ""}`}>
                        <BlockNoteView
                            editor={editor}
                            theme={dark ? "dark" : "light"}
                            editable={!readOnly}
                            className={`kern-blocknote ${readOnly ? "select-text" : ""}`}
                        >
                            {showCommentsSidebar && commentsSidebarEl && (
                                <RenderInPortalElement target={commentsSidebarEl}>
                                    <CommentsSidebarPanel />
                                </RenderInPortalElement>
                            )}
                        </BlockNoteView>
                    </div>

                    {!readOnly && !shareToken && !compact && (
                        <div className="pointer-events-none absolute bottom-4 right-6 z-10">
                            <SaveIndicator saveState={saveState} cloudConnected={provider.connected} />
                        </div>
                    )}
                </div>

                {showCommentsSidebar && (
                    <aside
                        ref={setCommentsSidebarEl}
                        aria-label={t("editor.comments.title")}
                        className="w-full md:w-80 shrink-0 md:sticky md:top-16 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-card)] overflow-hidden md:max-h-[calc(100vh-7rem)] md:overflow-y-auto"
                    />
                )}
            </div>
        </div>
    );
}

export const Editor = memo(EditorComponent);
