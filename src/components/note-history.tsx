import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { History, RotateCcw, X, GitBranch, Plus, Trash2, GitMerge, Check, Loader2 } from "lucide-react";
import { useAdapter } from "@/context/adapter-context";
import { flushNote } from "@/lib/note-flush";
import type { NoteVersion, NoteBranch, NoteTree } from "@/lib/adapter";
import { languageLocales, useLanguage, useT, type TranslationKey, type TranslationParams } from "@/i18n";
import { motion } from "motion/react";
import { popover } from "@/lib/motion";

// Stable branch colors that work on both light and dark
const BRANCH_COLORS = [
    "var(--color-accent)",
    "#8B5CF6",
    "#F59E0B",
    "#EC4899",
    "#14B8A6",
    "#F97316",
    "#6366F1",
    "#EF4444",
];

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
    if (v.summary) {
        if (v.summary.startsWith("Editing session")) return t("editor.history.editingSession");
        if (v.summary === "Auto-backup before branch checkout") return t("editor.history.autoBackupCheckout");
        if (v.summary === "Auto-backup before merge") return t("editor.history.autoBackupMerge");
        if (v.summary === "Auto-backup before restore") return t("editor.history.autoBackupRestore");
        if (v.summary === "Restored version") return t("editor.history.restoredVersion");
        if (v.summary.startsWith("Merged ")) return t("editor.history.merged", { branch: v.summary.slice(7) });
        return v.summary;
    }
    if (v.kind === "session") return t("editor.history.editingSession");
    if (v.kind === "backup") return t("editor.history.backup");
    if (v.kind === "restore") return t("editor.history.restored");
    if (v.kind === "merge") return t("editor.history.merge");
    if (!v.created_by || v.created_by === "system") return null;
    if (v.created_by === "auto-backup") return t("editor.history.backup");
    if (v.created_by === "restore") return t("editor.history.restored");
    return v.created_by;
}

