import { type KeyboardEvent, type ReactNode, useState, useEffect, useCallback, useId, useRef, useMemo } from "react";
import { Dialog } from "radix-ui";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useNavigate } from "react-router";
import {
    X, Copy, Check, Link2, Trash2, Globe, ChevronDown, ChevronRight, UserRoundPlus,
    FileDown, FileText, Printer, Image as ImageIcon, FileType, Mail, Files, MoreHorizontal, Loader2, ArrowUpRight, RefreshCw, Clock,
} from "lucide-react";
import { LinkAccess } from "./link-access";
import { toast } from "sonner";
import { useAdapter } from "@/context/adapter-context";
import { useNotes } from "@/context/notes-context";
import { useAuth } from "@/context/auth-context";
import { flushNote, readOpenNoteContent } from "@/lib/note-flush";
import { renderContentHtml } from "@/lib/content-html";
import { artifactSource } from "@/lib/artifact";
import { ArtifactPaper } from "./artifact-preview";
import { paperColors, readNoteEditorStyle, wallpaperImage } from "@/lib/editor-style";
import { isDefaultNoteTitle, isEmptyDoc } from "@/lib/note-preview";
import {
    buildMarkdown, noteContentToPlainText, buildExportHtml,
    exportNoteImage, exportNotePdf, printNote, exportNoteWord, exportNoteMarkdown,
} from "@/lib/note-export";
import type { Share, Profile, AccessLevel, AccessRequest, ResolvedUser } from "@/lib/adapter";
import { validAccountEmail } from "@/lib/account-profile";
import { popover, dialogPanel, backdrop, collapse, enter } from "@/lib/motion";
import { useLanguage, useT } from "@/i18n";
import { formatClockTime, formatShortDate } from "@/lib/date-utils";
import { Select } from "./select";
import { CollaboratorAvatar, PersonAvatar, type Collaborator } from "./collaborator-avatar";

function PublishPreview({ noteId, title, content, snippet, kind }: { noteId: string; title: string; content?: string; snippet?: string; kind?: "artifact" | "note" }) {
    const adapter = useAdapter();
    const [style] = useState(() => readNoteEditorStyle(noteId));
    const [snapshot, setSnapshot] = useState(() => ({ content: readOpenNoteContent(noteId) || content, kind }));
    const artifact = (kind ?? snapshot.kind) === "artifact";
    const html = useMemo(() => snapshot.content && (artifact ? artifactSource(snapshot.content) : previewHtml(snapshot.content)), [snapshot.content, artifact]);

    useEffect(() => {
        if (snapshot.content && (kind || snapshot.kind)) return;
        let active = true;
        adapter.getNote(noteId).then(note => {
            if (active && note) setSnapshot({ content: snapshot.content || note.content, kind: note.kind });
        }).catch(() => {});
        return () => { active = false; };
    }, [adapter, noteId, kind, snapshot.content, snapshot.kind]);

    return (
        <div aria-hidden inert className="publish-preview" data-wallpaper={style.wallpaper} style={{ ...paperColors(style), backgroundImage: wallpaperImage(style.wallpaper) }}>
            <article data-font={style.font}>
                <header>{title}</header>
                {artifact ? html && <ArtifactPaper title={title} source={html} /> :
                    html ? <div dangerouslySetInnerHTML={{ __html: html }} /> : <p>{snippet}</p>}
            </article>
        </div>
    );
}

function previewHtml(content: string) {
    return renderContentHtml(content, {
        maxBlocks: 14,
        transformImageSrc: src => src.startsWith("/api/media/") ? src : "#",
    });
}

type Tab = "share" | "publish" | "export";
type AccessMode = Share["permission"];
const EXPIRIES = [
    ["never", null, "collab.expiryNever"],
    ["hour", 3600, "collab.expiryHour"],
    ["day", 86_400, "collab.expiryDay"],
    ["week", 7 * 86_400, "collab.expiryWeek"],
    ["month", 30 * 86_400, "collab.expiryMonth"],
] as const;
type Expiry = (typeof EXPIRIES)[number][0] | "current";
const levelOf = (value: string): AccessLevel => value === "edit" || value === "comment" ? value : "view";

function isLinkShare(s: Share) {
    return !!s.token && !s.shared_with_email && !s.shared_with_id;
}

const expirySeconds = (value: Expiry) => EXPIRIES.find(([key]) => key === value)?.[1] ?? null;

const shareUrl = (token: string) => new URL("/shared/" + token, window.location.origin).href;

async function copyText(text: string) {
    try {
        await navigator.clipboard.writeText(text);
    } catch {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.cssText = "position:fixed;left:-9999px;top:0;";
        (document.querySelector("[data-share-panel]") ?? document.body).appendChild(ta);
        const previous = document.activeElement;
        try {
            ta.select();
            if (!document.execCommand("copy")) throw new Error("Copy unavailable");
        } finally {
            ta.remove();
            if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
        }
    }
}

function ShareReveal({ children }: { children: ReactNode }) {
    const reduced = useReducedMotion();
    return (
        <motion.div className="overflow-hidden shrink-0" variants={reduced ? undefined : collapse}
            initial="hidden" animate="show"
            exit={reduced ? undefined : { height: 0, opacity: 0, transition: { duration: 0.2, ease: "easeInOut" } }}>
            {children}
        </motion.div>
    );
}

