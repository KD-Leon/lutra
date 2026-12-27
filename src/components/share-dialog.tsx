import { type ReactNode, useState, useEffect, useCallback, useRef } from "react";
import { Dialog } from "radix-ui";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useNavigate } from "react-router";
import {
    X, Copy, Check, Link2, Trash2, Users, Globe, Lock, Eye, Pencil, ChevronDown, ChevronRight,
    FileDown, FileText, Printer, Image as ImageIcon, FileType, Mail, Files, MoreHorizontal, Loader2, ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import { useAdapter } from "@/context/adapter-context";
import { useNotes } from "@/context/notes-context";
import { useAuth } from "@/context/auth-context";
import { flushNote } from "@/lib/note-flush";
import { isDefaultNoteTitle, isEmptyDoc } from "@/lib/note-preview";
import {
    buildMarkdown, noteContentToPlainText, buildExportHtml,
    exportNoteImage, exportNotePdf, printNote, exportNoteWord, downloadText, sanitizeFilename,
} from "@/lib/note-export";
import type { Share, Profile } from "@/lib/adapter";
import { lutraEmail } from "@/lib/lutra-account";
import { popover, dialogPanel, backdrop, collapse, enter } from "@/lib/motion";
import { useT } from "@/i18n";
import { Select } from "./select";
import { CollaboratorAvatar, type Collaborator } from "./collaborator-avatar";

type Tab = "share" | "publish" | "export";
type AccessMode = "collab" | "view" | "edit";

function isLinkShare(s: Share) {
    return !!s.token && !s.shared_with_email && !s.shared_with_id;
}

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

function SharePanel({ onClose, onDismissNotice, children }: {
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
                    <motion.div className="fixed inset-0 z-50 bg-black/25 sm:bg-black/10"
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
                    <motion.div data-share-panel=""
                        variants={reduced ? undefined : compact ? dialogPanel : popover}
                        initial="hidden" animate="show" exit="exit"
                        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-3xl border border-[var(--color-border-warm)] bg-[var(--color-card)] pb-[env(safe-area-inset-bottom)] shadow-[var(--shadow-floating)] outline-none sm:inset-auto sm:right-5 sm:top-14 sm:max-h-[calc(100dvh-5rem)] sm:w-[26rem] sm:origin-top-right sm:rounded-2xl"
                    >
                        {children}
                    </motion.div>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

export function ShareDialog({ noteId, onClose, initialTab = "share", documentTitle, collaborators = [] }: {
    noteId: string;
    onClose: () => void;
    initialTab?: Tab;
    documentTitle?: string;
    collaborators?: Collaborator[];
}) {
    const t = useT();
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
    const [emailPermission, setEmailPermission] = useState<"view" | "edit">("view");
    const [pending, setPending] = useState<"invite" | "access" | "revoke" | "copy">();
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
            setShares(await adapter.listShares(noteId));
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
        if (!recipient || pending) return;
        if (!lutraEmail(recipient) && !/^[^\s@]+@[^\s@]+$/.test(recipient)) {
            setInviteError(t("share.invalidRecipient"));
            return;
        }
        setInviteError("");
        void changeShares("invite", async () => {
            await flushNote(noteId);
            await adapter.createShare(noteId, { email: recipient, permission: emailPermission });
            setEmail("");
            toast.success(t("share.invited"), { id: "share-invited", position: "top-center" });
        });
    };

    const handleChangeAccess = (mode: AccessMode, link?: Share) => changeShares("access", async () => {
        if (link) {
            await adapter.changeLinkPermission(link.id, mode);
        } else {
            await flushNote(noteId);
            await adapter.createShare(noteId, { permission: mode });
        }
    });

    const handleCopyLink = (link?: Share) => {
        if (link?.token) return copyUrl(shareUrl(link.token), link.id);
        return changeShares("copy", async () => {
            await flushNote(noteId);
            const created = await adapter.createShare(noteId, { permission: "collab" });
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
        const link = linkShares.find(s => s.permission === "view") ?? linkShares.find(s => s.permission === "edit");
        return link?.token ? shareUrl(link.token) : null;
    };

    const exportMarkdownFile = () => runExport("markdown", async () => {
        const data = await loadContent();
        if (!data) return;
        downloadText(`${sanitizeFilename(data.title)}.md`, buildMarkdown(data.title, data.content), "text/markdown;charset=utf-8");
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
        exportNoteWord(data.title, data.content);
    });

    const printFile = () => runExport("print", async () => {
        const data = await loadContent();
        if (!data) return;
        printNote(data.title, data.content);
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

    const tabs: { id: Tab; label: string }[] = [
        { id: "share", label: t("share.tabs.share") },
        { id: "publish", label: t("share.tabs.publish") },
        { id: "export", label: t("share.tabs.export") },
    ];

    const rowClass = "w-full h-[42px] flex items-center gap-2.5 rounded-[10px] bg-[var(--color-paper)]/60 px-3.5 text-left text-[13px] text-[var(--color-ink)] transition-colors hover:bg-[var(--color-card)] disabled:opacity-50";
    const primary = "flex h-10 items-center justify-center gap-2 rounded-xl bg-[var(--color-ink)] px-4 text-sm font-medium text-[var(--color-paper)] transition-[opacity,scale] duration-150 hover:opacity-90 motion-safe:active:scale-[0.98] disabled:opacity-40";
    const iconButton = "inline-grid size-9 shrink-0 place-items-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)]";
    const hint = "text-xs leading-relaxed text-[var(--color-ink-muted)]";
    const reveal = reduced ? false : { opacity: 0, y: 4 };
    const revokeButton = (share: Share) => (
        <button className={iconButton} disabled={!!pending} onClick={() => setConfirm(share)}
            title={t(isLinkShare(share) ? "share.revokeLink" : "share.removePerson")}>
            <Trash2 size={15} />
        </button>
    );

    const previewLines = (note?.preview || "").split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 8);
    const title = note?.title && note.title !== "Untitled" ? note.title : t("common.untitled");

    return (
        <SharePanel onClose={onClose} onDismissNotice={() => {
            if (!confirm && !manual && !unpublishConfirm) return false;
            setConfirm(undefined);
            setManual("");
            setUnpublishConfirm(false);
            return true;
        }}>
            <div className="flex items-center gap-2 px-4 pt-3">
                <FileText className="shrink-0 text-[var(--color-ink-muted)]" size={16} />
                <Dialog.Title className="flex-1 truncate text-sm font-semibold">
                    <span className="sr-only">{t("share.title")} </span>{documentTitle || title}
                </Dialog.Title>
                <button onClick={onClose} aria-label={t("common.close")} className={iconButton}><X size={17} /></button>
            </div>
            <div className="mx-4 my-3 rounded-xl bg-[var(--color-paper)] p-1">
                <div className="relative flex">
                    <span aria-hidden className="absolute inset-y-0 left-0 w-1/3 rounded-lg bg-[var(--color-card)] shadow-[var(--shadow-hairline)] motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out"
                        style={{ transform: `translateX(${tabs.findIndex(item => item.id === tab) * 100}%)` }} />
                    {tabs.map(item => (
                        <button key={item.id} aria-pressed={tab === item.id}
                            onClick={() => {
                                if (item.id === tab) return;
                                copyRequest.current++;
                                setTab({ tab: item.id, fromHeight: reduced ? undefined : body.current?.offsetHeight });
                                setManual("");
                                setConfirm(undefined);
                                setUnpublishConfirm(false);
                                setCopied(null);
                            }}
                            className="relative h-9 flex-1 rounded-lg text-sm text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-ink)] aria-pressed:font-medium aria-pressed:text-[var(--color-ink)]">
                            {item.label}
                        </button>
                    ))}
                </div>
            </div>
            <span role="status" className="sr-only">{copied && t("share.export.copied")}</span>
            <div ref={body} className="flex min-h-0 flex-col">
                <motion.div key={tab}
                    initial={reduced ? false : { opacity: 0, height: fromHeight ?? "auto" }}
                    animate={{ opacity: 1, height: "auto" }}
                    transition={{ opacity: { duration: 0.16 }, height: enter }}
                    inert={!!confirm} className="overflow-y-auto overscroll-contain">
                    {manual && (
                        <label className="mx-4 mb-3 block rounded-xl bg-[var(--color-paper)] p-3 text-sm">
                            {t("share.manualCopy")}
                            <input autoFocus readOnly onFocus={e => e.target.select()} onClick={e => e.currentTarget.select()}
                                className="mt-2 w-full rounded-lg bg-[var(--color-card)] p-2" value={manual} />
                        </label>
                    )}
                    {tab === "share" && shareStatus === "loading" && <p role="status" className="px-4 py-5 text-sm">{t("common.loading")}</p>}
                    {tab === "share" && shareStatus === "error" && (
                        <p role="alert" className="px-4 py-5 text-sm">
                            {t("errors.adapter.listShares")} <button className="underline" onClick={() => setShareStatus("loading")}>{t("common.retry")}</button>
                        </p>
                    )}
                    {tab === "share" && shareStatus === "ready" && (
                        <div className="px-4 pb-4">
                            <AnimatePresence initial={false}>
                                {collaborators.length > 0 && (
                                    <ShareReveal key="online">
                                        <div className="flex items-center gap-2 px-1 pt-0.5 pb-2.5">
                                            <span className="relative flex h-1.5 w-1.5 shrink-0">
                                                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60 motion-safe:animate-ping" />
                                                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                            </span>
                                            <span className="text-[12px] font-medium text-[var(--color-ink)] shrink-0">
                                                {t("share.collab.active")}
                                            </span>
                                            <span className="flex -space-x-1.5 shrink-0">
                                                {collaborators.slice(0, 4).map((c) => (
                                                    <CollaboratorAvatar key={c.id} collaborator={c} />
                                                ))}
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
                            <section className="py-2">
                                <h3 className="flex items-center gap-2 text-sm font-medium"><Users size={16} />{t("share.inviteTitle")}</h3>
                                <form className="mt-3 flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); handleInvite(); }}>
                                    <input value={email} disabled={pending === "invite"} maxLength={254} autoCapitalize="none" spellCheck={false}
                                        onChange={e => { setEmail(e.target.value); setInviteError(""); }}
                                        aria-label={t("share.emailPlaceholder")} aria-invalid={!!inviteError}
                                        placeholder={t("share.emailPlaceholder")}
                                        className="h-10 min-w-0 basis-full rounded-xl border border-[var(--color-border-warm)] bg-transparent px-3 outline-none transition-colors focus:border-[var(--color-accent)] sm:flex-1 sm:text-sm" />
                                    <Select value={emailPermission} options={[
                                        { value: "view", label: t("share.permission.view") },
                                        { value: "edit", label: t("share.permission.edit") },
                                    ]} onChange={setEmailPermission} disabled={!!pending}
                                        ariaLabel={t("share.invitePermission")} className="h-10 flex-1 sm:flex-none" />
                                    <button type="submit" disabled={!!pending || !email.trim()} className={primary}>
                                        {pending === "invite" && <Loader2 size={16} className="motion-safe:animate-spin" />}
                                        {t("share.invite")}
                                    </button>
                                </form>
                                {inviteError && <p role="alert" className="mt-3 text-sm text-[var(--color-danger)]">{inviteError}</p>}
                                <div className="max-h-36 overflow-y-auto overscroll-contain [overflow-anchor:none]">
                                    <AnimatePresence initial={false}>
                                        {userShares.map(s => {
                                            const name = s.shared_with_name || s.shared_with_email || t("share.visitor");
                                            return (
                                                <ShareReveal key={s.id}>
                                                    <div className="flex items-center gap-2 pt-2">
                                                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--color-paper)] text-sm font-medium">{Array.from(name)[0]}</span>
                                                        <div className="min-w-0 flex-1 truncate text-sm" title={name}>{name}
                                                            <p className={hint}>{s.permission === "edit" ? t("share.permission.edit") : t("share.permission.view")}</p>
                                                        </div>
                                                        {s.token && <button className={iconButton} title={t("share.copyInviteLink")}
                                                            onClick={() => s.token && copyUrl(shareUrl(s.token), s.id)}>
                                                            {copied === s.id ? <Check size={16} /> : <Copy size={16} />}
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
                                const Icon = mode === "collab" ? Lock : mode === "view" ? Eye : Pencil;
                                const done = !!link && copied === link.id;
                                return (
                                    <section key={link?.id ?? "new"} className="mt-2.5 space-y-3 border-t border-[var(--color-border-warm)] pt-3">
                                        <div className="flex min-h-9 items-center gap-2">
                                            <Link2 size={16} />
                                            <h3 className="flex-1 text-sm font-medium">{t("share.viaLink")}</h3>
                                            {linkShares.length > 1 && <span className={hint}>…{link?.token?.slice(-6)}</span>}
                                            {link && revokeButton(link)}
                                        </div>
                                        <Select value={mode} options={[
                                            { value: "collab", label: t("share.access.collab"), icon: <Lock size={15} /> },
                                            { value: "view", label: t("share.access.view"), icon: <Eye size={15} /> },
                                            { value: "edit", label: t("share.access.edit"), icon: <Pencil size={15} /> },
                                        ]} onChange={value => handleChangeAccess(value, link)} leftIcon={<Icon size={16} />}
                                            disabled={!!pending} ariaLabel={t("share.access.label")} className="h-11 w-full" />
                                        <p className={hint}>{t(`share.hints.${mode}`)}</p>
                                        <button onClick={() => handleCopyLink(link)} disabled={!!pending} className={primary + " w-full"}>
                                            <motion.span key={String(done)} initial={reveal} animate={{ opacity: 1, y: 0 }}
                                                transition={{ duration: 0.16 }} className="flex items-center gap-2">
                                                {pending === "copy" || pending === "access" ? <Loader2 className="motion-safe:animate-spin" size={16} /> :
                                                    done ? <Check size={16} /> : <Copy size={16} />}
                                                {t(done ? "share.linkCopied" : "share.copyLink")}
                                            </motion.span>
                                        </button>
                                    </section>
                                );
                            })}
                        </div>
                    )}

                    {tab === "publish" && (
                        <div className="px-4 pb-4">
                            <section className="overflow-hidden rounded-2xl border border-[var(--color-border-warm)]/70 bg-[var(--color-paper)]/45">
                                <div className="px-4 pb-4 pt-4 sm:px-5 sm:pt-5">
                                    <div className="flex items-start gap-3">
                                        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[10px] bg-[var(--color-card)] text-[var(--color-ink-muted)] shadow-[var(--shadow-hairline)]">
                                            <Globe size={16} strokeWidth={1.7} />
                                        </span>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-2">
                                                <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--color-ink)]">
                                                    {t("share.publish.heading")}
                                                </h2>
                                                {isPublished && (
                                                    <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                                                        {t("share.publish.liveOnWeb")}
                                                    </span>
                                                )}
                                            </div>
                                            <p className="mt-1 text-[11.5px] leading-[1.55] text-[var(--color-ink-muted)]">
                                                {t("share.publish.description")}
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                <div className="border-t border-[var(--color-border-warm)]/60 px-4 py-4 sm:px-5">
                                    <div className="rounded-xl border border-[var(--color-border-warm)]/70 bg-[var(--color-card)] px-4 py-3.5 shadow-[var(--shadow-hairline)]">
                                        <div className="break-words text-[13.5px] font-semibold leading-snug tracking-[-0.01em] text-[var(--color-ink)]">
                                            {title}
                                        </div>
                                        {previewLines.length > 0 ? (
                                            <div className="mt-2 space-y-1 break-words text-[11.5px] leading-[1.65] text-[var(--color-ink-muted)]">
                                                {previewLines.map((line, i) => (
                                                    <div key={i} className={i === 0 ? "text-[var(--color-ink)]/75" : ""}>{line}</div>
                                                ))}
                                            </div>
                                        ) : (
                                            <div className="mt-3 h-9 rounded-lg bg-[var(--color-paper)]/70" />
                                        )}
                                    </div>
                                </div>

                                <div className="border-t border-[var(--color-border-warm)]/60 px-4 py-4 sm:px-5">
                                    <button
                                        onClick={handlePublish}
                                        disabled={publishing || (!profile && !isAnonymous)}
                                        className={primary + " w-full"}
                                    >
                                        {publishing && <Loader2 size={13} className="motion-safe:animate-spin" />}
                                        {publishing
                                            ? t("share.publish.creating")
                                            : !profile && !isAnonymous
                                                ? t("common.loading")
                                                : isPublished
                                                    ? t("share.publish.update")
                                                    : t("share.publish.createLink")}
                                    </button>
                                    {isPublished ? (
                                        <div className="mt-3">
                                            {profileFailed ? (
                                                <p role="alert" className="text-[11.5px] text-[var(--color-danger)]">
                                                    {t("settings.publicSection.loadFailed")} <button className="underline underline-offset-2" onClick={() => setProfileFailed(false)}>{t("common.retry")}</button>
                                                </p>
                                            ) : !profile ? (
                                                <p role="status" className="text-[11.5px] text-[var(--color-ink-muted)]">{t("common.loading")}</p>
                                            ) : publicUrl ? (
                                                <ShareReveal>
                                                    <div className="flex min-h-10 items-center gap-2 rounded-xl border border-[var(--color-border-warm)]/70 bg-[var(--color-card)] px-3 shadow-[var(--shadow-hairline)]">
                                                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[var(--color-ink-muted)]">
                                                            {publicUrl.replace(/^https?:\/\//, "")}
                                                        </span>
                                                        <button
                                                            onClick={copyPublicUrl}
                                                            className="grid size-7 shrink-0 place-items-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)]"
                                                            title={t("share.publish.copyLink")}
                                                        >
                                                            {copied === "public" ? <Check size={13} className="text-emerald-600 dark:text-emerald-400" /> : <Copy size={13} />}
                                                        </button>
                                                        <a
                                                            href={publicUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="grid size-7 shrink-0 place-items-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)]"
                                                            title={t("share.publish.open")}
                                                        >
                                                            <ExternalLink size={13} />
                                                        </a>
                                                    </div>
                                                </ShareReveal>
                                            ) : (
                                                <ShareReveal>
                                                    <p className="flex items-center gap-2 px-1 text-[11.5px] text-[var(--color-ink-muted)]">
                                                        <span className="size-1.5 shrink-0 rounded-full bg-[var(--color-ink-muted)]/45 motion-safe:animate-pulse" />
                                                        {t("share.publish.linkPreparing")}
                                                    </p>
                                                </ShareReveal>
                                            )}
                                            <AnimatePresence initial={false} mode="wait">
                                                {!unpublishConfirm ? (
                                                    <ShareReveal key="unpublish">
                                                        <div className="mt-3 flex justify-end border-t border-[var(--color-border-warm)]/60 pt-3">
                                                            <button
                                                                type="button"
                                                                onClick={() => setUnpublishConfirm(true)}
                                                                disabled={publishing}
                                                                className="text-[11.5px] text-[var(--color-ink-muted)] underline decoration-transparent underline-offset-2 transition-[color,text-decoration-color] hover:text-[var(--color-danger)] hover:decoration-current disabled:opacity-50"
                                                            >
                                                                {t("share.publish.unpublish")}
                                                            </button>
                                                        </div>
                                                    </ShareReveal>
                                                ) : (
                                                    <ShareReveal key="confirm-unpublish">
                                                        <div role="alert" className="mt-3 rounded-xl border border-[var(--color-danger)]/15 bg-[var(--color-danger)]/[0.045] px-3 py-3">
                                                            <p className="text-[11.5px] leading-relaxed text-[var(--color-ink-muted)]">
                                                                {t("share.publish.unpublishHint")}
                                                            </p>
                                                            <div className="mt-3 flex justify-end gap-2">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setUnpublishConfirm(false)}
                                                                    disabled={publishing}
                                                                    className="h-8 rounded-lg px-3 text-[11.5px] text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-card)] hover:text-[var(--color-ink)] disabled:opacity-50"
                                                                >
                                                                    {t("common.cancel")}
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => void handleUnpublish()}
                                                                    disabled={publishing}
                                                                    className="h-8 rounded-lg bg-[var(--color-danger)] px-3 text-[11.5px] font-medium text-white transition-opacity hover:opacity-85 disabled:opacity-50"
                                                                >
                                                                    {publishing ? t("common.saving") : t("share.publish.confirmUnpublish")}
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </ShareReveal>
                                                )}
                                            </AnimatePresence>
                                        </div>
                                    ) : isAnonymous && (
                                        <p className="mt-3 text-[11px] text-[var(--color-ink-muted)]">{t("share.publish.needAccount")}</p>
                                    )}
                                </div>
                            </section>
                        </div>
                    )}

                    {tab === "export" && (
                        <div className="px-4 pb-4 space-y-1.5">
                            {shareStatus === "error" && <p role="alert" className={hint}>
                                {t("errors.adapter.listShares")} <button className="underline" onClick={() => setShareStatus("loading")}>{t("common.retry")}</button>
                            </p>}
                            {([
                                { key: "pdf", label: t("share.export.pdf"), icon: FileDown, action: exportPdfFile },
                                { key: "markdown", label: t("share.export.markdown"), icon: FileText, action: exportMarkdownFile },
                                { key: "print", label: t("share.export.print"), icon: Printer, action: printFile },
                                { key: "image", label: t("share.export.image"), icon: ImageIcon, action: exportImageFile },
                                { key: "word", label: t("share.export.word"), icon: FileType, action: exportWordFile },
                                { key: "email", label: t("share.export.email"), icon: Mail, action: exportEmail },
                                { key: "duplicate", label: t("share.export.duplicate"), icon: Files, action: duplicateNote },
                                { key: "link", label: t("share.export.link"), icon: Link2, action: copyNoteLink },
                            ] as { key: string; label: string; icon: typeof FileDown; action: () => void | Promise<void> }[]).map((item) => {
                                const Icon = item.icon;
                                const busy = exportBusy === item.key;
                                return (
                                    <button
                                        key={item.key}
                                        onClick={item.action}
                                        disabled={!!exportBusy || ((item.key === "link" || item.key === "email") && (!!pending || shareStatus !== "ready"))}
                                        className={rowClass}
                                    >
                                        {busy
                                            ? <Loader2 size={16} className="motion-safe:animate-spin text-[var(--color-ink-muted)]" />
                                            : item.key === "link" && copied === "export-link"
                                                ? <Check size={16} className="text-[var(--color-ink)]" />
                                                : <Icon size={16} strokeWidth={1.7} className="text-[var(--color-ink-muted)]" />}
                                        <span className="flex-1">{item.label}</span>
                                    </button>
                                );
                            })}

                            <AnimatePresence initial={false}>
                                {showAdvanced && (
                                    <ShareReveal key="advanced">
                                        <div className="space-y-1.5 pt-1">
                                            {([
                                                { key: "markdown", label: t("share.export.copyMarkdown"), action: () => copyAs("markdown") },
                                                { key: "plain", label: t("share.export.copyPlainText"), action: () => copyAs("plain") },
                                                { key: "html", label: t("share.export.copyHtml"), action: () => copyAs("html") },
                                            ] as { key: string; label: string; action: () => void }[]).map((item) => (
                                                <button
                                                    key={item.key}
                                                    onClick={item.action}
                                                    disabled={!!exportBusy}
                                                    className={rowClass}
                                                >
                                                    {copied === item.key
                                                        ? <Check size={15} className="text-[var(--color-ink)]" />
                                                        : <Copy size={15} strokeWidth={1.7} className="text-[var(--color-ink-muted)]" />}
                                                    <span className="flex-1">{item.label}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </ShareReveal>
                                )}
                            </AnimatePresence>

                            <button
                                aria-expanded={showAdvanced}
                                onClick={() => setShowAdvanced((v) => !v)}
                                className={rowClass}
                            >
                                <MoreHorizontal size={16} strokeWidth={1.7} className="text-[var(--color-ink-muted)]" />
                                <span className="flex-1">{t("share.export.advanced")}</span>
                                {showAdvanced ? <ChevronDown size={14} className="text-[var(--color-ink-muted)]" /> : <ChevronRight size={14} className="text-[var(--color-ink-muted)]" />}
                            </button>
                        </div>
                    )}
                </motion.div>
                <AnimatePresence initial={false} key={`notice-${tab}`}>
                    {confirm && (
                        <ShareReveal key={confirm.id}>
                            <div role="alert"
                                className="max-h-[50dvh] shrink-0 overflow-auto border-t border-[var(--color-border-warm)] p-4 text-sm">
                                {isLinkShare(confirm) && linkShares.length > 1 && <p className={hint}>…{confirm.token?.slice(-6)}</p>}
                                <p className="break-words">{isLinkShare(confirm) ? t("share.revokeHint") :
                                    t("share.removeHint", { name: confirm.shared_with_name || confirm.shared_with_email || t("share.visitor") })}</p>
                                <div className="mt-3 flex min-h-9 justify-end gap-4">
                                    <button autoFocus disabled={!!pending} onClick={() => setConfirm(undefined)}>{t("common.cancel")}</button>
                                    <button disabled={!!pending} className="font-medium text-[var(--color-danger)]"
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
