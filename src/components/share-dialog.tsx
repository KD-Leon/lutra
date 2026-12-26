import { useState, useEffect, useCallback, useRef } from "react";
import { motion } from "motion/react";
import { useNavigate } from "react-router";
import {
    X, Copy, Check, Link2, Trash2, Users, Globe, Lock, Info, ChevronDown, ChevronRight,
    FileDown, FileText, Printer, Image as ImageIcon, FileType, Mail, Files, MoreHorizontal, Loader2, ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import { useAdapter } from "@/context/adapter-context";
import { useNotes } from "@/context/notes-context";
import { useAuth } from "@/context/auth-context";
import { flushNote } from "@/lib/note-flush";
import { isEmptyDoc } from "@/lib/note-preview";
import {
    buildMarkdown, noteContentToMarkdown, noteContentToPlainText, buildExportHtml,
    exportNoteImage, exportNotePdf, printNote, exportNoteWord, downloadText, sanitizeFilename,
} from "@/lib/note-export";
import type { Share, Profile } from "@/lib/adapter";
import { popover } from "@/lib/motion";
import { useT } from "@/i18n";
import { Select } from "./select";

type Tab = "share" | "publish" | "export";
type AccessMode = "collab" | "view" | "edit";

function isLinkShare(s: Share) {
    return !!s.token && !s.shared_with_email && !s.shared_with_id;
}

async function copyText(text: string): Promise<void> {
    try {
        await navigator.clipboard.writeText(text);
    } catch {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.cssText = "position:fixed;left:-9999px;top:0;";
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); } catch {}
        ta.remove();
    }
}

