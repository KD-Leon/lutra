import { useState, useEffect, useRef, useMemo } from "react";
import { History, RotateCcw, X, Loader2 } from "lucide-react";
import { useAdapter } from "@/context/adapter-context";
import { flushNote } from "@/lib/note-flush";
import type { NoteVersion } from "@/lib/adapter";
import { languageLocales, useLanguage, useT, type TranslationKey, type TranslationParams } from "@/i18n";
import { motion } from "motion/react";
import { popover } from "@/lib/motion";
import { useAuth } from "@/context/auth-context";
import { PersonAvatar } from "./collaborator-avatar";

const seconds = (ts: number) => ts > 1e12 ? ts / 1000 : ts;

function formatTime(
    ts: number,
    t: (key: TranslationKey, params?: Record<string, string | number>) => string,
    language: "en" | "zh",
): string {
    const d = new Date(ts > 1e12 ? ts : ts * 1000);
    if (isNaN(d.getTime())) return t("editor.history.unknown");
    const now = new Date();
    const diff = now.getTime() - d.getTime();
    if (diff < 60_000) return t("editor.history.justNow");
    if (diff < 3600_000) return t("editor.history.minutesAgo", { count: Math.floor(diff / 60_000) });
    if (diff < 86400_000) return t("editor.history.hoursAgo", { count: Math.floor(diff / 3600_000) });
    const sameYear = d.getFullYear() === now.getFullYear();
    return new Intl.DateTimeFormat(languageLocales[language], {
        month: "short",
        day: "numeric",
        ...(sameYear ? {} : { year: "numeric" }),
        hour: "numeric",
        minute: "2-digit",
        hour12: language === "en",
    }).format(d);
}

