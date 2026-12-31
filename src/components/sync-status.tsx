import { useSyncExternalStore } from "react";
import { CloudCheck, CloudOff, Loader2, RefreshCw } from "lucide-react";
import { useOnlineStatus } from "@/lib/online-status";
import { useT } from "@/i18n";
import { visibleSaveState, type WriteState } from "@/lib/note-flush";
import type { KernProvider } from "@/lib/yjs-provider";

export function SaveIndicator({ saveState, provider, retry }: { saveState: WriteState; provider: KernProvider; retry: () => void }) {
    const t = useT();
    const sync = useSyncExternalStore(provider.subscribe, provider.syncState);
    const state = visibleSaveState(saveState, sync, useOnlineStatus());
    if (state === "idle") return null;
    const failed = state === "error" || state === "interrupted";
    const busy = !failed && state !== "saved" && state !== "offline";
    const Icon = busy ? Loader2 : state === "saved" ? CloudCheck : CloudOff;
    return (
        <div role="status" className="flex items-center gap-1.5 rounded-full bg-[var(--color-card)] px-2 py-1 text-xs text-[var(--color-ink-muted)]">
            <Icon aria-hidden size={14} className={busy ? "motion-safe:animate-spin" : undefined} />
            {t(state === "error" ? "editor.save.failed" : state === "offline" ? "editor.status.offline" : `editor.save.${state}`)}
            {failed && <button type="button" onClick={retry} className="ui-btn ui-btn-soft pointer-events-auto">
                <RefreshCw size={12} />{t("common.retry")}
            </button>}
        </div>
    );
}

export function OfflineBanner() {
    const t = useT();
    const online = useOnlineStatus();

    if (online) return null;

    return (
        <div role="status" className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-[10px] border border-line bg-[var(--color-card)] px-3 py-2 text-xs font-medium text-[var(--color-ink)] shadow-floating animate-in-up">
            <CloudOff size={16} aria-hidden />
            <span>{t("editor.save.offlineBanner")}</span>
        </div>
    );
}

export function StorageBadge({ syncMode }: { syncMode?: "cloud" | "local" }) {
    const t = useT();
    const online = useOnlineStatus();

    if (!online) {
        return (
            <span className="ui-badge mr-1 bg-amber-500/10 text-amber-700 dark:text-amber-400">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M1 1l22 22M16.72 11.06A10.94 10.94 0 0 1 19 12.55M5 12.55a10.94 10.94 0 0 1 5.17-2.39M10.71 5.05A16 16 0 0 1 22.56 9M1.42 9a15.91 15.91 0 0 1 4.7-2.88M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01" />
                </svg>
                {t("editor.status.offline")}
            </span>
        );
    }

    if (syncMode === "local") {
        return (
            <span className="ui-badge mr-1">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <rect x="2" y="2" width="20" height="8" rx="2" /><rect x="2" y="14" width="20" height="8" rx="2" />
                </svg>
                {t("editor.status.local")}
            </span>
        );
    }

    return null;
}
