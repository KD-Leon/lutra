import { createPortal } from "react-dom";
import { collaboratorImage } from "@/lib/account-profile";
import { lazy, memo, Suspense, useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from "react";
import { FormattingToolbarController, LinkToolbarController, SideMenuController, useCreateBlockNote, RenderInPortalElement, SuggestionMenuController, getDefaultReactSlashMenuItems } from "@blocknote/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CommentMarkers } from "./comment-markers";
import { NoteReview } from "./note-review";
import { CommentsSidebarPanel, focusComment } from "./comments-sidebar";
import { commentSchema, setMentionPeople } from "./comment-mentions";
import { animateRemoteBlocks, ChangeHighlights, commentOnlySync, CommentSelectionButton, createCursorActivity, highlightChanges } from "./editor-collab";
import { toast } from "sonner";
import { BlockNoteView } from "@blocknote/mantine";
import { createUserStore, filterSuggestionItems, type BlockNoteEditor } from "@blocknote/core";
import { CommentsExtension, ThreadStoreAuth, type CommentData, type ThreadData } from "@blocknote/core/comments";
import { coverKey, recordBookDetails } from "@/lib/book-cover";
import { withCollaboration, YjsThreadStore } from "@blocknote/core/yjs";
import { zh as zhDictionary, en as enDictionary } from "@blocknote/core/locales";
import { useDebouncedCallback } from "use-debounce";
import { normalizeNoteTitle } from "@/lib/note-preview";
import { isMultilineMarkdownList, pastedCodeLanguage, spreadsheetRows } from "@/lib/note-paste";
import { columnTitleToText, isDocTitleMigrated, markDocTitleMigrated, readDocTitle, textToColumnTitle, writeDocTitle } from "@/lib/note-title-doc";
import { RetryableUploadError, uploadImageFile } from "@/lib/upload-media";
import { codeLanguageId, syntaxHighlighter } from "./code-block";
import { handleBlockTab } from "./editor-tab";
import { CodeLanguagePicker, CodeReader } from "./code-reader";
import { ArtifactPaper, ArtifactPreview, ArtifactViewer } from "./artifact-preview";
import { formats, type ArtifactFile } from "@/lib/artifact";
import { createEditorSchema, UNSUPPORTED_FILE_BLOCKS } from "./editor-schema";
import { SaveIndicator } from "./sync-status";
import { EditorFind, FindHighlights } from "./editor-find";
import { WordCount } from "./word-count";
import { CollaboratorAvatar, type Collaborator } from "./collaborator-avatar";
import { CommentPopovers } from "./comment-popovers";
import { enter } from "@/lib/motion";
import { SelectionToolbar, selectionPosition } from "./selection-toolbar";
import { BlockPreview } from "./block-preview";
import { ListSelection, slashFormats } from "./list-selection";
import { Selection } from "prosemirror-state";
import { createNoteSaveQueue, registerNoteFlusher, type WriteState } from "@/lib/note-flush";
import { isImeComposing, isMac, useHotkeys } from "@/lib/hotkeys";
import * as Y from "yjs";
import { ySyncPluginKey, yUndoPluginKey } from "y-prosemirror";
import type { Awareness } from "y-protocols/awareness";
import { KernProvider } from "@/lib/yjs-provider";
import { apiUrl, WEB_API_URL } from "@/lib/cloud-config";
import { resolveMediaUrl } from "@/lib/media-image";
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
import { readNoteEditorStyle, type EditorFont } from "@/lib/editor-style";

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
            const next = [...others.values()];
            setCollaborators(previous => previous.length === next.length && previous.every((c, i) => {
                const peer = next[i];
                return c.id === peer.id && c.name === peer.name && c.color === peer.color &&
                    c.editing === peer.editing && c.avatarUrl === peer.avatarUrl;
            }) ? previous : next);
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
    constructor(private readonly userId: () => string, private readonly canEdit: () => boolean, private readonly isOwner: () => boolean) {
        super();
    }
    canCreateThread() { return this.canEdit(); }
    canAddComment(_thread: ThreadData) { return this.canEdit(); }
    canUpdateComment(comment: CommentData) { return this.canEdit() && comment.userId === this.userId(); }
    canDeleteComment(comment: CommentData) { return this.canEdit() && (this.isOwner() || comment.userId === this.userId()); }
    canDeleteThread(thread: ThreadData) { return this.canEdit() && (this.isOwner() || thread.comments.every((c) => c.userId === this.userId() || c.deletedAt)); }
    canResolveThread(_thread: ThreadData) { return this.canEdit(); }
    canUnresolveThread(_thread: ThreadData) { return this.canEdit(); }
    canAddReaction(comment: CommentData, emoji?: string) {
        return this.canEdit() && (!emoji || !comment.reactions.some((r) => r.emoji === emoji && r.userIds.includes(this.userId())));
    }
    canDeleteReaction(comment: CommentData, emoji?: string) {
        return this.canEdit() && (!emoji || comment.reactions.some((r) => r.emoji === emoji && r.userIds.includes(this.userId())));
    }
}

