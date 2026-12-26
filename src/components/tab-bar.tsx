import { useTabs } from "@/context/tabs-context";
import { X } from "lucide-react";
import { useT } from "@/i18n";
import { isDefaultNoteTitle } from "@/lib/note-preview";

export function TabBar() {
    const { tabs, activeTabId, switchTab, closeTab } = useTabs();
    const t = useT();

    if (tabs.length <= 1) {
        return (
            <div className="h-9 w-full shrink-0" data-tauri-drag-region />
        );
    }

    return (
        <div
            className="h-9 w-full shrink-0 flex items-center gap-1 px-2 border-b border-[var(--color-border-warm)]/40"
            data-tauri-drag-region
        >
            {tabs.map(tab => {
                const isActive = tab.id === activeTabId;
                const title = tab.titleKey
                    ? t(tab.titleKey)
                    : isDefaultNoteTitle(tab.title)
                        ? t("common.untitled")
                        : tab.title.trim();
                return (
                    <button
                        key={tab.id}
                        onClick={() => switchTab(tab.id)}
                        onMouseDown={(e) => {
                            if (e.button === 1 && tab.id !== "home") {
                                e.preventDefault();
                                closeTab(tab.id);
                            }
                        }}
                        className={`group relative flex items-center gap-1.5 h-7 px-2.5 max-w-[168px] text-[12px] rounded-full transition-colors shrink-0 ${
                            isActive
                                ? "bg-[var(--color-card)] text-[var(--color-ink)] font-medium shadow-sm"
                                : "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)]/50"
                        }`}
                    >
                        <span className="truncate">{title}</span>
                        {tab.id !== "home" && (
                            <span
                                onClick={(e) => { e.stopPropagation(); closeTab(tab.id); }}
                                className="shrink-0 w-3.5 h-3.5 flex items-center justify-center rounded-full opacity-0 group-hover:opacity-100 hover:bg-[var(--color-border-warm)] transition-all"
                            >
                                <X size={9} />
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}