/** Compact dropdown showing branches + version history; restore inline. */
export function NoteHistory({ noteId, saveGuardRef, onContentReset, onClose }: {
    noteId: string;
    currentContent: string;
    saveGuardRef: React.MutableRefObject<boolean>;
    onContentReset: () => Promise<void>;
    onClose: () => void;
}) {
    const t = useT();
    const language = useLanguage();
    const adapter = useAdapter();
    const [tree, setTree] = useState<NoteTree | null>(null);
    const [loading, setLoading] = useState(true);
    const [restoringId, setRestoringId] = useState<string | null>(null);
    const [newBranchName, setNewBranchName] = useState("");
    const [showNewBranch, setShowNewBranch] = useState(false);
    const branchInputRef = useRef<HTMLInputElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);

    const loadTree = useCallback(() => {
        adapter.getNoteTree(noteId).then((t) => {
            setTree(t);
            setLoading(false);
        }).catch(() => setLoading(false));
    }, [noteId, adapter]);

    useEffect(() => { loadTree(); }, [loadTree]);

    useEffect(() => {
        if (showNewBranch) branchInputRef.current?.focus();
    }, [showNewBranch]);

    // Dropdown behaviour: outside click / Escape closes (Escape first closes
    // the inline branch input if it is open).
    useEffect(() => {
        const onPointerDown = (e: MouseEvent) => {
            const target = e.target as HTMLElement | null;
            if (panelRef.current?.contains(target)) return;
            if (target?.closest("[data-history-trigger]")) return;
            onClose();
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            if (showNewBranch) {
                e.preventDefault();
                e.stopImmediatePropagation();
                setShowNewBranch(false);
                setNewBranchName("");
                return;
            }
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
    }, [onClose, showNewBranch]);

    const branches = tree?.branches || [];
    const versions = tree?.versions || [];
    const currentBranch = branches.find((b) => b.is_current);

    const branchMap = useMemo(() => {
        const m = new Map<string, NoteBranch>();
        branches.forEach(b => m.set(b.id, b));
        return m;
    }, [branches]);

    const branchColorMap = useMemo(() => {
        const m = new Map<string, string>();
        const sorted = [...branches].sort((a, b) => {
            if (a.is_default) return -1;
            if (b.is_default) return 1;
            return a.created_at - b.created_at;
        });
        sorted.forEach((b, i) => m.set(b.id, BRANCH_COLORS[i % BRANCH_COLORS.length]));
        return m;
    }, [branches]);

    const headMap = useMemo(() => {
        const m = new Map<string, NoteBranch>();
        branches.forEach(b => {
            if (b.head_version_id) m.set(b.head_version_id, b);
        });
        return m;
    }, [branches]);

    const versionLabels = useMemo(() => {
        const labels = new Map<string, string>();
        const byBranch = new Map<string, NoteVersion[]>();
        for (const v of versions) {
            const bid = v.branch_id || "";
            if (!byBranch.has(bid)) byBranch.set(bid, []);
            byBranch.get(bid)!.push(v);
        }
        for (const [, bVersions] of byBranch) {
            const ordered = [...bVersions].reverse();
            ordered.forEach((v, i) => {
                labels.set(v.id, i === 0 ? t("editor.history.base") : `v${i}`);
            });
        }
        return labels;
    }, [versions, t]);

    const handleRestore = async (version: NoteVersion) => {
        if (restoringId) return;
        setRestoringId(version.id);
        try {
            await flushNote(noteId);
            saveGuardRef.current = true;
            await adapter.restoreVersion(noteId, version.id);
            await onContentReset();
        } catch (e) {
            saveGuardRef.current = false;
            console.error("Restore failed:", e);
        } finally {
            setRestoringId(null);
        }
    };

    const handleCreateBranch = async () => {
        if (!newBranchName.trim()) return;
        try {
            await flushNote(noteId);
            await adapter.createBranch(noteId, newBranchName.trim());
            setNewBranchName("");
            setShowNewBranch(false);
            loadTree();
        } catch (e: any) {
            console.error("Create branch failed:", e);
        }
    };

    const handleCheckout = async (branch: NoteBranch) => {
        if (branch.is_current) return;
        try {
            await flushNote(noteId);
            saveGuardRef.current = true;
            await adapter.checkoutBranch(noteId, branch.id);
            await onContentReset();
        } catch (e) {
            saveGuardRef.current = false;
            console.error("Checkout failed:", e);
        }
    };

    const handleDeleteBranch = async (branch: NoteBranch) => {
        try {
            await adapter.deleteBranch(noteId, branch.id);
            loadTree();
        } catch (e) { console.error("Delete branch failed:", e); }
    };

    const handleMerge = async (branch: NoteBranch) => {
        try {
            await flushNote(noteId);
            saveGuardRef.current = true;
            await adapter.mergeBranch(noteId, branch.id);
            await onContentReset();
        } catch (e) {
            saveGuardRef.current = false;
            console.error("Merge failed:", e);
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

            {/* Branch toolbar */}
            <div className="px-4 pb-2.5 border-b border-[var(--color-border-warm)]/70">
                <div className="flex items-center gap-1.5">
                    <GitBranch size={13} className="text-[var(--color-ink-muted)] shrink-0" />
                    <div className="flex-1 min-w-0 flex items-center gap-2.5 overflow-x-auto">
                        {branches.map((branch) => (
                            <div key={branch.id} className="group inline-flex items-center gap-1 shrink-0 text-[13px]">
                                <button
                                    onClick={() => handleCheckout(branch)}
                                    disabled={!!branch.is_current}
                                    className={`transition-colors ${
                                        branch.is_current
                                            ? "font-medium text-[var(--color-ink)] cursor-default"
                                            : "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer"
                                    }`}
                                >
                                    {branch.name}
                                </button>
                                {!branch.is_current && (
                                    <span className="hidden group-hover:inline-flex items-center gap-0.5">
                                        <button
                                            onClick={() => handleMerge(branch)}
                                            className="flex h-4 w-4 items-center justify-center rounded-[4px] text-[var(--color-ink-muted)] hover:bg-[var(--color-paper)] hover:text-[var(--color-ink)]"
                                            title={t("editor.history.mergeInto", { branch: currentBranch?.name || t("editor.history.current") })}
                                        >
                                            <GitMerge size={10} />
                                        </button>
                                        {!branch.is_default && (
                                            <button
                                                onClick={() => handleDeleteBranch(branch)}
                                                className="flex h-4 w-4 items-center justify-center rounded-[4px] text-[var(--color-ink-muted)] hover:bg-[var(--color-paper)] hover:text-red-500"
                                                title={t("editor.history.deleteBranch")}
                                            >
                                                <Trash2 size={10} />
                                            </button>
                                        )}
                                    </span>
                                )}
                            </div>
                        ))}
                    </div>
                    <button
                        onClick={() => { setShowNewBranch(!showNewBranch); setNewBranchName(""); }}
                        className="flex h-6 w-6 items-center justify-center rounded-[5px] text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-paper)] hover:text-[var(--color-ink)] shrink-0"
                        title={t("editor.history.newBranch")}
                    >
                        {showNewBranch ? <X size={12} /> : <Plus size={13} />}
                    </button>
                </div>
                {showNewBranch && (
                    <div className="relative mt-2">
                        <input
                            ref={branchInputRef}
                            type="text"
                            value={newBranchName}
                            onChange={(e) => setNewBranchName(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") handleCreateBranch();
                                if (e.key === "Escape") {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setShowNewBranch(false);
                                    setNewBranchName("");
                                }
                            }}
                            placeholder={t("editor.history.branchName")}
                            className="w-full h-7 text-[12px] px-2 pr-7 rounded-[5px] border border-[var(--color-border-warm)] bg-[var(--color-paper)]/60 text-[var(--color-ink)] font-mono outline-none transition-colors focus:border-[var(--color-ink)]/25 placeholder:text-[var(--color-ink-muted)]/50"
                        />
                        {newBranchName.trim() && (
                            <button
                                onClick={handleCreateBranch}
                                className="absolute right-1 top-1/2 -translate-y-1/2 flex h-5 w-5 items-center justify-center rounded-[4px] text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)] transition-colors"
                            >
                                <Check size={12} />
                            </button>
                        )}
                    </div>
                )}
            </div>

            {/* Version timeline */}
            <div className="max-h-[320px] overflow-y-auto px-3 pb-3 pt-2.5">
                {loading ? (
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
                                    const headBranch = headMap.get(v.id);
                                    const branchName = v.branch_id ? branchMap.get(v.branch_id)?.name : undefined;
                                    const color = v.branch_id ? branchColorMap.get(v.branch_id) : "var(--color-ink-muted)";
                                    const label = versionLabels.get(v.id) || v.id.slice(0, 7);
                                    const tag = createdByLabel(v, t);
                                    const isRestoring = restoringId === v.id;
                                    const secondary = [formatTime(v.created_at, t, language), tag, branches.length > 1 ? branchName : null]
                                        .filter(Boolean)
                                        .join(" · ");
                                    return (
                                        <div
                                            key={v.id}
                                            className="group relative flex items-start pl-[19px] pr-1 py-2 rounded-[6px] transition-colors hover:bg-[var(--color-paper)]/60"
                                        >
                                            <span
                                                className={`absolute left-[3px] top-[13px] h-[7px] w-[7px] rounded-full ${headBranch ? "" : "border-[1.5px] bg-[var(--color-card)]"}`}
                                                style={{
                                                    backgroundColor: headBranch ? color : undefined,
                                                    borderColor: headBranch ? undefined : color,
                                                }}
                                            />
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-[13px] font-medium text-[var(--color-ink)] truncate">
                                                        {headBranch ? t("editor.history.currentVersion") : label}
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
                                                        className="flex h-5 w-5 items-center justify-center rounded-[4px] text-[var(--color-ink-muted)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all hover:bg-[var(--color-paper)] hover:text-[var(--color-ink)] disabled:opacity-40 shrink-0"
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
