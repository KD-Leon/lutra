import { useState, useEffect, useRef, useMemo } from "react";
import { History, RotateCcw, X, Loader2 } from "lucide-react";
import { useAdapter } from "@/context/adapter-context";
import { flushNote } from "@/lib/note-flush";
import type { NoteVersion } from "@/lib/adapter";
import { languageLocales, useLanguage, useT, type TranslationKey, type TranslationParams } from "@/i18n";
import { motion } from "motion/react";
import { popover } from "@/lib/motion";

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

export function NoteHistory({ noteId, saveGuardRef, onContentReset, onClose }: {
    noteId: string;
    saveGuardRef: React.MutableRefObject<boolean>;
    onContentReset: () => Promise<void>;
    onClose: () => void;
}) {
    const t = useT();
    const language = useLanguage();
    const adapter = useAdapter();
    const [versions, setVersions] = useState<NoteVersion[]>([]);
    const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
    const [restoringId, setRestoringId] = useState<string | null>(null);
    const [restoreFailed, setRestoreFailed] = useState(false);
    const panelRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let active = true;
        setStatus("loading");
        adapter.getNoteHistory(noteId).then((items) => {
            if (!active) return;
            setVersions(items);
            setStatus("ready");
        }).catch(() => {
            if (active) setStatus("failed");
        });
        return () => { active = false; };
    }, [noteId, adapter]);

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
        return [...groups.values()];
    }, [versions, language, t]);

    return (
        <motion.div
            ref={panelRef}
            role="dialog"
            aria-label={t("editor.history.title")}
            variants={popover}
            initial="hidden"
            animate="show"
            className="fixed z-50 top-[3.25rem] right-3 sm:right-5 w-[336px] max-w-[calc(100vw-1.5rem)] rounded-[12px] border border-[var(--color-border-warm)] bg-[var(--color-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)] origin-top-right flex flex-col overflow-hidden"
        >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
                <div className="flex items-center gap-1.5 min-w-0">
                    <History size={15} strokeWidth={1.7} className="text-[var(--color-ink-muted)] shrink-0" />
                    <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--color-ink)]">
                        {t("editor.history.title")}
                    </h2>
                </div>
                <button
                    onClick={onClose}
                    aria-label={t("common.close")}
                    className="flex h-6 w-6 items-center justify-center rounded-[5px] text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-paper)] hover:text-[var(--color-ink)] shrink-0"
                >
                    <X size={15} strokeWidth={1.7} />
                </button>
            </div>

            {/* Version timeline */}
            <div className="max-h-[320px] overflow-y-auto px-3 pb-3 pt-2.5">
                {restoreFailed && <p role="alert">{t("errors.adapter.restoreVersion")}</p>}
                {status === "failed" ? (
                    <p role="alert">{t("errors.adapter.fetchHistory")}</p>
                ) : status === "loading" ? (
                    <div className="py-8 flex items-center justify-center gap-2 text-[12px] text-[var(--color-ink-muted)]">
                        <Loader2 size={13} className="animate-spin" />
                        {t("editor.history.loading")}
                    </div>
                ) : versions.length === 0 ? (
                    <div className="px-1 py-5">
                        <p className="text-[13px] text-[var(--color-ink)]/80">{t("editor.history.noHistory")}</p>
                        <p className="mt-1 text-[11.5px] text-[var(--color-ink-muted)]">{t("editor.history.emptyHint")}</p>
                    </div>
                ) : (
                    dateGroups.map((group) => (
                        <div key={group.label} className="mb-2 last:mb-0">
                            <div className="px-1 mb-1 text-[11px] font-medium text-[var(--color-ink-muted)]">
                                {group.label}
                            </div>
                            <div className="relative">
                                <div className="absolute left-[6px] top-[12px] bottom-[12px] w-px bg-[var(--color-border-warm)]" />
                                {group.items.map((v) => {
                                    const tag = createdByLabel(v, t);
                                    const isRestoring = restoringId === v.id;
                                    const secondary = [formatTime(v.created_at, t, language), tag]
                                        .filter(Boolean)
                                        .join(" · ");
                                    return (
                                        <div
                                            key={v.id}
                                            className="group relative flex items-start pl-[19px] pr-1 py-2 rounded-[6px] transition-colors hover:bg-[var(--color-paper)]/60"
                                        >
                                            <span className="absolute left-[3px] top-[13px] h-[7px] w-[7px] rounded-full bg-[var(--color-ink-muted)]" />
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
                                                    <span className="text-[11.5px] text-[var(--color-ink-muted)] truncate">
                                                        {secondary}
                                                    </span>
                                                    <button
                                                        onClick={() => handleRestore(v)}
                                                        disabled={!!restoringId}
                                                        title={t("editor.history.restore")}
                                                        aria-label={t("editor.history.restore")}
                                                        className="flex h-5 w-5 items-center justify-center rounded-[4px] text-[var(--color-ink-muted)] sm:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all hover:bg-[var(--color-paper)] hover:text-[var(--color-ink)] disabled:opacity-40 shrink-0"
                                                    >
                                                        {isRestoring
                                                            ? <Loader2 size={11} className="animate-spin" />
                                                            : <RotateCcw size={11} />}
                                                    </button>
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