export function ShareDialog({ noteId, onClose, initialTab = "share", documentTitle, collaborators = [] }: {
    noteId: string;
    onClose: () => void;
    initialTab?: Tab;
    documentTitle?: string;
    collaborators?: { id: string; name: string; color: string; editing?: boolean }[];
}) {
    const t = useT();
    const adapter = useAdapter();
    const navigate = useNavigate();
    const panelRef = useRef<HTMLDivElement>(null);
    const { notes, patchNote, createNote, saveNote } = useNotes();
    const { user } = useAuth();
    const note = notes.find((n) => n.id === noteId);

    const [tab, setTab] = useState<Tab>(initialTab);

    // Share tab state
    const [shares, setShares] = useState<Share[]>([]);
    const [shareStatus, setShareStatus] = useState<"loading" | "ready" | "error">("loading");
    const [email, setEmail] = useState("");
    const [emailPermission, setEmailPermission] = useState<"view" | "edit">("view");
    const [inviting, setInviting] = useState(false);
    const [linkMode, setLinkMode] = useState<AccessMode>("collab");
    const [linkBusy, setLinkBusy] = useState(false);
    const [copied, setCopied] = useState<string | null>(null);

    // Publish tab state
    const [profile, setProfile] = useState<Profile | null>(null);
    const [profileFailed, setProfileFailed] = useState(false);
    const [publishing, setPublishing] = useState(false);

    // Export tab state
    const [exportBusy, setExportBusy] = useState<string | null>(null);
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [copiedAction, setCopiedAction] = useState<string | null>(null);

    const linkShares = shares.filter(isLinkShare);
    const userShares = shares.filter((s) => s.shared_with_email || s.shared_with_id);
    const isPublished = !!note?.published;
    const isAnonymous = !!(user as any)?.isAnonymous;
    const publicUrl = profile?.username ? adapter.getPublicPageUrl(profile.username, noteId) : null;

    const applyShares = useCallback((list: Share[]) => {
        setShares(list);
        const link = list.find(isLinkShare);
        setLinkMode((link?.permission as AccessMode) || "collab");
    }, []);

    const refreshShares = useCallback(async () => {
        try {
            const list = await adapter.listShares(noteId);
            applyShares(list);
            setShareStatus("ready");
            return list;
        } catch (error) {
            setShareStatus("error");
            throw error;
        }
    }, [adapter, noteId, applyShares]);

    useEffect(() => {
        if (tab === "share" && shareStatus === "loading") refreshShares().catch(() => {});
    }, [refreshShares, tab, shareStatus]);

    // Dropdown behaviour: close on outside click / Escape (capture so the
    // note page's Escape-to-go-back hotkey doesn't fire while the panel is open).
    useEffect(() => {
        const onPointerDown = (e: MouseEvent) => {
            const target = e.target as HTMLElement | null;
            if (panelRef.current?.contains(target)) return;
            if (target?.closest("[data-share-trigger]")) return;
            if (target?.closest("[data-select-menu]")) return;
            onClose();
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            // Let an open Select consume Escape first (it closes itself).
            if (document.querySelector("[data-select-menu]")) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            onClose();
        };
        document.addEventListener("mousedown", onPointerDown);
        window.addEventListener("keydown", onKeyDown, true);
        return () => {
            document.removeEventListener("mousedown", onPointerDown);
            window.removeEventListener("keydown", onKeyDown, true);
        };
    }, [onClose]);

    useEffect(() => {
        if (tab === "publish" && !profile && !profileFailed) {
            adapter.getProfile().then(setProfile).catch(() => setProfileFailed(true));
        }
    }, [tab, profile, profileFailed, adapter]);

    const flashCopied = (key: string) => {
        setCopied(key);
        setTimeout(() => setCopied((v) => (v === key ? null : v)), 2000);
    };

    // --- Share actions ---

    const handleInvite = async () => {
        if (!email.trim() || inviting) return;
        setInviting(true);
        try {
            await flushNote(noteId);
            await adapter.createShare(noteId, { email: email.trim(), permission: emailPermission });
            setEmail("");
            await refreshShares();
        } catch (e) {
            console.error("Share failed:", e);
            toast.error(t("errors.adapter.createShare"));
        } finally {
            setInviting(false);
        }
    };

    const handleRevoke = async (id: string) => {
        try {
            await adapter.deleteShare(id);
            await refreshShares();
        } catch (e) {
            console.error("Revoke share failed:", e);
            toast.error(t("errors.adapter.deleteShare"));
        }
    };

    const handleChangeAccess = async (mode: AccessMode) => {
        if (linkBusy) return;
        setLinkBusy(true);
        try {
            if (linkShares.length) {
                await Promise.all(linkShares.map(s => adapter.changeLinkPermission(s.id, mode)));
            } else {
                await flushNote(noteId);
                await adapter.createShare(noteId, { permission: mode });
            }
            await refreshShares();
        } catch (e) {
            console.error("Update link access failed:", e);
            toast.error(t("errors.adapter.createShare"));
        } finally {
            setLinkBusy(false);
        }
    };

    const handleCopyLink = async () => {
        if (linkBusy) return;
        setLinkBusy(true);
        try {
            await flushNote(noteId);
            let link = shares.find(isLinkShare);
            if (!link) {
                await adapter.createShare(noteId, { permission: linkMode });
                const list = await refreshShares();
                link = list.find(isLinkShare);
            }
            if (link?.token) {
                await copyText(`${window.location.origin}/shared/${link.token}`);
                flashCopied("link");
                toast.success(t("share.linkCopied"));
            }
        } catch (e) {
            console.error("Copy link failed:", e);
            toast.error(t("errors.adapter.createShare"));
        } finally {
            setLinkBusy(false);
        }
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
            if (isPublished) toast.success(t("share.publish.updated"));
            patchNote(noteId, { published: 1, published_title: note?.title, published_at: Math.floor(Date.now() / 1000) });
        } catch (e: any) {
            console.error("Publish failed:", e);
            if (e?.status === 409) toast.error(t("share.publish.notSynced"));
            else if (e?.status === 401) toast.error(t("share.publish.signedOut"));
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
            if (initialTab === "publish") onClose();
        } catch (e) {
            console.error("Unpublish failed:", e);
            toast.error(t("errors.adapter.publishNote"));
        } finally {
            setPublishing(false);
        }
    };

    const copyPublicUrl = async () => {
        if (!publicUrl) return;
        await copyText(publicUrl);
        flashCopied("public");
        toast.success(t("share.linkCopied"));
    };

    // --- Export actions ---

    const loadContent = async (): Promise<{ title: string; content: string } | null> => {
        await flushNote(noteId).catch(() => {});
        let full: any = note;
        try {
            const fetched = await adapter.getNote(noteId);
            if (fetched) full = { ...note, ...fetched };
        } catch {}
        const title = (full?.title && full.title !== "Untitled" ? full.title : full?.title) || t("common.untitled");
        const content = full?.content || "";
        if (!content || isEmptyDoc(content)) {
            toast.error(t("share.export.empty"));
            return null;
        }
        return { title, content };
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
        const link = shares.find((s) => isLinkShare(s) && s.permission !== "collab");
        return link?.token ? `${window.location.origin}/shared/${link.token}` : null;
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
        await copyText(link);
        flashCopied("export-link");
        toast.success(t("share.export.linkCopied"));
    };

    const copyAs = (key: "markdown" | "plain" | "html") => runExport(`copy-${key}`, async () => {
        const data = await loadContent();
        if (!data) return;
        if (key === "markdown") await copyText(buildMarkdown(data.title, data.content));
        else if (key === "plain") await copyText(noteContentToPlainText(data.content));
        else await copyText(buildExportHtml(data.content, data.title));
        setCopiedAction(key);
        setTimeout(() => setCopiedAction((v) => (v === key ? null : v)), 2000);
        toast.success(t("share.export.copied"));
    });

    const tabs: { id: Tab; label: string }[] = [
        { id: "share", label: t("share.tabs.share") },
        { id: "publish", label: t("share.tabs.publish") },
        { id: "export", label: t("share.tabs.export") },
    ];

    const cardClass = "rounded-[15px] bg-[var(--color-paper)]/55 p-[15px]";
    const rowClass = "w-full h-[42px] flex items-center gap-2.5 rounded-[10px] bg-[var(--color-paper)]/60 px-3.5 text-left text-[13px] text-[var(--color-ink)] transition-colors hover:bg-[var(--color-card)] disabled:opacity-50";
    const badgeClass = (permission: string) =>
        `text-[10px] leading-none px-1.5 py-1 rounded-full font-medium ${
            permission === "edit"
                ? "bg-emerald-500/10 text-emerald-600"
                : permission === "collab"
                    ? "bg-amber-500/10 text-amber-600"
                    : "bg-blue-500/10 text-blue-600"
        }`;

    const previewLines = (note?.preview || "").split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 8);
    const title = note?.title && note.title !== "Untitled" ? note.title : t("common.untitled");

    return (
        <motion.div
            ref={panelRef}
            role="dialog"
            aria-label={t("share.title")}
            variants={popover}
            initial="hidden"
            animate="show"
            className="fixed z-50 top-[3.25rem] right-3 sm:right-5 w-[400px] max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-4.75rem)] overflow-y-auto rounded-[18px] border border-[var(--color-border-warm)]/80 bg-[var(--color-card)] shadow-[var(--shadow-floating)] origin-top-right"
        >
            {documentTitle && <h2 className="truncate px-4 pt-4 text-sm font-medium" title={documentTitle}>{documentTitle}</h2>}
            <div className="flex items-center gap-2 p-3.5 pb-2.5">
                <div className="flex flex-1 items-center gap-0.5 rounded-[11px] bg-[var(--color-paper)]/85 p-[3px]">
                    {tabs.map((item) => (
                        <button
                            key={item.id}
                            onClick={() => setTab(item.id)}
                            className={`flex-1 h-7 rounded-[9px] text-[12.5px] transition-all ${
                                tab === item.id
                                    ? "bg-[var(--color-card)] text-[var(--color-ink)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                                    : "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                            }`}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>
                <button
                    onClick={onClose}
                    aria-label={t("common.close")}
                    className="p-1.5 rounded-lg text-[var(--color-ink-muted)] hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)] transition-colors shrink-0"
                >
                    <X size={16} />
                </button>
            </div>

            {tab === "share" && shareStatus === "loading" && <p role="status" className="px-4 py-5 text-sm">{t("common.loading")}</p>}
            {tab === "share" && shareStatus === "error" && (
                <p role="alert" className="px-4 py-5 text-sm">
                    {t("errors.adapter.listShares")} <button className="underline" onClick={() => setShareStatus("loading")}>{t("common.retry")}</button>
                </p>
            )}
            {tab === "share" && shareStatus === "ready" && (
                <div className="px-4 pb-4 space-y-2.5">
                    {collaborators.length > 0 && (
                        <div className="flex items-center gap-2 px-1 pt-0.5">
                            <span className="relative flex h-1.5 w-1.5 shrink-0">
                                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60 animate-ping" />
                                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            </span>
                            <span className="text-[12px] font-medium text-[var(--color-ink)] shrink-0">
                                {t("share.collab.active")}
                            </span>
                            <span className="flex -space-x-1.5 shrink-0">
                                {collaborators.slice(0, 4).map((c) => (
                                    <img
                                        key={c.id}
                                        src={`https://api.dicebear.com/9.x/bottts-neutral/svg?seed=${encodeURIComponent(c.id)}`}
                                        alt={c.name}
                                        className="h-5 w-5 rounded-full border-2 bg-[var(--color-card)]"
                                        style={{ borderColor: c.color }}
                                    />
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
                    )}
                    <section className={cardClass}>
                        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--color-ink)]">
                            <Users size={15} strokeWidth={1.8} className="text-[var(--color-ink-muted)]" />
                            {t("share.inviteTitle")}
                        </div>
                        <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--color-ink-muted)]">
                            {t("share.inviteSubtitle")}
                        </p>
                        <div className="mt-2.5 flex items-center gap-1.5">
                            <input
                                type="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                onKeyDown={(e) => e.key === "Enter" && handleInvite()}
                                placeholder={t("share.emailPlaceholder")}
                                className="flex-1 min-w-0 h-9 px-3 rounded-[9px] border border-[var(--color-border-warm)]/80 bg-[var(--color-card)] text-[12.5px] text-[var(--color-ink)] placeholder-[var(--color-ink-muted)]/60 outline-none transition-colors focus:border-[var(--color-ink)]/25"
                            />
                            <Select
                                value={emailPermission}
                                options={[
                                    { value: "view", label: t("share.permission.view") },
                                    { value: "edit", label: t("share.permission.edit") },
                                ]}
                                onChange={setEmailPermission}
                                ariaLabel={t("share.emailPlaceholder")}
                                className="shrink-0 w-[72px]"
                            />
                            <button
                                onClick={handleInvite}
                                disabled={inviting || !email.trim()}
                                className="h-9 px-3.5 rounded-[9px] bg-[var(--color-ink)] text-[var(--color-paper)] text-[12.5px] font-medium transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-25 shrink-0"
                            >
                                {t("share.share")}
                            </button>
                        </div>
                        {userShares.length > 0 && (
                            <div className="mt-3 space-y-1">
                                {userShares.map((s) => (
                                    <div key={s.id} className="group flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] bg-[var(--color-card)]">
                                        <span className="flex-1 text-[12px] text-[var(--color-ink)] truncate">
                                            {s.shared_with_name || s.shared_with_email}
                                        </span>
                                        {s.token && (
                                            <button
                                                onClick={async () => {
                                                    await copyText(`${window.location.origin}/shared/${s.token}`);
                                                    flashCopied(s.id);
                                                }}
                                                className="p-1 rounded hover:bg-[var(--color-sidebar-active)] text-[var(--color-ink-muted)]/80 hover:text-[var(--color-ink)] transition-colors"
                                                title={t("share.copyLink")}
                                            >
                                                {copied === s.id ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                                            </button>
                                        )}
                                        <span className={badgeClass(s.permission)}>
                                            {s.permission === "edit" ? t("share.permission.edit") : t("share.permission.view")}
                                        </span>
                                        <button
                                            onClick={() => handleRevoke(s.id)}
                                            aria-label={t("common.delete")}
                                            className="p-1 -mr-1 rounded hover:bg-red-500/10 text-[var(--color-ink-muted)]/70 hover:text-red-500 transition-colors"
                                        >
                                            <Trash2 size={12} />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>

                    <section className={cardClass}>
                        <div className="mb-2 text-[11.5px] font-medium text-[var(--color-ink-muted)]">
                            {t("share.inviteLink")}
                        </div>
                        <div className="flex items-center gap-1.5">
                            <Select
                                value={linkMode}
                                options={[
                                    { value: "collab", label: t("share.access.collab"), icon: <Lock size={13} /> },
                                    { value: "view", label: t("share.access.view"), icon: <Globe size={13} /> },
                                    { value: "edit", label: t("share.access.edit"), icon: <Globe size={13} /> },
                                ]}
                                onChange={(v) => handleChangeAccess(v)}
                                leftIcon={linkMode === "collab" ? <Lock size={13} /> : <Globe size={13} />}
                                disabled={linkBusy}
                                ariaLabel={t("share.access.label")}
                                className="flex-1 min-w-0"
                                menuWidth={218}
                            />
                            <button
                                onClick={handleCopyLink}
                                disabled={linkBusy}
                                className="h-9 px-3.5 rounded-[9px] bg-[var(--color-ink)] text-[var(--color-paper)] text-[12.5px] font-medium flex items-center gap-1.5 shrink-0 transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-50"
                            >
                                {copied === "link" ? <Check size={13} /> : <Link2 size={13} />}
                                {t("share.copyInviteLink")}
                            </button>
                        </div>
                        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-[var(--color-ink-muted)]/90">
                            <Info size={12} strokeWidth={1.7} className="shrink-0" />
                            {t("share.access.hint")}
                        </p>
                        {linkShares.length > 0 && (
                            <div className="mt-2.5 pt-2.5 border-t border-[var(--color-border-warm)]/70 space-y-1">
                                {linkShares.map((s) => (
                                    <div key={s.id} className="flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] bg-[var(--color-card)]">
                                        <Link2 size={11} className="text-[var(--color-ink-muted)]/80 shrink-0" />
                                        <span className="flex-1 text-[11.5px] text-[var(--color-ink)] font-mono truncate">
                                            /shared/{s.token?.slice(0, 8)}...
                                        </span>
                                        <span className={badgeClass(s.permission)}>
                                            {s.permission === "edit"
                                                ? t("share.permission.edit")
                                                : s.permission === "collab"
                                                    ? t("share.access.collab")
                                                    : t("share.permission.view")}
                                        </span>
                                        <button
                                            onClick={async () => {
                                                if (s.token) await copyText(`${window.location.origin}/shared/${s.token}`);
                                                flashCopied(s.id);
                                            }}
                                            className="p-1 rounded hover:bg-[var(--color-sidebar-active)] text-[var(--color-ink-muted)]/80 hover:text-[var(--color-ink)] transition-colors"
                                            title={t("share.copyLink")}
                                        >
                                            {copied === s.id ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                                        </button>
                                        <button
                                            onClick={() => handleRevoke(s.id)}
                                            aria-label={t("common.delete")}
                                            className="p-1 -mr-1 rounded hover:bg-red-500/10 text-[var(--color-ink-muted)]/70 hover:text-red-500 transition-colors"
                                        >
                                            <Trash2 size={12} />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>
                </div>
            )}

            {tab === "publish" && (
                <div className="px-4 pb-4">
                    <section className={cardClass}>
                        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--color-ink)]">
                            <Globe size={15} strokeWidth={1.8} className="text-[var(--color-ink-muted)]" />
                            {t("share.publish.heading")}
                        </div>
                        <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--color-ink-muted)]">
                            {t("share.publish.description")}
                        </p>

                        <div className="mt-3 rounded-[12px] border border-[var(--color-border-warm)]/70 bg-[var(--color-card)] shadow-[0_1px_2px_rgba(0,0,0,0.04)] px-3.5 py-3.5">
                            <div className="text-[14px] font-bold tracking-[-0.01em] text-[var(--color-ink)]">
                                {title}
                            </div>
                            {previewLines.length > 0 ? (
                                <div className="mt-2 space-y-1 text-[11px] leading-[1.7] text-[var(--color-ink-muted)]">
                                    {previewLines.map((line, i) => (
                                        <div key={i} className={i === 0 ? "text-[var(--color-ink)]/75" : ""}>{line}</div>
                                    ))}
                                </div>
                            ) : (
                                <div className="mt-3 h-10 rounded-[8px] bg-[var(--color-paper)]/70" />
                            )}
                        </div>

                        <button
                            onClick={handlePublish}
                            disabled={publishing}
                            className="mt-3 w-full h-9 rounded-[9px] bg-[var(--color-ink)] text-[var(--color-paper)] text-[12.5px] font-medium flex items-center justify-center gap-1.5 transition-all hover:opacity-90 active:scale-[0.99] disabled:opacity-30"
                        >
                            {publishing && <Loader2 size={13} className="animate-spin" />}
                            {publishing ? t("share.publish.creating") : isPublished ? t("share.publish.update") : t("share.publish.createLink")}
                        </button>
                        {isPublished ? (
                            <div className="mt-3 space-y-2.5">
                                {profileFailed ? (
                                    <p role="alert" className="text-xs">
                                        {t("settings.publicSection.loadFailed")} <button className="underline" onClick={() => setProfileFailed(false)}>{t("common.retry")}</button>
                                    </p>
                                ) : !profile ? (
                                    <p role="status" className="text-xs">{t("common.loading")}</p>
                                ) : publicUrl ? (
                                    <div className="flex items-center gap-1.5 rounded-[9px] border border-[var(--color-border-warm)]/80 bg-[var(--color-card)] px-3 h-9">
                                        <span className="flex-1 text-[11.5px] text-[var(--color-ink)] truncate font-mono">
                                            {publicUrl.replace(/^https?:\/\//, "")}
                                        </span>
                                        <button
                                            onClick={copyPublicUrl}
                                            className="p-1 rounded hover:bg-[var(--color-sidebar-active)] text-[var(--color-ink-muted)] shrink-0"
                                            title={t("share.publish.copyLink")}
                                        >
                                            {copied === "public" ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                                        </button>
                                        <a
                                            href={publicUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="p-1 rounded hover:bg-[var(--color-sidebar-active)] text-[var(--color-ink-muted)] shrink-0"
                                            title={t("share.publish.open")}
                                        >
                                            <ExternalLink size={13} />
                                        </a>
                                    </div>
                                ) : (
                                    <p className="text-[11.5px] leading-relaxed text-[var(--color-ink-muted)]">
                                        {t("share.publish.usernameBefore")}{" "}
                                        <a href="/settings/public" className="underline">{t("share.publish.publicPageSettings")}</a>{" "}
                                        {t("share.publish.usernameAfter")}
                                    </p>
                                )}
                                <button
                                    onClick={handleUnpublish}
                                    disabled={publishing}
                                    className="text-[11.5px] text-red-500 hover:text-red-600 transition-colors disabled:opacity-50"
                                >
                                    {t("share.publish.unpublish")}
                                </button>
                            </div>
                        ) : isAnonymous && (
                            <p className="mt-3 text-[11px] text-[var(--color-ink-muted)]">{t("share.publish.needAccount")}</p>
                        )}
                    </section>
                </div>
            )}

            {tab === "export" && (
                <div className="px-4 pb-4 space-y-1.5">
                    {([
                        { key: "pdf", label: t("share.export.pdf"), icon: FileDown, action: exportPdfFile },
                        { key: "markdown", label: t("share.export.markdown"), icon: FileText, action: exportMarkdownFile },
                        { key: "print", label: t("share.export.print"), icon: Printer, action: printFile },
                        { key: "image", label: t("share.export.image"), icon: ImageIcon, action: exportImageFile },
                        { key: "word", label: t("share.export.word"), icon: FileType, action: exportWordFile },
                        { key: "email", label: t("share.export.email"), icon: Mail, action: exportEmail },
                        { key: "duplicate", label: t("share.export.duplicate"), icon: Files, action: duplicateNote },
                        { key: "link", label: t("share.export.link"), icon: Link2, action: copyNoteLink },
                    ] as { key: string; label: string; icon: any; action: () => void | Promise<void> }[]).map((item) => {
                        const Icon = item.icon;
                        const busy = exportBusy === item.key;
                        return (
                            <button
                                key={item.key}
                                onClick={item.action}
                                disabled={!!exportBusy}
                                className={rowClass}
                            >
                                {busy
                                    ? <Loader2 size={16} className="animate-spin text-[var(--color-ink-muted)]" />
                                    : item.key === "link" && copied === "export-link"
                                        ? <Check size={16} className="text-emerald-500" />
                                        : <Icon size={16} strokeWidth={1.7} className="text-[var(--color-ink-muted)]" />}
                                <span className="flex-1">{item.label}</span>
                            </button>
                        );
                    })}

                    {showAdvanced && (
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
                                    {copiedAction === item.key
                                        ? <Check size={15} className="text-emerald-500" />
                                        : <Copy size={15} strokeWidth={1.7} className="text-[var(--color-ink-muted)]" />}
                                    <span className="flex-1">{item.label}</span>
                                </button>
                            ))}
                        </div>
                    )}

                    <button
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
    );
}