function renderCollabCursor(user: { id?: string; name?: string; color?: string }): HTMLElement {
    const color = typeof user?.color === "string" && /^#[0-9a-fA-F]{6}$/.test(user.color) ? user.color : "#F59E0B";
    const wrap = document.createElement("span");
    wrap.className = "kern-collab-cursor";
    wrap.setAttribute("aria-hidden", "true");
    if (user?.id) wrap.dataset.userId = user.id;
    const bar = document.createElement("span");
    bar.className = "kern-collab-cursor__bar";
    bar.style.backgroundColor = color;
    bar.style.color = color;
    const label = document.createElement("span");
    label.className = "kern-collab-cursor__label";
    label.style.backgroundColor = color;
    label.style.color = isLightColor(color) ? "#111827" : "#ffffff";
    label.textContent = user?.name || "Collaborator";
    wrap.appendChild(document.createTextNode("\u2060"));
    const marker = document.createElement("span");
    marker.className = "kern-collab-marker";
    marker.append(bar, label);
    wrap.appendChild(marker);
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
const slashAliases: Record<string, string[]> = {
    heading: ["biaoti", "bt", "yijibiaoti", "yjbt", "h1"],
    heading_2: ["biaoti", "bt", "erjibiaoti", "ejbt", "h2"],
    heading_3: ["biaoti", "bt", "sanjibiaoti", "sjbt", "h3"],
    heading_4: ["biaoti", "bt", "sijibiaoti", "sjbt", "h4"],
    heading_5: ["biaoti", "bt", "wujibiaoti", "wjbt", "h5"],
    heading_6: ["biaoti", "bt", "liujibiaoti", "ljbt", "h6"],
    toggle_heading: ["zhediebiaoti", "zdbt"],
    toggle_heading_2: ["zhediebiaoti", "zdbt2"],
    toggle_heading_3: ["zhediebiaoti", "zdbt3"],
    paragraph: ["duanluo", "dl", "正文", "zhengwen", "zw"],
    quote: ["yinyong", "yy"], toggle_list: ["zhedieliebiao", "zdlb"],
    numbered_list: ["youxuliebiao", "yxlb"], bullet_list: ["wuxuliebiao", "wxlb"],
    check_list: ["待办", "daiban", "db", "jianchaqingdan", "jcqd", "todo"],
    code_block: ["daimakuai", "dm"], divider: ["fengexian", "fgx"],
    table: ["biaoge", "bg"], image: ["tupian", "tp"], emoji: ["biaoqing", "bq"],
};

function editorPopover(open: number, close: number, distance: number, scale: number) {
    const duration = { open, close };
    // Floating UI owns transform for positioning. Keep motion on independent properties.
    const offset = ({ side }: { side: string }) => {
        const shift = "calc(var(--spacing) * " + distance + ")";
        const reverse = "calc(-1 * " + shift + ")";
        if (side === "left") return shift;
        if (side === "right") return reverse;
        return "0 " + (side === "top" ? shift : reverse);
    };
    return {
        useTransitionStylesProps: {
            duration,
            common: { transitionTimingFunction: "var(--ease-ui)" },
            initial: (position: { side: string }) => ({ opacity: 0, translate: offset(position), scale }),
            open: { opacity: 1, translate: "none", scale: 1 },
            close: { opacity: 0, scale: (1 + scale) / 2 },
        },
        useTransitionStatusProps: { duration },
    };
}

const toolbarMotion = { ...editorPopover(180, 100, 1.5, 0.975), useFloatingOptions: selectionPosition };
const handleMotion = editorPopover(145, 90, 1, 1);
const menuMotion = editorPopover(195, 110, 2, 0.97);
const instantMotion = { useTransitionStylesProps: { duration: 0 }, useTransitionStatusProps: { duration: 0 } };

const instantToolbar = { ...instantMotion, useFloatingOptions: selectionPosition };

function handleNotePaste({ event, editor, defaultPasteHandler }: {
    event: ClipboardEvent;
    editor: EditorInstance;
    defaultPasteHandler: (context?: { prioritizeMarkdownOverHTML?: boolean; plainTextAsMarkdown?: boolean }) => boolean | undefined;
}) {
    const plain = event.clipboardData?.getData("text/plain") ?? "";
    const html = event.clipboardData?.getData("text/html") ?? "";
    const { selection } = editor.prosemirrorState;
    if (selection.$from.parent.type.name === "codeBlock") {
        if (selection.empty && selection.$from.parent.content.size === 0 && plain) {
            const { block } = editor.getTextCursorPosition();
            const mode = pastedCodeLanguage(event.clipboardData?.getData("vscode-editor-data") ?? "");
            const language = mode && codeLanguageId(mode);
            if (language && language !== "text" && block.type === "codeBlock" && block.props.language === "text") {
                editor.updateBlock(block, { type: "codeBlock", props: { language }, content: plain.replace(/\r\n?/g, "\n") });
                editor.setTextCursorPosition(block.id, "end");
                return true;
            }
        }
        return defaultPasteHandler();
    }
    const rows = !html && spreadsheetRows(plain);
    if (rows && editor.prosemirrorState.selection.empty) {
        const { block } = editor.getTextCursorPosition();
        if (block.type === "paragraph" && !block.content.length && !block.children.length) {
            editor.replaceBlocks([block], [{ type: "table", content: { type: "tableContent", rows: rows.map(cells => ({ cells })) } }]);
            return true;
        }
    }
    if (isMultilineMarkdownList(plain, html)) {
        editor.pasteMarkdown(plain);
        return true;
    }
    return defaultPasteHandler();
}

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

function EditorComponent({ onLoadingChange, titleSlot, noteId, shareToken, readOnly = false, canComment = !readOnly, isOwner, onCommentCountChange, focusThread, changedBlocks, folderId, saveGuardRef, initialMeta, onContentReset, onCollaboratorsChange, onAccessRevoked, commentsOpen = false, assistantOpen = false, noteTitle, onTitleChange, onCloseAssistant, aiContextRef }: { onLoadingChange: (loading: boolean) => void; titleSlot?: HTMLElement | null; noteId: string; shareToken?: string; readOnly?: boolean; canComment?: boolean; isOwner?: boolean; onCommentCountChange?: (count: number) => void; focusThread?: string | null; changedBlocks?: string[]; folderId?: string | null; saveGuardRef?: React.MutableRefObject<boolean>; initialMeta?: Partial<Note> | null; onContentReset?: () => void; onCollaboratorsChange?: (collaborators: Collaborator[]) => void; onAccessRevoked?: () => void; commentsOpen?: boolean; assistantOpen?: boolean; noteTitle?: string; onTitleChange?: (title: string) => void; onCloseAssistant?: () => void; aiContextRef?: React.MutableRefObject<EditorAiContext | null> }) {
    const t = useT();
    const language = useLanguage();
    const dark = useIsDark();
    const { saveNote } = useNotesActions();    const adapter = useAdapter();
    const { user } = useAuth();
    const shared = !!shareToken || (!!initialMeta?.permission && initialMeta.permission !== "owner");
    const [ready, setReady] = useState(false);
    useEffect(() => {
        if (ready && user?.id) recordVisit(user.id, noteId, shared);
    }, [ready, noteId, user?.id, shared]);
    const [syncDelayed, setSyncDelayed] = useState(false);
    const [commentsSidebarEl, setCommentsSidebarEl] = useState<HTMLElement | null>(null);
    const editorRef = useRef<EditorInstance | null>(null);
    const latestContentRef = useRef<string>("");
    const pendingDoc = useRef<EditorInstance["prosemirrorState"]["doc"] | null>(null);
    const composing = useRef<EventTarget | null>(null);
    const snapshot = useCallback(() => {
        if (pendingDoc.current) {
            latestContentRef.current = JSON.stringify(pendingDoc.current.toJSON());
            pendingDoc.current = null;
        }
        return latestContentRef.current;
    }, []);
    const lastSavedRef = useRef<string>("");
    // True once we've finished loading the note's content (IndexedDB + server).
    const contentLoadedRef = useRef(false);
    const folderIdRef = useRef(folderId);
    const folderAssignedRef = useRef(!!initialMeta);
    folderIdRef.current = folderAssignedRef.current ? undefined : folderId;
    const readOnlyRef = useRef(readOnly);
    readOnlyRef.current = readOnly;
    const canCommentRef = useRef(canComment);
    canCommentRef.current = canComment;
    const ownerRef = useRef(isOwner ?? !shared);
    ownerRef.current = isOwner ?? !shared;
    const [saveState, setSaveState] = useState<WriteState>("idle");
    const [work, setWork] = useState<ArtifactFile | null>(null);
    const [artifact, setArtifact] = useState<{ source: string; trigger: HTMLElement } | null>(null);
    const [codeView, setCodeView] = useState<{ source: string; trigger: HTMLElement } | null>(null);
    const [languageTrigger, setLanguageTrigger] = useState<HTMLElement | null>(null);
    const [titleText, setTitleText] = useState(() => columnTitleToText(noteTitle ?? initialMeta?.title));
    const initialTitlePropRef = useRef(noteTitle ?? initialMeta?.title);
    const titleTextRef = useRef(titleText);
    const reducedMotion = useReducedMotion();
    const titleInputRef = useRef<HTMLTextAreaElement>(null);
    const lastSavedTitleRef = useRef(titleText);
    const [focusTick, setFocusTick] = useState(0);
    const autoFocusRef = useRef(false);
    const [initialFocus] = useState(() => document.activeElement);
    const savedTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
    const sessionRef = useRef<string | null>(null);
    const sessionStartingRef = useRef<Promise<string | null> | null>(null);
    const [enqueueSave] = useState(createNoteSaveQueue);
    const savePromiseRef = useRef<Promise<void> | null>(null);
    const sessionIdleTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

    const [showLines, setShowLines] = useState<boolean>(() => {
        try { return localStorage.getItem("kern-show-lines") === "true"; } catch { return false; }
    });
    const [editorFont, setEditorFont] = useState<EditorFont>(() => readNoteEditorStyle(noteId).font);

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

    useEffect(() => {
        const handler = () => {
            const style = readNoteEditorStyle(noteId);
            setEditorFont(style.font);
        };
        window.addEventListener("kern:editor-style-change", handler);
        return () => window.removeEventListener("kern:editor-style-change", handler);
    }, [noteId]);

    const debouncedSyncBaseline = useDebouncedCallback(() => {
        if (!composing.current) lastSavedRef.current = snapshot();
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
        const auth = new EditorThreadStoreAuth(() => userIdRef.current, () => canCommentRef.current, () => ownerRef.current);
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
    const cursors = useMemo(() => createCursorActivity(provider.awareness), [provider]);
    useEffect(() => cursors.listen(), [cursors]);
    const editorSchema = useMemo(() => createEditorSchema(noteId), [noteId]);
    // Use the classic `yjs` + `y-prosemirror` collaboration extension from
    // `@blocknote/core/yjs` (NOT the default `collaboration` option, which targets
    // the optional `@y/*` peer packages we do not install).
    const editor = useCreateBlockNote(withCollaboration({
        dictionary,
        schema: editorSchema,
        resolveFileUrl: async (url: string) => resolveMediaUrl(url, WEB_API_URL),
        isEditable: !readOnlyRef.current,
        pasteHandler: handleNotePaste,
        uploadFile: async (file: File, blockId?: string): Promise<string> => {
            const placeholder = () => {
                if (!blockId || provider.destroyed || !editor.isEditable || readOnlyRef.current) return;
                const block = editor.getBlock(blockId);
                return block?.type === "image" && !block.props.url && block.props.name === file.name ? block : undefined;
            };
            const retry = async () => {
                if (!placeholder()) return;
                const url = await uploadImageFile(file, noteId, shareToken, retry).catch(() => undefined);
                const block = placeholder();
                if (block && url) editor.updateBlock(block, { props: { url } });
            };
            try {
                return await uploadImageFile(file, noteId, shareToken, placeholder() ? retry : undefined);
            } catch (error) {
                if (error instanceof RetryableUploadError || provider.destroyed) throw error;
                const block = blockId ? editor.getBlock(blockId) : undefined;
                const props = block?.props as { url?: string } | undefined;
                if (block && !props?.url && (UNSUPPORTED_FILE_BLOCKS.has(block.type) || placeholder())) editor.removeBlocks([block]);
                throw error;
            }
        },
        extensions: [FindHighlights(), ListSelection(), syntaxHighlighter, CommentsExtension({ threadStore: commentThreadStore, resolveUsers: userStore, schema: commentSchema }), CommentMarkers(), ChangeHighlights(), commentOnlySync(() => readOnlyRef.current && canCommentRef.current), ...(AI_ENABLED ? [NoteReview()] : [])],
        collaboration: {
            fragment: ydoc.getXmlFragment("default"),
            provider: { awareness: provider.awareness },
            user: { name: userName, color: userColor, id: user?.id || "anon" },
            showCursorLabels: "always",
            renderCursor: (remote: { id?: string; name?: string; color?: string }) => {
                const el = renderCollabCursor(remote);
                if (remote?.id) cursors.register(remote.id, el);
                return el;
            },
        } as any,
    }) as any, [noteId, ydoc, language]) as EditorInstance;

    useLayoutEffect(() => {
        const el = titleInputRef.current;
        if (!el) return;
        let width = el.clientWidth;
        const resize = () => {
            el.style.height = "auto";
            el.style.height = el.scrollHeight + "px";
        };
        resize();
        const observer = new ResizeObserver(() => {
            if (width === el.clientWidth) return;
            width = el.clientWidth;
            resize();
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, [titleText, ready]);

    const slashItems = useMemo(() => {
        const format = slashFormats(editor);
        const items = getDefaultReactSlashMenuItems(editor).flatMap(item => {
            const key = (item as { key?: string }).key ?? "";
            if (UNSUPPORTED_FILE_BLOCKS.has(key)) return [];
            const badge = isMac ? item.badge?.replace(/^⌘-Alt-/, "⌥⌘").replace(/^⌘-Shift-/, "⇧⌘").toUpperCase() : item.badge;
            const group = key === "quote" ? editor.dictionary.slash_menu.paragraph.group
                : ["divider", "table", "emoji"].includes(key) ? editor.dictionary.slash_menu.image.group : item.group;
            const aliases = [...(item.aliases ?? []), ...(slashAliases[key] ?? [])];
            return [{ ...item, aliases, group, badge, onItemClick: () => {
                if (!format(key)) item.onItemClick();
            } }];
        });
        return async (query: string) => {
            const result = filterSuggestionItems(items, query.replace(/['’]/g, ""));
            return composing.current && !result.length ? items : result;
        };
    }, [editor]);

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

    const writeLatest = useCallback(async () => {
        if (composing.current || !user || shared || readOnlyRef.current || saveGuardRef?.current || provider.reset) return;
        const content = snapshot();
        if (!content) return;
        const title = textToColumnTitle(titleTextRef.current);
        if (!contentLoadedRef.current && !normalizeNoteTitle(titleTextRef.current) && !content.trim()) return;
        if (content === lastSavedRef.current && title === lastSavedTitleRef.current) return;

        clearTimeout(savedTimerRef.current);
        setSaveState("saving");
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                await ensureSession();
                await saveNote(noteId, title, content, folderIdRef.current);
                // Later saves must not undo a move to another folder.
                folderAssignedRef.current = true;
                folderIdRef.current = undefined;
                lastSavedRef.current = content;
                lastSavedTitleRef.current = title;
                clearTimeout(savedTimerRef.current);
                setSaveState("saved");
                savedTimerRef.current = setTimeout(() => setSaveState("idle"), 3000);
                scheduleSessionIdle();
                return;
            } catch (e) {
                const unauthorized = e instanceof Error && "status" in e && e.status === 401;
                if (unauthorized || attempt === 2 || provider.reset || saveGuardRef?.current) {
                    setSaveState("error");
                    throw e;
                }
                setSaveState("retrying");
                await wait(attempt === 0 ? 1000 : 3000);
                if (provider.reset || saveGuardRef?.current) throw e;
            }
        }
    }, [ensureSession, noteId, saveNote, scheduleSessionIdle, shared, user, provider, saveGuardRef, snapshot]);

    const saveNow = useCallback(() => {
        const run = enqueueSave(writeLatest);
        let tracked: Promise<void>;
        tracked = run.finally(() => {
            if (savePromiseRef.current === tracked) savePromiseRef.current = null;
        });
        savePromiseRef.current = tracked;
        return tracked;
    }, [enqueueSave, writeLatest]);

    const debouncedSave = useDebouncedCallback(() => {
        saveNow().catch((e) => console.error("Save failed:", e));
    }, 500);

    function finishInput(target: EventTarget) {
        if (composing.current !== target) return;
        composing.current = null;
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) applyLocalTitle(target.value);
        provider.endComposition();
        if (target instanceof HTMLElement && target.closest(".bn-editor")) {
            yUndoPluginKey.getState(editor.prosemirrorState)?.undoManager.stopCapturing();
        }
        debouncedSave();
    }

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
        pendingDoc.current = null;
        latestContentRef.current = initial;
        lastSavedRef.current = initial;

        const unsubscribe = editor.onChange((_ed, context) => {
            // ProseMirror documents are immutable. Serialize once at a save boundary.
            pendingDoc.current = context.tr.doc;
            const isRemote = Boolean(context?.tr?.getMeta(ySyncPluginKey)?.isChangeOrigin);
            if (isRemote) {
                if (contentLoadedRef.current && !context.tr.getMeta(ySyncPluginKey)?.isUndoRedoOperation) animateRemoteBlocks(_ed, context.tr);
                debouncedSyncBaseline();
                return;
            }
            debouncedSyncBaseline.cancel();
            if (!readOnlyRef.current) {
                if (!composing.current) debouncedSave();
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
            if (composing.current) return;
            const content = snapshot();
            const title = textToColumnTitle(titleTextRef.current);
            if (content && (content !== lastSavedRef.current || title !== lastSavedTitleRef.current)) {
                try { navigator.sendBeacon(apiUrl("/api/notes"), new Blob([JSON.stringify({ id: noteId, title, content, fromEditor: true })], { type: "application/json" })); } catch {}
            }
        };
        window.addEventListener("beforeunload", onBeforeUnload);
        return () => window.removeEventListener("beforeunload", onBeforeUnload);
    }, [noteId, shared, saveGuardRef, snapshot]);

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
        if (document.activeElement === document.body || document.activeElement === initialFocus) titleInputRef.current?.focus();
    }, [ready, focusTick, shareToken, initialFocus]);

    // Clicking blank space in the editor canvas focuses the nearest body block.
    const handleCanvasMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        if (readOnlyRef.current) return;
        const target = e.target as HTMLElement | null;
        if (!target || !e.currentTarget.contains(target)) return;
        if (target.closest(".ProseMirror") || target === titleInputRef.current) return;
        if (target.closest("a, button, input, textarea, [contenteditable='true'], [role='button']")) return;
        const ed = editorRef.current;
        if (!ed) return;
        const view = ed.prosemirrorView;
        const rect = view.dom.getBoundingClientRect();
        const hit = view.posAtCoords({
            left: Math.max(rect.left + 1, Math.min(rect.right - 1, e.clientX)),
            top: Math.max(rect.top + 1, Math.min(rect.bottom - 1, e.clientY)),
        });
        e.preventDefault();
        try {
            const { doc, tr } = view.state;
            const selection = e.clientY < rect.top ? Selection.atStart(doc)
                : !hit || e.clientY >= rect.bottom ? Selection.atEnd(doc)
                : Selection.near(doc.resolve(hit.pos));
            view.dispatch(tr.setSelection(selection));
            view.focus();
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
        setReady(false);
        setSyncDelayed(false);

        const timeout = setTimeout(() => setSyncDelayed(true), 8000);
        const persistenceReady = provider.persistence
            ? provider.persistence.whenSynced
            : Promise.resolve();

        if (shared) {
            provider.whenSynced.then(() => {
                if (cancelled) return;
                clearTimeout(timeout);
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

        Promise.all([persistenceReady, provider.whenSynced]).then(() => {
            clearTimeout(timeout);
            if (!cancelled) {
                contentLoadedRef.current = true;
                setReady(true);
            }
        });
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
                pendingDoc.current = null;
                latestContentRef.current = content;
                lastSavedRef.current = content;
            }
        });

        return () => { cancelled = true; };
    }, [noteId, ydoc, provider, shared, ensureStarterDoc, migrateLegacyTitle, onTitleChange]);

    useEffect(() => {
        if (user) provider.connect();
    }, [user, provider]);

    // A page kept in the back/forward cache would otherwise linger as an online collaborator.
    useEffect(() => {
        let saved: Record<string, unknown> | null = null;
        const hide = () => {
            saved = provider.awareness.getLocalState();
            if (saved) provider.awareness.setLocalState(null);
        };
        const show = () => {
            if (saved && !provider.awareness.getLocalState()) provider.awareness.setLocalState(saved);
            saved = null;
        };
        window.addEventListener("pagehide", hide);
        window.addEventListener("pageshow", show);
        return () => {
            window.removeEventListener("pagehide", hide);
            window.removeEventListener("pageshow", show);
        };
    }, [provider]);

    const saveNowRef = useRef(saveNow);
    saveNowRef.current = saveNow;

    useEffect(() => registerNoteFlusher(noteId, async () => {
        if (composing.current) throw Object.assign(new Error("Composition in progress"), { status: 409 });
        debouncedSave.cancel();
        if (canCommentRef.current) await provider.flush();
        await savePromiseRef.current;
        await saveNowRef.current();
    }, () => !composing.current && editorRef.current ? safeDocString(editorRef.current) : ""), [noteId, debouncedSave, provider]);

    const retrySave = useCallback(() => {
        if (readOnlyRef.current || provider.reset || provider.revoked) return;
        debouncedSave.cancel();
        provider.connect();
        if (!provider.synced) {
            void saveNowRef.current().catch(() => setSaveState("error"));
            return;
        }
        clearTimeout(savedTimerRef.current);
        setSaveState("saving");
        void saveNowRef.current().then(() => provider.flush()).then(() => {
            clearTimeout(savedTimerRef.current);
            setSaveState("saved");
            savedTimerRef.current = setTimeout(() => setSaveState("idle"), 3000);
        }).catch(() => setSaveState("error"));
    }, [provider, debouncedSave]);

    useEffect(() => {
        if (!user) return;
        const resume = () => {
            provider.connect();
            void saveNowRef.current().catch(() => setSaveState("error"));
        };
        window.addEventListener("online", resume);
        return () => window.removeEventListener("online", resume);
    }, [provider, user]);

    useHotkeys([{ key: "mod+s", allowInInput: true, handler: retrySave }]);

    useEffect(() => () => {
        if (saveGuardRef?.current) {
            debouncedSave.cancel();
            saveGuardRef.current = false;
        } else {
            stopTyping();
            debouncedSave.flush();
            const savePromise = latestContentRef.current ? saveNowRef.current() : Promise.resolve();
            void savePromise.finally(() => finalizeSession("unmount")).catch(() => console.error("Could not finalize note on close"));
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

    const openThreadCount = useRef(0);
    useLayoutEffect(() => () => {
        if (!shared && user?.id && contentLoadedRef.current && !saveGuardRef?.current) {
            recordBookDetails(coverKey(user.id, noteId), editor.prosemirrorState.doc.content.size, openThreadCount.current);
        }
    }, [editor, noteId, shared, user?.id, saveGuardRef]);

    useEffect(() => {
        if (!onCommentCountChange) return;
        const report = (threads: Map<string, ThreadData>) => {
            let open = 0;
            for (const thread of threads.values()) if (!thread.resolved && !thread.deletedAt) open++;
            openThreadCount.current = open;
            onCommentCountChange(open);
        };
        report(commentThreadStore.getThreads());
        return commentThreadStore.subscribe(report);
    }, [commentThreadStore, onCommentCountChange]);

    useEffect(() => {
        if (!canComment) return;
        let cancelled = false;
        let loadedAt = 0;
        const load = () => {
            if (Date.now() - loadedAt < 15_000) return;
            loadedAt = Date.now();
            adapter.notePeople(noteId, shareToken).then((people) => {
                if (cancelled) return;
                setMentionPeople(people.filter((p) => p.id !== userIdRef.current).map((p) => ({
                    id: p.id, image: p.image,
                    name: collabDisplayName({ id: p.id, name: p.name ?? undefined }, t("editor.anonymous")),
                })), load);
            }).catch(() => { loadedAt = 0; });
        };
        setMentionPeople([], load);
        load();
        const refresh = () => { loadedAt = 0; load(); };
        window.addEventListener("kern:shares-changed", refresh);
        return () => {
            cancelled = true;
            window.removeEventListener("kern:shares-changed", refresh);
            setMentionPeople([]);
        };
    }, [adapter, noteId, shareToken, canComment, t]);

    useEffect(() => {
        const jump = (event: Event) => {
            const id = (event as CustomEvent<string>).detail;
            if (cursors.find(id)) return;
            const person = collaborators.find((c) => c.id === id);
            if (person) toast(t("collab.noCursor", { name: person.name }));
        };
        window.addEventListener("kern:jump-to-collaborator", jump);
        return () => window.removeEventListener("kern:jump-to-collaborator", jump);
    }, [cursors, collaborators, t]);

    const focusedThreadRef = useRef<string | null>(null);
    useEffect(() => {
        if (!ready || !focusThread || focusedThreadRef.current === focusThread) return;
        let tries = 0;
        const timer = window.setInterval(() => {
            const thread = commentThreadStore.getThreads().get(focusThread);
            if (thread && focusComment(editor, focusThread, !thread.resolved)) {
                focusedThreadRef.current = focusThread;
                document.querySelector(`[data-thread="${CSS.escape(focusThread)}"]`)?.scrollIntoView({ block: "nearest" });
                window.clearInterval(timer);
            } else if (++tries > 30) window.clearInterval(timer);
        }, 100);
        return () => window.clearInterval(timer);
    }, [ready, focusThread, editor, commentThreadStore]);

    useEffect(() => {
        if (!ready) return;
        const frame = requestAnimationFrame(() => highlightChanges(editor, changedBlocks ?? []));
        return () => cancelAnimationFrame(frame);
    }, [ready, changedBlocks, editor]);

    const showSharedPaper = initialMeta?.kind === "artifact" || (!!shareToken && readOnly && !canComment);
    useLayoutEffect(() => {
        if (!ready || !showSharedPaper) return;
        const refresh = () => {
            const blocks = editor.document;
            const first = blocks[0];
            const format = first?.type === "codeBlock" ? formats.find(value => value === first.props.language) : null;
            if (!first || first.type !== "codeBlock" || !format || (initialMeta?.kind !== "artifact" && format !== "html") || first.children.length ||
                blocks.slice(1).some(block => block.type !== "paragraph" || block.content.length || block.children.length)) {
                setWork(null);
                return;
            }
            const source = first.content.map(part => part.type === "text" ? part.text : "").join("");
            setWork(previous => previous?.format === format && previous.source === source ? previous : { format, source });
        };
        refresh();
        return editor.onChange(refresh);
    }, [editor, ready, showSharedPaper, initialMeta?.kind]);
    const isArtifact = initialMeta?.kind === "artifact";
    const paperVisible = isArtifact || (showSharedPaper && work !== null);

    useLayoutEffect(() => {
        if (!ready || !user?.id || shared || focusThread || changedBlocks?.length) return;
        const viewport = editor.prosemirrorView.dom.closest<HTMLElement>("[data-workspace-scroll]");
        if (!viewport) return;
        const key = "lutra:reading:" + user.id + ":" + noteId;
        let frame = 0;
        try {
            const saved = Number(sessionStorage.getItem(key));
            frame = requestAnimationFrame(() => {
                frame = 0;
                viewport.scrollTop = Number.isFinite(saved) ? saved : 0;
            });
        } catch { return; }
        const remember = () => {
            if (frame) return;
            try { sessionStorage.setItem(key, String(viewport.scrollTop)); } catch { /* Storage disabled */ }
        };
        window.addEventListener("pagehide", remember);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener("pagehide", remember);
            remember();
        };
    }, [ready, user?.id, shared, editor, noteId, focusThread, changedBlocks?.length]);

    const loading = !ready && !syncDelayed;
    useLayoutEffect(() => {
        onLoadingChange(loading);
    }, [loading, onLoadingChange]);

    if (!ready) {
        if (loading) return null;
        return (
            <div className="flex items-center justify-center min-h-[500px] text-[var(--color-ink-muted)] text-[13px]">
                <div role="alert" className="space-y-3 text-center">
                    <p>{t("editor.note.loadFailed")}</p>
                    <button className="ui-btn ui-btn-secondary" onClick={() => window.location.reload()}>{t("common.retry")}</button>
                </div>
            </div>
        );
    }

    return (
        <div
            className={paperVisible ? `relative mx-auto flex w-full flex-1 flex-col ${isArtifact ? "" : "p-2 sm:p-3"}` : "relative mx-auto w-full"}
            data-font={editorFont}
            onCompositionStartCapture={event => {
                const target = event.target;
                if (!(target instanceof HTMLElement) || !(target.closest(".bn-editor") || target.hasAttribute("data-note-title"))) return;
                composing.current = target;
                debouncedSave.cancel();
                debouncedSyncBaseline.cancel();
                if (target.closest(".bn-editor")) yUndoPluginKey.getState(editor.prosemirrorState)?.undoManager.stopCapturing();
                provider.beginComposition();
            }}
            onCompositionEndCapture={event => {
                const target = event.target;
                queueMicrotask(() => finishInput(target));
            }}
            onBlurCapture={event => finishInput(event.target)}
        >
            {!paperVisible && <EditorFind editor={editor} readOnly={readOnly} />}
            <ArtifactPreview artifact={artifact} title={titleText} onClose={() => setArtifact(null)} />
            {codeView && <CodeReader {...codeView} onClose={() => setCodeView(null)} />}
            {languageTrigger && <CodeLanguagePicker trigger={languageTrigger} onClose={() => setLanguageTrigger(null)} />}
            {paperVisible && titleSlot && !readOnly && createPortal(
                <input data-note-title value={titleText} aria-label={t("editor.titleLabel")} placeholder={t("common.untitled")}
                    className="max-w-full bg-transparent" size={Math.max(6, Math.min(32, titleText.length + 2))}
                    onChange={event => composing.current ? setTitleText(event.target.value) : applyLocalTitle(event.target.value)}
                    onKeyDown={event => {
                        if (event.key === "Enter" && !isImeComposing(event)) event.currentTarget.blur();
                    }}
                    onBlur={() => {
                        const clean = normalizeNoteTitle(titleTextRef.current);
                        if (clean !== titleTextRef.current) applyLocalTitle(clean);
                        saveNow().catch(e => console.error("Save failed:", e));
                    }} />, titleSlot)}
            <div className={paperVisible ? "flex flex-1 flex-col gap-3 md:flex-row" : "flex flex-col items-start gap-3 md:flex-row"}>
                {paperVisible && (
                    <div className={`relative min-h-48 min-w-0 flex-1 overflow-hidden bg-white ${isArtifact ? "" : "rounded-2xl"}`}>
                        <div className="absolute inset-0">
                            {work && (isArtifact
                                ? <ArtifactViewer file={work} shared={!!shareToken} title={titleText || t("editor.htmlPreview")} />
                                : <ArtifactPaper title={titleText || t("editor.htmlPreview")} source={work.source} />)}
                        </div>
                    </div>
                )}
                <div
                    onClickCapture={event => {
                        const trigger = event.target instanceof Element && event.target.closest<HTMLElement>("[data-artifact-preview], [data-code-view], [data-code-language]");
                        if (!trigger) return;
                        if (trigger.hasAttribute("data-code-language")) {
                            if (!readOnly) setLanguageTrigger(trigger);
                            return;
                        }
                        const source = trigger.closest('[data-content-type="codeBlock"]')?.querySelector("pre")?.textContent;
                        if (source != null) {
                            if (trigger.hasAttribute("data-code-view")) setCodeView({ source, trigger });
                            else setArtifact({ source, trigger });
                        }
                    }}
                    onMouseDown={handleCanvasMouseDown}
                    className={paperVisible ? "hidden" : `note-canvas relative min-h-[500px] w-full md:flex-1 min-w-0 mx-auto ${readOnly ? "" : "cursor-text"}`}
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
                                data-note-title
                                ref={titleInputRef}
                                value={titleText}
                                rows={1}
                                readOnly={readOnly}
                                aria-label={t("editor.titleLabel")}
                                placeholder={t("editor.titlePlaceholder")}
                                onChange={e => composing.current ? setTitleText(e.target.value) : applyLocalTitle(e.target.value)}
                                onBlur={() => {
                                    const clean = normalizeNoteTitle(titleTextRef.current);
                                    if (clean !== titleTextRef.current) applyLocalTitle(clean);
                                    saveNow().catch((e) => console.error("Save failed:", e));
                                }}
                                onKeyDown={(e) => {
                                    if (isImeComposing(e)) return;
                                    const input = e.currentTarget;
                                    const downAtEnd = e.key === "ArrowDown" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey
                                        && input.selectionStart === input.value.length;
                                    if (e.key === "Enter" || downAtEnd) {
                                        e.preventDefault();
                                        const view = editor.prosemirrorView;
                                        view.dispatch(view.state.tr.setSelection(Selection.atStart(view.state.doc)));
                                        view.focus();
                                    } else if (e.key === "Escape") {
                                        e.preventDefault();
                                        e.currentTarget.blur();
                                    }
                                }}
                                className="kern-note-title-input"
                            />
                        </div>
                        <div onKeyDownCapture={e => {
                            if (e.key === "Tab" && !e.defaultPrevented && !e.altKey && !e.ctrlKey && !e.metaKey && !isImeComposing(e)
                                && handleBlockTab(editor, e.shiftKey)) {
                                e.preventDefault();
                                e.stopPropagation();
                            }
                        }} onKeyDown={(e) => {
                            if (e.defaultPrevented || e.key !== "ArrowUp" || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey
                                || isImeComposing(e)) return;
                            const view = editor.prosemirrorView;
                            const input = titleInputRef.current;
                            if (!input || !view.hasFocus() || !view.state.selection.eq(Selection.atStart(view.state.doc))) return;
                            e.preventDefault();
                            input.focus();
                            input.setSelectionRange(input.value.length, input.value.length);
                        }} className={`kern-bn-body motion-safe:starting:opacity-75 motion-safe:transition-opacity duration-150 ease-(--ease-ui) ${showLines ? "editor-ruled-bg" : ""}`}>
                        <BlockNoteView
                            editor={editor}
                            theme={dark ? "dark" : "light"}
                            editable={!readOnly}
                            comments={false}
                            formattingToolbar={false}
                            linkToolbar={false}
                            sideMenu={false}
                            slashMenu={false}
                            className={`kern-blocknote ${readOnly ? "kern-readonly select-text" : ""} ${canComment ? "" : "kern-no-comment"}`}
                        >
                            <FormattingToolbarController formattingToolbar={SelectionToolbar} floatingUIOptions={reducedMotion ? instantToolbar : toolbarMotion} />
                            {!readOnly && <BlockPreview editor={editor} />}
                            <LinkToolbarController floatingUIOptions={reducedMotion ? instantMotion : menuMotion} />
                            <SideMenuController floatingUIOptions={reducedMotion ? instantMotion : handleMotion} />
                            {["/", "／"].map(trigger => <SuggestionMenuController key={trigger}
                                floatingUIOptions={reducedMotion ? instantMotion : menuMotion}
                                triggerCharacter={trigger}
                                getItems={slashItems}
                                shouldOpen={({ selection: { $from } }) => !$from.parent.type.isInGroup("tableContent")
                                    && !$from.parent.type.spec.code && (trigger === "/" || !$from.parent.content.size)}
                            />)}
                            <CommentPopovers />
                            {readOnly && canComment && <CommentSelectionButton />}
                            {commentsSidebarEl && (
                                <RenderInPortalElement target={commentsSidebarEl}>
                                    <CommentsSidebarPanel focusThread={focusThread} />
                                </RenderInPortalElement>
                            )}
                        </BlockNoteView>
                        </div>
                    </div>

                    <div className="pointer-events-none fixed right-4 bottom-3 z-10 flex cursor-default items-center gap-0.5 sm:right-6 sm:bottom-4" onMouseDown={(e) => e.stopPropagation()}>
                        {!readOnly && !shareToken && <SaveIndicator saveState={saveState} provider={provider} retry={retrySave} />}
                        <WordCount editor={editor} />
                    </div>
                </div>

                <AnimatePresence initial={false}>
                    {commentsOpen && (
                        <motion.aside
                            key="comments"
                            initial={reducedMotion ? false : { opacity: 0, x: 16 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: 8, transition: { duration: reducedMotion ? 0 : 0.14 } }}
                            transition={{ ...enter, duration: reducedMotion ? 0 : 0.24 }}
                            ref={setCommentsSidebarEl}
                            aria-label={t("editor.comments.title")}
                            className="sticky bottom-2 z-10 max-h-[38dvh] w-full shrink-0 overflow-y-auto overflow-x-hidden rounded-[10px] border border-[var(--color-border-warm)] bg-[var(--color-card)] shadow-card md:bottom-auto md:top-14 md:my-3 md:mr-3 md:max-h-[calc(100dvh-5.5rem)] md:w-[300px]"
                        />
                    )}
                </AnimatePresence>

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
                                active={assistantOpen}
                            />
                        </Suspense>
                    </div>
                )}
            </div>
        </div>
    );
}

export const Editor = memo(EditorComponent);