function clockTime(ts: number, language: "en" | "zh"): string {
    const d = new Date(ts > 1e12 ? ts : ts * 1000);
    if (isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat(languageLocales[language], {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    }).format(d);
}

function createdByLabel(
    v: NoteVersion,
    t: (key: TranslationKey, params?: TranslationParams) => string,
): string | null {
    if (v.summary === "Auto-backup before AI edit") return t("editor.history.autoBackupAiEdit");
    if (v.summary === "Auto-backup before restore") return t("editor.history.autoBackupRestore");
    if (v.summary === "Restored version") return t("editor.history.restoredVersion");
    if (v.kind === "session") return t("editor.history.editingSession");
    if (v.kind === "backup") return t("editor.history.backup");
    if (v.kind === "restore") return t("editor.history.restored");
    if (v.kind === "merge") return null;
    if (!v.created_by || v.created_by === "system") return null;
    if (v.created_by === "auto-backup") return t("editor.history.backup");
    if (v.created_by === "restore") return t("editor.history.restored");
    return v.created_by;
}

export function NoteHistory({ noteId, shareToken, canRestore = true, since, onShowChanges, saveGuardRef, onContentReset, onClose }: {
    noteId: string;
    shareToken?: string;
    canRestore?: boolean;
    since?: number | null;
    onShowChanges?: () => void;
    saveGuardRef: React.MutableRefObject<boolean>;
    onContentReset: () => Promise<void>;
    onClose: () => void;
}) {
    const t = useT();
    const language = useLanguage();
    const adapter = useAdapter();
    const { user } = useAuth();
    const [versions, setVersions] = useState<NoteVersion[]>([]);
    const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
    const [restoringId, setRestoringId] = useState<string | null>(null);
    const [restoreFailed, setRestoreFailed] = useState(false);
    const panelRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let active = true;
        setStatus("loading");
        adapter.getNoteHistory(noteId, shareToken).then((items) => {
            if (!active) return;
            setVersions(items);
            setStatus("ready");
        }).catch(() => {
            if (active) setStatus("failed");
        });
        return () => { active = false; };
    }, [noteId, shareToken, adapter]);

    useEffect(() => {
        const onPointerDown = (e: MouseEvent) => {
            const target = e.target as HTMLElement | null;
            if (panelRef.current?.contains(target)) return;
            if (target?.closest("[data-history-trigger]")) return;
            onClose();
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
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

    const handleRestore = async (version: NoteVersion) => {
        if (restoringId) return;
        setRestoreFailed(false);
        setRestoringId(version.id);
        try {
            await flushNote(noteId);
            saveGuardRef.current = true;
            await adapter.restoreVersion(noteId, version.id);
            await onContentReset();
        } catch {
            saveGuardRef.current = false;
            setRestoreFailed(true);
        } finally {
            setRestoringId(null);
        }
    };

    const dateGroups = useMemo(() => {
        const groups = new Map<string, { label: string; items: NoteVersion[] }>();
        const now = new Date();
        const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        const todayStart = startOfDay(now);
        const yesterdayStart = todayStart - 86400000;
        for (const v of versions) {
            if (since && seconds(v.created_at) > since) {
                const label = t("collab.sinceLastVisit");
                if (!groups.has("new")) groups.set("new", { label, items: [] });
                groups.get("new")!.items.push(v);
                continue;
            }
            const d = new Date(v.created_at > 1e12 ? v.created_at : v.created_at * 1000);
            const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
            const dayStart = startOfDay(d);
            let label: string;
            if (dayStart === todayStart) label = t("editor.history.today");
            else if (dayStart === yesterdayStart) label = t("editor.history.yesterday");
            else label = new Intl.DateTimeFormat(languageLocales[language], {
                month: "short",
                day: "numeric",
                ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
            }).format(d);
            if (!groups.has(key)) groups.set(key, { label, items: [] });
            groups.get(key)!.items.push(v);
        }
        return [...groups.entries()].map(([key, group]) => ({ ...group, fresh: key === "new" }));
    }, [versions, language, t, since]);

    const authorNames = (v: NoteVersion) => {
        const names = (v.authors ?? []).map((a) => a.id === user?.id ? t("collab.you") : a.name || t("share.visitor"));
        if (names.length > 2) return t("collab.andMore", { name: names[0]!, count: language === "zh" ? names.length : names.length - 1 });
        return names.join(language === "zh" ? "、" : ", ");
    };

    return (
        <motion.div
            ref={panelRef}
            role="dialog"
            aria-label={t("editor.history.title")}
            variants={popover}
            initial="hidden"
            animate="show"
            className="fixed z-50 top-14 right-3 sm:right-5 flex w-[320px] max-w-[calc(100vw-1.5rem)] origin-top-right flex-col overflow-hidden rounded-[12px] border border-line bg-[var(--color-card)] shadow-floating"
        >
            {/* Header */}
            <div className="ui-dialog-head min-h-10 pl-3 pr-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                    <History size={14} strokeWidth={1.7} className="text-[var(--color-ink-muted)] shrink-0" />
                    <h2 className="text-[13px]">
                        {t("editor.history.title")}
                    </h2>
                </div>
                <button
                    onClick={onClose}
                    aria-label={t("common.close")}
                    className="ui-icon-btn"
                >
                    <X size={15} strokeWidth={1.7} />
                </button>
            </div>

            {/* Version timeline */}
            <div className="max-h-[340px] overflow-y-auto overscroll-contain p-1.5">
                {restoreFailed && <p role="alert" className="px-2 py-1.5 text-xs text-[var(--color-danger)]">{t("errors.adapter.restoreVersion")}</p>}
                {status === "failed" ? (
                    <p role="alert" className="px-2 py-4 text-xs text-[var(--color-danger)]">{t("errors.adapter.fetchHistory")}</p>
                ) : status === "loading" ? (
                    <div className="py-8 flex items-center justify-center gap-2 text-[12px] text-[var(--color-ink-muted)]">
                        <Loader2 size={13} className="animate-spin" />
                        {t("editor.history.loading")}
                    </div>
                ) : versions.length === 0 ? (
                    <div className="px-3 py-6 text-center">
                        <p className="text-[13px] font-medium text-[var(--color-ink)]">{t("editor.history.noHistory")}</p>
                        <p className="mt-1 text-[11.5px] text-[var(--color-ink-muted)]">{t("editor.history.emptyHint")}</p>
                    </div>
                ) : (
                    dateGroups.map((group) => (
                        <div key={group.label} className="mb-2 last:mb-0">
                            <div className={`flex items-center gap-1.5 px-2 pb-1 pt-1.5 text-[11.5px] font-medium ${group.fresh ? "text-[var(--color-ink)]" : "text-[var(--color-ink-muted)]"}`}>
                                {group.fresh && <span aria-hidden className="size-1.5 rounded-full bg-amber-500" />}
                                <span className="flex-1">{group.label}</span>
                                {group.fresh && onShowChanges && (
                                    <button type="button" onClick={onShowChanges} className="rounded px-1 text-[var(--color-accent)] hover:bg-hover">{t("collab.showChanges")}</button>
                                )}
                            </div>
                            <div className="relative">
                                <div className="absolute bottom-4 left-[11px] top-4 w-px bg-line" />
                                {group.items.map((v) => {
                                    const authors = v.authors ?? [];
                                    const tag = authors.length && v.kind === "session" ? null : createdByLabel(v, t);
                                    const isRestoring = restoringId === v.id;
                                    const secondary = [authorNames(v), formatTime(v.created_at, t, language), tag]
                                        .filter(Boolean)
                                        .join(" · ");
                                    return (
                                        <div
                                            key={v.id}
                                            className="group relative flex items-start rounded-md py-1.5 pl-6 pr-2 transition-colors duration-100 hover:bg-hover focus-within:bg-hover"
                                        >
                                            <span className={`absolute left-2 top-[11px] size-[7px] rounded-full border ${group.fresh ? "border-amber-500 bg-amber-500" : "border-[var(--color-ink-muted)] bg-[var(--color-card)] group-hover:bg-[var(--color-ink)]"}`} />
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-[13px] font-medium text-[var(--color-ink)] truncate">
                                                        {v.kind === "merge" ? t("editor.history.backup") : v.title || t("common.untitled")}
                                                    </span>
                                                    <span className="text-[11px] text-[var(--color-ink-muted)] tabular-nums shrink-0">
                                                        {clockTime(v.created_at, language)}
                                                    </span>
                                                </div>
                                                <div className="mt-0.5 flex items-center justify-between gap-2 min-h-[18px]">
                                                    <span className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-[var(--color-ink-muted)]">
                                                        {authors.length > 0 && (
                                                            <span className="flex shrink-0 -space-x-1">
                                                                {authors.slice(0, 3).map((a) => <PersonAvatar key={a.id} id={a.id} name={a.name} image={a.image} size={14} />)}
                                                            </span>
                                                        )}
                                                        <span className="truncate">{secondary}</span>
                                                    </span>
                                                    {canRestore && <button
                                                        onClick={() => handleRestore(v)}
                                                        disabled={!!restoringId}
                                                        data-tip={t("editor.history.restore")}
                                                        aria-label={t("editor.history.restore")}
                                                        className={`ui-icon-btn size-5 rounded hover:bg-pressed ${isRestoring ? "" : "pointer-fine:opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
                                                    >
                                                        {isRestoring
                                                            ? <Loader2 size={12} className="animate-spin" />
                                                             : <RotateCcw size={12} />}
                                                    </button>}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    ))
                )}
            </div>
        </motion.div>
    );
}