function SharePanel({ onClose, onDismissNotice, centered = false, children }: {
    centered?: boolean;
    onClose: () => void;
    onDismissNotice: () => boolean;
    children: ReactNode;
}) {
    const reduced = useReducedMotion();
    const [trigger] = useState(() => document.activeElement);
    const [compact] = useState(() => window.matchMedia("(max-width: 639px)").matches);
    return (
        <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
            <Dialog.Portal>
                <Dialog.Overlay asChild>
                    <motion.div className={`fixed inset-0 z-50 bg-black/25 ${centered ? "" : "sm:bg-transparent"}`}
                        variants={reduced ? undefined : backdrop} initial="hidden" animate="show" exit="exit" />
                </Dialog.Overlay>
                <Dialog.Content asChild aria-describedby={undefined}
                    onEscapeKeyDown={event => {
                        if (onDismissNotice()) event.preventDefault();
                    }}
                    onCloseAutoFocus={event => {
                        if (trigger instanceof HTMLElement && trigger.isConnected) {
                            event.preventDefault();
                            trigger.focus({ preventScroll: true });
                        }
                    }}>
                    <motion.div data-share-panel={centered ? "folder" : "document"}
                        variants={reduced ? undefined : compact || centered ? dialogPanel : popover}
                        initial="hidden" animate="show" exit="exit"
                        className={`fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col overflow-hidden rounded-t-2xl border border-line bg-[var(--color-card)] pb-[env(safe-area-inset-bottom)] text-[13px] text-[var(--color-ink)] shadow-[var(--shadow-floating)] outline-none [&_:is(button,a):focus-visible]:outline-2 [&_:is(button,a):focus-visible]:-outline-offset-2 [&_:is(button,a):focus-visible]:outline-[var(--color-accent)] sm:max-h-[calc(100dvh-4rem)] sm:w-[22.5rem] sm:rounded-[12px] sm:pb-0 ${centered ? "sm:inset-x-0 sm:top-[14dvh] sm:bottom-auto sm:mx-auto sm:max-h-[72dvh]" : "sm:inset-auto sm:right-5 sm:top-14 sm:origin-top-right"}`}
                    >
                        {children}
                    </motion.div>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

export function ShareDialog({ noteId, onClose, initialTab = "share", documentTitle, showDocumentTitle = false, collaborators = [] }: {
    showDocumentTitle?: boolean;
    noteId: string;
    onClose: () => void;
    initialTab?: Tab;
    documentTitle?: string;
    collaborators?: Collaborator[];
}) {
    const t = useT();
    const language = useLanguage();
    const tabsId = useId();
    const adapter = useAdapter();
    const navigate = useNavigate();
    const reduced = useReducedMotion();
    const timer = useRef<number | undefined>(undefined);
    const { notes, patchNote, createNote, saveNote } = useNotes();
    const { user } = useAuth();
    const note = notes.find((n) => n.id === noteId);

    const body = useRef<HTMLDivElement>(null);
    const [{ tab, fromHeight }, setTab] = useState<{ tab: Tab; fromHeight?: number }>({ tab: initialTab });

    // Share tab state
    const [shares, setShares] = useState<Share[]>([]);
    const [shareStatus, setShareStatus] = useState<"loading" | "ready" | "error">("loading");
    const [email, setEmail] = useState("");
    const [emailPermission, setEmailPermission] = useState<AccessLevel>("view");
    const isFolder = noteId.startsWith("folder:");
    const [recent, setRecent] = useState<ResolvedUser[]>([]);
    const [picked, setPicked] = useState<ResolvedUser | null>(null);
    const [requests, setRequests] = useState<AccessRequest[]>([]);
    const [newExpiry, setNewExpiry] = useState<Expiry>("never");
    const inviteButton = useRef<HTMLButtonElement>(null);
    const [pending, setPending] = useState<"invite" | "access" | "person" | "revoke" | "copy">();
    const [confirm, setConfirm] = useState<Share>();
    const [inviteError, setInviteError] = useState("");
    const [manual, setManual] = useState("");
    const copyRequest = useRef(0);
    const [copied, setCopied] = useState<string | null>(null);

    // Publish tab state
    const [profile, setProfile] = useState<Profile | null>(null);
    const [profileFailed, setProfileFailed] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [unpublishConfirm, setUnpublishConfirm] = useState(false);

    // Export tab state
    const [exportBusy, setExportBusy] = useState<string | null>(null);
    const [showAdvanced, setShowAdvanced] = useState(false);


    const linkShares = shares.filter(isLinkShare);
    const userShares = shares.filter((s) => s.shared_with_email || s.shared_with_id);
    const isPublished = !!note?.published;
    const isAnonymous = !!user?.isAnonymous;
    const publicUrl = profile?.username ? adapter.getPublicPageUrl(profile.username, noteId) : null;

    const refreshShares = useCallback(async () => {
        try {
            const [list, waiting] = await Promise.all([adapter.listShares(noteId), adapter.accessRequestsFor(noteId).catch(() => [])]);
            setShares(list);
            setRequests(waiting);
            setShareStatus("ready");
        } catch {
            setShares([]);
            setShareStatus("error");
        }
    }, [adapter, noteId]);

    useEffect(() => {
        if (shareStatus === "loading") void refreshShares();
    }, [refreshShares, shareStatus]);

    useEffect(() => () => window.clearTimeout(timer.current), []);

    useEffect(() => {
        let active = true;
        adapter.recentCollaborators().then((people) => { if (active) setRecent(people); }).catch(() => {});
        const onNotice = () => { adapter.accessRequestsFor(noteId).then((waiting) => { if (active) setRequests(waiting); }).catch(() => {}); };
        window.addEventListener("kern:notifications", onNotice);
        return () => { active = false; window.removeEventListener("kern:notifications", onNotice); };
    }, [adapter, noteId]);

    useEffect(() => {
        if (tab === "publish" && !profile && !profileFailed) {
            adapter.getProfile().then(setProfile).catch(() => setProfileFailed(true));
        }
    }, [tab, profile, profileFailed, adapter]);

    const flashCopied = (key: string) => {
        window.clearTimeout(timer.current);
        setManual("");
        setCopied(key);
        timer.current = window.setTimeout(() => setCopied(null), 2000);
    };

    const copyUrl = async (url: string, key: string) => {
        const request = ++copyRequest.current;
        setCopied(null);
        setManual("");
        try {
            await copyText(url);
            if (request === copyRequest.current) flashCopied(key);
        } catch {
            if (request === copyRequest.current) setManual(url);
        }
    };

    const changeShares = async (key: NonNullable<typeof pending>, action: () => Promise<void>) => {
        if (pending) return;
        copyRequest.current++;
        setPending(key);
        setCopied(null);
        setManual("");
        try {
            await action();
            setConfirm(undefined);
        } catch (error) {
            if (key === "invite" && error instanceof Error && "status" in error && error.status === 404) {
                setInviteError(t("share.accountMissing"));
            } else {
                toast.error(t(key === "revoke" ? "errors.adapter.deleteShare" : "errors.adapter.createShare"));
            }
        } finally {
            await refreshShares();
            setPending(undefined);
        }
    };

    const handleInvite = () => {
        const recipient = email.trim();
        if ((!recipient && !picked) || pending) return;
        if (!picked && !validAccountEmail(recipient)) {
            setInviteError(t("share.invalidRecipient"));
            return;
        }
        setInviteError("");
        void changeShares("invite", async () => {
            await flushNote(noteId);
            await adapter.createShare(noteId, picked ? { userId: picked.id, permission: emailPermission } : { email: recipient, permission: emailPermission });
            setEmail("");
            setPicked(null);
            toast.success(t("share.invited"), { id: "share-invited", position: "top-center" });
        });
    };

    const handleChangeAccess = (mode: AccessMode, link?: Share) => changeShares("access", async () => {
        if (link) {
            await adapter.changeLinkPermission(link.id, mode);
        } else {
            await flushNote(noteId);
            await adapter.createShare(noteId, { permission: mode, expiresIn: expirySeconds(newExpiry) });
        }
    });

    const handleCopyLink = (link?: Share) => {
        if (link?.token) return copyUrl(shareUrl(link.token), link.id);
        return changeShares("copy", async () => {
            await flushNote(noteId);
            const created = await adapter.createShare(noteId, { permission: "collab", expiresIn: expirySeconds(newExpiry) });
            await copyUrl(shareUrl(created.shareToken), created.id);
        });
    };

    // --- Publish actions ---

    const handlePublish = async () => {
        if (publishing) return;
        if (isAnonymous) {
            toast.error(t("share.publish.needAccount"));
            return;
        }
        setPublishing(true);
        try {
            await flushNote(noteId);
            await adapter.publishNote(noteId, true);
            const nextProfile = await adapter.getProfile().catch(() => null);
            if (nextProfile) setProfile(nextProfile);
            if (isPublished) toast.success(t("share.publish.updated"));
            patchNote(noteId, { published: 1, published_title: note?.title, published_at: Math.floor(Date.now() / 1000) });
        } catch (e) {
            const status = e instanceof Error && "status" in e ? e.status : undefined;
            if (status === 409) toast.error(t("share.publish.notSynced"));
            else if (status === 401) toast.error(t("share.publish.signedOut"));
            else toast.error(t("share.publish.failed"));
        } finally {
            setPublishing(false);
        }
    };

    const handleUnpublish = async () => {
        if (publishing) return;
        setPublishing(true);
        try {
            await adapter.publishNote(noteId, false);
            patchNote(noteId, { published: 0, published_title: null });
            setUnpublishConfirm(false);
            if (initialTab === "publish") onClose();
        } catch (e) {
            console.error("Unpublish failed:", e);
            toast.error(t("errors.adapter.publishNote"));
        } finally {
            setPublishing(false);
        }
    };

    const copyPublicUrl = () => publicUrl && copyUrl(publicUrl, "public");

    // --- Export actions ---

    const loadContent = async (): Promise<{ title: string; content: string; hasTitle: boolean } | null> => {
        await flushNote(noteId).catch(() => {});
        let full = note;
        try {
            const fetched = await adapter.getNote(noteId);
            if (fetched) full = { ...note, ...fetched };
        } catch {}
        const fullTitle = full?.title || (documentTitle && documentTitle !== "Untitled" ? documentTitle : "");
        const hasTitle = !isDefaultNoteTitle(fullTitle);
        const title = hasTitle ? fullTitle.trim() : t("common.untitled");
        const content = full?.content || "";
        if ((!content || isEmptyDoc(content)) && !hasTitle) {
            toast.error(t("share.export.empty"));
            return null;
        }
        return { title, content, hasTitle };
    };

    const runExport = async (key: string, fn: () => Promise<void>) => {
        if (exportBusy) return;
        setExportBusy(key);
        try {
            await fn();
        } catch (e) {
            console.error(`Export (${key}) failed:`, e);
            toast.error(t("share.export.failed"));
        } finally {
            setExportBusy(null);
        }
    };

    const shareLinkForNote = () => {
        const link = linkShares.find(s => s.permission === "view") ?? linkShares.find(s => s.permission === "comment") ?? linkShares.find(s => s.permission === "edit");
        return link?.token ? shareUrl(link.token) : null;
    };

    const exportMarkdownFile = () => runExport("markdown", async () => {
        const data = await loadContent();
        if (!data) return;
        await exportNoteMarkdown(data.title, data.content);
    });

    const exportPdfFile = () => runExport("pdf", async () => {
        const data = await loadContent();
        if (!data) return;
        await exportNotePdf(data.title, data.content);
    });

    const exportImageFile = () => runExport("image", async () => {
        const data = await loadContent();
        if (!data) return;
        await exportNoteImage(data.title, data.content);
    });

    const exportWordFile = () => runExport("word", async () => {
        const data = await loadContent();
        if (!data) return;
        await exportNoteWord(data.title, data.content);
    });

    const printFile = () => runExport("print", async () => {
        const data = await loadContent();
        if (!data) return;
        await printNote(data.title, data.content);
    });

    const exportEmail = () => runExport("email", async () => {
        const data = await loadContent();
        if (!data) return;
        const plain = noteContentToPlainText(data.content).slice(0, 1500);
        const link = shareLinkForNote() || `${window.location.origin}/note/${noteId}`;
        const body = `${t("share.export.emailBodyPrefix")}\n\n${plain}\n\n${link}`;
        window.location.href = `mailto:?subject=${encodeURIComponent(data.title)}&body=${encodeURIComponent(body)}`;
    });

    const duplicateNote = () => runExport("duplicate", async () => {
        const data = await loadContent();
        if (!data) return;
        const newId = crypto.randomUUID();
        const folderId = note?.folder_id ?? null;
        await createNote(newId, folderId);
        await saveNote(newId, `${data.title} ${t("share.export.copySuffix")}`, data.content, folderId);
        toast.success(t("share.export.duplicated"));
        onClose();
        navigate(`/note/${newId}`);
    });

    const copyNoteLink = async () => {
        const link = shareLinkForNote() || `${window.location.origin}/note/${noteId}`;
        await copyUrl(link, "export-link");
    };

    const copyAs = (key: "markdown" | "plain" | "html") => runExport(`copy-${key}`, async () => {
        const data = await loadContent();
        if (!data) return;
        if (key === "markdown") await copyText(buildMarkdown(data.title, data.content));
        else if (key === "plain") {
            const body = noteContentToPlainText(data.content);
            await copyText([data.hasTitle ? data.title : "", body].filter(Boolean).join("\n\n"));
        }
        else await copyText(buildExportHtml(data.content, data.title));
        flashCopied(key);
        toast.success(t("share.export.copied"));
    });

    const tabs: { id: Tab; label: string }[] = isFolder ? [{ id: "share", label: t("collab.shareFolder") }] : [
        { id: "share", label: t("share.tabs.share") },
        { id: "publish", label: t("share.tabs.publish") },
        { id: "export", label: t("share.tabs.export") },
    ];
    const levels: { value: AccessLevel; label: string }[] = (["view", "comment", "edit"] as const).map((value) => ({ value, label: t(`share.permission.${value}`) }));
    const taken = new Set(userShares.map((s) => s.shared_with_id));
    const query = email.trim().toLowerCase();
    const suggestions = picked ? [] : recent.filter((person) => !taken.has(person.id) && (!query || (person.name ?? "").toLowerCase().includes(query))).slice(0, 6);

    const rowClass = "ui-menu-item";
    const button = "ui-btn";
    const secondary = button + " ui-btn-secondary";
    const quiet = "inline-flex h-9 shrink-0 items-center rounded-md px-2 text-[13px] whitespace-nowrap text-[var(--color-ink-muted)] transition-colors duration-100 disabled:opacity-40 sm:h-8";
    const iconButton = "ui-icon-btn";
    const hint = "text-xs leading-[1.5] text-[var(--color-ink-muted)] text-pretty";
    const label = "text-xs font-medium text-[var(--color-ink-muted)]";
    const footer = "flex items-center gap-2 border-t border-[var(--color-border-warm)] bg-[var(--color-paper)]/50 px-3 py-2";
    const reveal = reduced ? false : { opacity: 0 };
    const revokeButton = (share: Share) => (
        <button type="button" className={iconButton} disabled={!!pending} onClick={() => setConfirm(share)}
            aria-label={t(isLinkShare(share) ? "share.revokeLink" : "share.removePerson")}
            data-danger data-tip={t(isLinkShare(share) ? "share.revokeLink" : "share.removePerson")}>
            <Trash2 size={14} aria-hidden />
        </button>
    );

    const publishDisabled = publishing || (!profile && !isAnonymous);
    const publishLabel = publishing
        ? t("share.publish.creating")
        : !profile && !isAnonymous && !profileFailed
            ? t("common.loading")
            : isPublished ? t("share.publish.update") : t("share.publish.createLink");
    const profileError = (
        <p role="alert" className="text-xs text-[var(--color-danger)]">
            {t("settings.publicSection.loadFailed")} <button type="button" className="underline underline-offset-2" onClick={() => setProfileFailed(false)}>{t("common.retry")}</button>
        </p>
    );
    const title = note?.title && note.title !== "Untitled" ? note.title : t("common.untitled");
    const selectTab = (next: Tab) => {
        if (next === tab) return;
        copyRequest.current++;
        setTab({ tab: next, fromHeight: reduced ? undefined : body.current?.offsetHeight });
        setManual("");
        setConfirm(undefined);
        setUnpublishConfirm(false);
        setCopied(null);
    };
    const moveTab = (event: KeyboardEvent<HTMLDivElement>) => {
        const index = tabs.findIndex(item => item.id === tab);
        const next = event.key === "ArrowRight" ? (index + 1) % tabs.length
            : event.key === "ArrowLeft" ? (index - 1 + tabs.length) % tabs.length
            : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
        if (next < 0) return;
        event.preventDefault();
        selectTab(tabs[next].id);
        event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
    };

    return (
        <SharePanel centered={isFolder} onClose={onClose} onDismissNotice={() => {
            if (!confirm && !manual && !unpublishConfirm) return false;
            setConfirm(undefined);
            setManual("");
            setUnpublishConfirm(false);
            return true;
        }}>
            {!isFolder && <Dialog.Title className={showDocumentTitle ? "truncate px-3 pt-2.5 text-xs text-[var(--color-ink-muted)]" : "sr-only"}>
                <span className="sr-only">{t("share.title")} </span>{documentTitle || title}
            </Dialog.Title>}
            <div className={isFolder ? "flex shrink-0 items-center gap-2 border-b border-line px-1.5" : "flex shrink-0 items-center gap-2 px-4 pt-3"}>
                {isFolder ? <Dialog.Title id={`${tabsId}-share`} className="flex h-11 min-w-0 flex-1 items-center gap-1.5 pl-1.5 text-[13px] font-semibold sm:h-10">
                    <span className="shrink-0">{t("collab.shareFolder")}</span>
                    <span className="truncate font-normal text-[var(--color-ink-muted)]">{documentTitle}</span>
                </Dialog.Title> : <div role="tablist" aria-label={t("share.title")} onKeyDown={moveTab} className="ui-segmented ui-segmented-tabs min-w-0 flex-1">
                    {tabs.map(item => (
                        <button key={item.id} id={`${tabsId}-${item.id}`} type="button" role="tab"
                            aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1}
                            onClick={() => selectTab(item.id)}>
                            {item.label}
                        </button>
                    ))}
                </div>}
                <button type="button" onClick={onClose} aria-label={t("common.close")} className={isFolder ? iconButton : iconButton + " sm:hidden"}><X size={15} aria-hidden /></button>
            </div>
            <span role="status" className="sr-only">{copied && t("share.export.copied")}</span>
            <div ref={body} className="flex min-h-0 flex-col">
                <motion.div key={tab} role={isFolder ? undefined : "tabpanel"} aria-labelledby={`${tabsId}-${tab}`}
                    initial={reduced ? false : { opacity: 0, height: fromHeight ?? "auto" }}
                    animate={{ opacity: 1, height: "auto" }}
                    transition={{ opacity: { duration: 0.14 }, height: enter }}
                    inert={!!confirm} className="overflow-y-auto overscroll-contain">
                    {manual && (
                        <label className="m-3 mb-0 block rounded-md bg-[var(--color-paper)] p-2.5 text-xs">
                            {t("share.manualCopy")}
                            <input autoFocus readOnly onFocus={e => e.target.select()} onClick={e => e.currentTarget.select()}
                                className="mt-1.5 w-full rounded bg-[var(--color-card)] px-2 py-1.5 text-base sm:text-xs" value={manual} />
                        </label>
                    )}
                    {tab === "share" && shareStatus === "loading" && <p role="status" className="px-3 py-4 text-xs text-[var(--color-ink-muted)]">{t("common.loading")}</p>}
                    {tab === "share" && shareStatus === "error" && (
                        <p role="alert" className="px-3 py-4 text-xs">
                            {t("errors.adapter.listShares")} <button type="button" className="underline" onClick={() => setShareStatus("loading")}>{t("common.retry")}</button>
                        </p>
                    )}
                    {tab === "share" && shareStatus === "ready" && (
                        <div>
                            <AnimatePresence initial={false}>
                                {collaborators.length > 0 && (
                                    <ShareReveal key="online">
                                        <div className="flex items-center gap-2 px-3 pt-3">
                                            <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
                                            <span className="text-xs font-medium text-[var(--color-ink)] shrink-0">
                                                {t("share.collab.active")}
                                            </span>
                                            <span className="relative flex -space-x-1.5 shrink-0">
                                                <AnimatePresence mode="popLayout">
                                                    {collaborators.slice(0, 4).map((c) => (
                                                        <motion.span key={c.id} layout={reduced ? false : "position"}
                                                            variants={reduced ? undefined : popover} initial="hidden" animate="show" exit="exit">
                                                            <CollaboratorAvatar collaborator={c} />
                                                        </motion.span>
                                                    ))}
                                                </AnimatePresence>
                                            </span>
                                            {collaborators.length > 4 && (
                                                <span className="text-[11px] text-[var(--color-ink-muted)] shrink-0">+{collaborators.length - 4}</span>
                                            )}
                                            <span className="flex-1 min-w-0 text-[11.5px] text-[var(--color-ink-muted)] truncate">
                                                {(() => {
                                                    const typingNames = collaborators.filter((c) => c.editing).map((c) => c.name);
                                                    return typingNames.length > 0
                                                        ? t("share.collab.typing", { name: typingNames.join("、") })
                                                        : collaborators.map((c) => c.name).join("、");
                                                })()}
                                            </span>
                                        </div>
                                    </ShareReveal>
                                )}
                            </AnimatePresence>
                            {requests.length > 0 && (
                                <section className="mx-3 mt-3 rounded-lg bg-[var(--color-accent)]/[0.06] p-2">
                                    <h3 className={label + " mb-1 px-0.5"}>{t("collab.requests")}</h3>
                                    {requests.map((request) => {
                                        const name = request.actor_name || t("share.visitor");
                                        const level = levelOf(request.permission ?? "view");
                                        return (
                                            <div key={request.id} className="flex items-center gap-2 py-1">
                                                <PersonAvatar id={request.actor_id} name={name} image={request.actor_image} />
                                                <span className="min-w-0 flex-1 leading-tight">
                                                    <span className="block truncate">{name}</span>
                                                    <span className="block truncate text-[11px] text-[var(--color-ink-muted)]">{t(`collab.level.${level}`)}</span>
                                                </span>
                                                <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost" disabled={!!pending}
                                                    onClick={() => changeShares("person", () => adapter.answerAccessRequest(request.id, false))}>{t("collab.decline")}</button>
                                                <button type="button" className="ui-btn ui-btn-sm ui-btn-primary" disabled={!!pending}
                                                    onClick={() => changeShares("person", () => adapter.answerAccessRequest(request.id, true, level))}>{t("collab.approve")}</button>
                                            </div>
                                        );
                                    })}
                                </section>
                            )}
                            <section className="p-4">
                                <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                                    <UserRoundPlus size={16} aria-hidden />{t("share.inviteTitle")}
                                </h3>
                                {isFolder && <p className={hint + " mb-2"}>{t("collab.folderHint")}</p>}
                                <form className="share-invite" onSubmit={event => { event.preventDefault(); handleInvite(); }}>
                                    <div className="flex min-w-0 flex-1 items-center">
                                        {picked ? (
                                            <span className="flex min-w-0 flex-1 items-center px-1">
                                                <span className="inline-flex h-6 min-w-0 items-center gap-1 rounded-full bg-hover pl-0.5 pr-0.5 text-xs">
                                                    <PersonAvatar id={picked.id} name={picked.name} image={picked.image} size={20} />
                                                    <span className="truncate">{picked.name}</span>
                                                    <button type="button" className="grid size-5 shrink-0 place-items-center rounded-full text-[var(--color-ink-muted)] hover:bg-pressed"
                                                        aria-label={t("collab.clearPick", { name: picked.name ?? "" })} onClick={() => setPicked(null)}>
                                                        <X size={11} aria-hidden />
                                                    </button>
                                                </span>
                                            </span>
                                        ) : <input value={email} disabled={pending === "invite"} maxLength={254} autoCapitalize="none" spellCheck={false}
                                            onChange={e => { setEmail(e.target.value); setInviteError(""); }}
                                            aria-label={t("share.emailPlaceholder")} aria-invalid={!!inviteError}
                                            placeholder={t("share.emailPlaceholder")}
                                            className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-base outline-none placeholder:text-[var(--color-ink-muted)]/70 sm:text-[13px]" />}
                                        <Select value={emailPermission} options={levels} onChange={setEmailPermission} disabled={!!pending} menuAlign="end"
                                            ariaLabel={t("share.invitePermission")} variant="inline" />
                                    </div>
                                    <button ref={inviteButton} type="submit" disabled={!!pending || (!email.trim() && !picked)} className="ui-btn ui-btn-share">
                                        {pending === "invite" && <Loader2 size={13} aria-hidden className="motion-safe:animate-spin" />}
                                        {t("share.invite")}
                                    </button>
                                </form>
                                {inviteError && <p role="alert" className="mt-1.5 ui-field-error">{inviteError}</p>}
                                {suggestions.length > 0 && (
                                    <div className="mt-2" role="group" aria-label={t("collab.recent")}>
                                        <p className="mb-1 text-[11px] text-[var(--color-ink-muted)]">{t("collab.recent")}</p>
                                        <div className="flex flex-wrap gap-1">
                                            {suggestions.map((person) => (
                                                <button key={person.id} type="button" disabled={!!pending}
                                                    onClick={() => { setPicked(person); setEmail(""); setInviteError(""); requestAnimationFrame(() => inviteButton.current?.focus()); }}
                                                    className="inline-flex h-7 max-w-[10rem] items-center gap-1.5 rounded-full border border-line pl-1 pr-2.5 text-xs transition-colors duration-100 hover:bg-hover">
                                                    <PersonAvatar id={person.id} name={person.name} image={person.image} size={18} />
                                                    <span className="truncate">{person.name}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                <div className="max-h-44 overflow-y-auto overscroll-contain [overflow-anchor:none]">
                                    <AnimatePresence initial={false}>
                                        {userShares.map(s => {
                                            const name = s.shared_with_name || s.shared_with_email || t("share.visitor");
                                            return (
                                                <ShareReveal key={s.id}>
                                                    <div className="flex items-center gap-2 pt-2">
                                                        <PersonAvatar id={s.shared_with_id} name={name} image={s.shared_with_image} />
                                                        <span className="min-w-0 flex-1 leading-tight" title={name}>
                                                            <span className="block truncate">{name}</span>
                                                            <span className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--color-ink-muted)]">
                                                                {s.joined_via_link ? <Link2 size={10} aria-hidden /> : <Mail size={10} aria-hidden />}
                                                                <span className="truncate">{t(s.joined_via_link ? "collab.viaLink" : "collab.invitedBy")}</span>
                                                            </span>
                                                        </span>
                                                        <Select value={levelOf(s.permission)} options={levels} onChange={value => {
                                                            if (value !== s.permission) void changeShares("person", () => adapter.changeLinkPermission(s.id, value));
                                                        }} disabled={!!pending} menuAlign="end" ariaLabel={t("share.personPermission", { name })}
                                                            className="h-8 shrink-0 gap-1 rounded-md border-0 bg-transparent px-1.5 text-xs text-[var(--color-ink-muted)] shadow-none hover:bg-hover sm:h-7" />
                                                        {s.token && <button type="button" className={iconButton} data-tip={t("share.copyInviteLink")} aria-label={t("share.copyInviteLink")}
                                                            onClick={() => s.token && copyUrl(shareUrl(s.token), s.id)}>
                                                            {copied === s.id ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                                                        </button>}
                                                        {revokeButton(s)}
                                                    </div>
                                                </ShareReveal>
                                            );
                                        })}
                                    </AnimatePresence>
                                </div>
                            </section>
                            {(linkShares.length ? linkShares : [undefined]).map(link => {
                                const mode = link?.permission ?? "collab";
                                const expiresAt = link?.expires_at ?? null;
                                const expired = !!expiresAt && expiresAt * 1000 <= Date.now();
                                const expiryLabel = expiresAt ? expired ? t("collab.expired") : t("collab.expiresAt", { date: `${formatShortDate(expiresAt, language)} ${formatClockTime(expiresAt, language)}` }) : "";
                                const done = !!link && copied === link.id;
                                return (
                                    <section key={link?.id ?? "new"} className="mx-4 border-t border-line py-4">
                                        <div className="mb-3 flex items-center gap-2">
                                            <Link2 size={16} aria-hidden />
                                            <h3 className="flex-1 text-sm font-semibold">{t("share.viaLink")}</h3>
                                            {link?.opens != null && <span className={hint}>{t("sidebar.views", { count: link.opens })}</span>}
                                            {linkShares.length > 1 && <span className={hint}>…{link?.token?.slice(-6)}</span>}
                                        </div>
                                        <LinkAccess mode={mode} disabled={!!pending} onChange={value => handleChangeAccess(value, link)} />
                                        <div className="mt-2 flex items-center gap-2">
                                            <Clock size={14} aria-hidden className="shrink-0 text-[var(--color-ink-muted)]" />
                                            <span className="flex-1 text-xs text-[var(--color-ink-muted)]">{t("collab.expiry")}</span>
                                            <Select<Expiry> value={link ? (expiresAt ? "current" : "never") : newExpiry}
                                                options={[
                                                    ...(expiresAt ? [{ value: "current" as const, label: expiryLabel }] : []),
                                                    ...EXPIRIES.map(([value, , key]) => ({ value, label: t(key) })),
                                                ]}
                                                onChange={(value) => {
                                                    if (value === "current") return;
                                                    if (!link) return setNewExpiry(value);
                                                    void changeShares("access", () => adapter.changeLinkExpiry(link.id, expirySeconds(value)));
                                                }}
                                                disabled={!!pending} menuAlign="end" ariaLabel={t("collab.expiry")}
                                                variant={expired ? "expired" : "inline"} />
                                        </div>
                                        <div className="mt-3 flex items-center gap-2">
                                            <button type="button" onClick={() => handleCopyLink(link)} disabled={!!pending} className="ui-btn ui-btn-share min-w-0 flex-1">
                                                <motion.span key={String(done)} initial={reveal} animate={{ opacity: 1 }}
                                                    transition={{ duration: 0.14 }} className="flex items-center gap-1.5">
                                                    {pending === "copy" || pending === "access" ? <Loader2 className="motion-safe:animate-spin" size={13} aria-hidden /> :
                                                        done ? <Check size={13} aria-hidden /> : <Link2 size={13} aria-hidden />}
                                                    {t(done ? "share.linkCopied" : "share.copyLink")}
                                                </motion.span>
                                            </button>
                                            {link && (
                                                <button type="button" disabled={!!pending} onClick={() => setConfirm(link)} aria-label={t("share.revokeLink")} data-tip={t("share.revokeLink")}
                                                    className={iconButton} data-danger>
                                                    <Trash2 size={14} aria-hidden />
                                                </button>
                                            )}
                                        </div>
                                    </section>
                                );
                            })}
                        </div>
                    )}

                    {tab === "publish" && (
                        <div>
                            <section className="p-4">
                                <h3 className="flex items-center gap-2 text-sm font-semibold">
                                    <Globe size={15} strokeWidth={1.75} aria-hidden />
                                    {t(isPublished ? "share.publish.liveOnWeb" : "share.publish.heading")}
                                </h3>
                                {isPublished && note?.published_at ? (
                                    <time dateTime={new Date(note.published_at * 1000).toISOString()} className="mt-1 block text-xs tabular-nums text-[var(--color-ink-muted)]">
                                        {t("home.publishedAt", { date: `${formatShortDate(note.published_at, language)} ${formatClockTime(note.published_at, language)}` })}
                                    </time>
                                ) : !isPublished && (
                                    <>
                                        <p className={hint + " mt-1 mb-3"}>{t("share.publish.description")}</p>
                                        <PublishPreview key={noteId} noteId={noteId} title={documentTitle?.trim() || title} kind={note?.kind} content={note?.content} snippet={note?.preview} />
                                    </>
                                )}
                                {isPublished ? (
                                    <div className="mt-3">
                                        {profileFailed ? profileError : !profile ? (
                                            <p role="status" className={hint}>{t("common.loading")}</p>
                                        ) : publicUrl ? (
                                            <div className="flex h-9 items-stretch overflow-hidden rounded-md border border-[var(--color-border-warm)] sm:h-8">
                                                <a href={publicUrl} target="_blank" rel="noopener noreferrer" title={publicUrl}
                                                    className="group flex min-w-0 flex-1 items-center gap-1.5 bg-[var(--color-paper)]/50 px-2.5 text-xs text-[var(--color-ink)] transition-colors duration-100 hover:bg-[var(--color-paper)]">
                                                    <span className="min-w-0 flex-1 truncate"><span className="text-[var(--color-ink-muted)]">{window.location.host}</span>{publicUrl.slice(window.location.origin.length)}</span>
                                                    <span className="sr-only">{t("share.publish.open")}</span>
                                                    <ArrowUpRight size={13} aria-hidden className="shrink-0 text-[var(--color-ink-muted)] transition-colors group-hover:text-[var(--color-ink)]" />
                                                </a>
                                                <button type="button" onClick={copyPublicUrl}
                                                    className="flex w-20 shrink-0 items-center justify-center gap-1 border-l border-[var(--color-border-warm)] bg-[var(--color-card)] text-xs font-medium transition-colors duration-100 hover:bg-[var(--color-paper)]">
                                                    {copied === "public" ? <Check size={13} aria-hidden className="text-emerald-600 dark:text-emerald-400" /> : <Copy size={13} aria-hidden />}
                                                    {t(copied === "public" ? "share.export.copied" : "share.publish.copy")}
                                                </button>
                                            </div>
                                        ) : (
                                            <p className={hint + " flex items-center gap-2"}>
                                                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-[var(--color-ink-muted)]/45 motion-safe:animate-pulse" />
                                                {t("share.publish.linkPreparing")}
                                            </p>
                                        )}
                                        <p className={hint + " mt-2"}>{t("share.publish.liveHint")}</p>
                                    </div>
                                ) : (
                                    <div className="mt-3 space-y-2">
                                        {profileFailed && !isAnonymous && profileError}
                                        <button type="button" onClick={handlePublish} disabled={publishDisabled} className="ui-btn ui-btn-share w-full">
                                            {publishing && <Loader2 size={13} aria-hidden className="motion-safe:animate-spin" />}
                                            {publishLabel}
                                        </button>
                                        {isAnonymous && <p className={hint}>{t("share.publish.needAccount")}</p>}
                                    </div>
                                )}
                            </section>
                            {!isPublished ? null : !unpublishConfirm ? (
                                <div className={footer + " justify-between"}>
                                    <button type="button" onClick={() => setUnpublishConfirm(true)} disabled={publishing}
                                        className={quiet + " -ml-2 hover:bg-[var(--color-danger)]/10 hover:text-[var(--color-danger)]"}>
                                        {t("share.publish.unpublish")}
                                    </button>
                                    <button type="button" onClick={handlePublish} disabled={publishDisabled} className={secondary}>
                                        {publishing ? <Loader2 size={13} aria-hidden className="motion-safe:animate-spin" /> : <RefreshCw size={13} aria-hidden />}
                                        {publishLabel}
                                    </button>
                                </div>
                            ) : (
                                <div role="alert" className="border-t border-[var(--color-border-warm)] bg-[var(--color-danger)]/[0.05] px-3 py-2.5">
                                    <p className="text-xs leading-[1.5] text-[var(--color-ink)]">{t("share.publish.unpublishHint")}</p>
                                    <div className="mt-2 flex justify-end gap-1.5">
                                        <button type="button" autoFocus onClick={() => setUnpublishConfirm(false)} disabled={publishing} className={secondary}>
                                            {t("common.cancel")}
                                        </button>
                                        <button type="button" onClick={() => void handleUnpublish()} disabled={publishing}
                                            className={button + " ui-btn-danger"}>
                                            {publishing ? t("common.saving") : t("share.publish.confirmUnpublish")}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {tab === "export" && (
                        <div className="p-4">
                            {shareStatus === "error" && <p role="alert" className={hint + " px-2 py-1"}>
                                {t("errors.adapter.listShares")} <button type="button" className="underline" onClick={() => setShareStatus("loading")}>{t("common.retry")}</button>
                            </p>}
                            <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
                                {([
                                    { key: "pdf", label: t("share.export.pdf"), icon: FileDown, action: exportPdfFile },
                                    { key: "markdown", label: t("share.export.markdown"), icon: FileText, action: exportMarkdownFile },
                                    { key: "image", label: t("share.export.image"), icon: ImageIcon, action: exportImageFile },
                                    { key: "word", label: t("share.export.word"), icon: FileType, action: exportWordFile },
                                    { key: "print", label: t("share.export.print"), icon: Printer, action: printFile },
                                    { key: "email", label: t("share.export.email"), icon: Mail, action: exportEmail },
                                    { key: "duplicate", label: t("share.export.duplicate"), icon: Files, action: duplicateNote },
                                    { key: "link", label: t("share.export.link"), icon: Link2, action: copyNoteLink },
                                ] as { key: string; label: string; icon: typeof FileDown; action: () => void | Promise<void> }[]).map((item) => {
                                    const Icon = item.icon;
                                    const busy = exportBusy === item.key;
                                    const format = ["pdf", "markdown", "image", "word"].includes(item.key);
                                    return (
                                        <button
                                            key={item.key}
                                            type="button"
                                            onClick={item.action}
                                            disabled={!!exportBusy || ((item.key === "link" || item.key === "email") && (!!pending || shareStatus !== "ready"))}
                                            className={format ? "ui-export-format" : "ui-menu-item col-span-2"}
                                        >
                                            {busy
                                                ? <Loader2 size={14} aria-hidden className="motion-safe:animate-spin text-[var(--color-ink-muted)]" />
                                                : item.key === "link" && copied === "export-link"
                                                    ? <Check size={14} aria-hidden className="text-[var(--color-ink)]" />
                                                    : <Icon size={format ? 18 : 14} strokeWidth={1.75} aria-hidden />}
                                            <span className="flex-1">{item.label}</span>
                                        </button>
                                    );
                                })}

                            </div>
                            <div aria-hidden className="my-2 border-t border-line" />
                            <button
                                type="button"
                                aria-expanded={showAdvanced}
                                onClick={() => setShowAdvanced((v) => !v)}
                                className={rowClass}
                            >
                                <MoreHorizontal size={14} strokeWidth={1.75} aria-hidden className="text-[var(--color-ink-muted)]" />
                                <span className="flex-1">{t("share.export.advanced")}</span>
                                {showAdvanced ? <ChevronDown size={13} aria-hidden className="text-[var(--color-ink-muted)]" /> : <ChevronRight size={13} aria-hidden className="text-[var(--color-ink-muted)]" />}
                            </button>
                            <AnimatePresence initial={false}>
                                {showAdvanced && (
                                    <ShareReveal key="advanced">
                                        {([
                                            { key: "markdown", label: t("share.export.copyMarkdown"), action: () => copyAs("markdown") },
                                            { key: "plain", label: t("share.export.copyPlainText"), action: () => copyAs("plain") },
                                            { key: "html", label: t("share.export.copyHtml"), action: () => copyAs("html") },
                                        ] as { key: string; label: string; action: () => void }[]).map((item) => (
                                            <button
                                                key={item.key}
                                                type="button"
                                                onClick={item.action}
                                                disabled={!!exportBusy}
                                                className={rowClass}
                                            >
                                                {copied === item.key
                                                    ? <Check size={14} aria-hidden className="text-[var(--color-ink)]" />
                                                    : <Copy size={14} strokeWidth={1.75} aria-hidden className="text-[var(--color-ink-muted)]" />}
                                                <span className="flex-1">{item.label}</span>
                                            </button>
                                        ))}
                                    </ShareReveal>
                                )}
                            </AnimatePresence>
                        </div>
                    )}
                </motion.div>
                <AnimatePresence initial={false} key={`notice-${tab}`}>
                    {confirm && (
                        <ShareReveal key={confirm.id}>
                            <div role="alert"
                                className="max-h-[50dvh] shrink-0 overflow-auto border-t border-[var(--color-border-warm)] bg-[var(--color-paper)]/50 px-3 py-2.5 text-xs leading-[1.5]">
                                {isLinkShare(confirm) && linkShares.length > 1 && <p className={hint}>…{confirm.token?.slice(-6)}</p>}
                                <p className="break-words">{isLinkShare(confirm) ? t("share.revokeHint") :
                                    t("share.removeHint", { name: confirm.shared_with_name || confirm.shared_with_email || t("share.visitor") })}</p>
                                <div className="mt-2 flex justify-end gap-1.5">
                                    <button type="button" autoFocus disabled={!!pending} onClick={() => setConfirm(undefined)} className={secondary}>{t("common.cancel")}</button>
                                    <button type="button" disabled={!!pending} className={button + " ui-btn-danger"}
                                        onClick={() => changeShares("revoke", () => adapter.deleteShare(confirm.id))}>
                                        {pending === "revoke" ? t("common.saving") : t(isLinkShare(confirm) ? "share.revokeLink" : "share.removePerson")}
                                    </button>
                                </div>
                            </div>
                        </ShareReveal>
                    )}
                </AnimatePresence>
            </div>
        </SharePanel>
    );
}
