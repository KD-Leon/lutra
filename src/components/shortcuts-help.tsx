import { useState } from "react";
import { useHotkeys, isMac } from "@/lib/hotkeys";
import { useT } from "@/i18n";
import { Dialog } from "./dialog";

const mod = isMac ? "\u2318" : "Ctrl";

export function ShortcutsHelp() {
    const [open, setOpen] = useState(false);
    const t = useT();

    const shortcutSections = [
        {
            title: t("shortcuts.global.title"),
            shortcuts: [
                { keys: `${mod}+K`, desc: t("shortcuts.global.commandPalette") },
                { keys: `${mod}+D`, desc: t("shortcuts.global.toggleDarkMode") },
                { keys: `${mod}+\\`, desc: t("shortcuts.global.toggleSidebar") },
                { keys: "?", desc: t("shortcuts.global.showShortcuts") },
            ],
        },
        {
            title: t("shortcuts.home.title"),
            shortcuts: [
                { keys: "N", desc: t("shortcuts.home.newNote") },
                { keys: "J / \u2193", desc: t("shortcuts.home.selectNext") },
                { keys: "K / \u2191", desc: t("shortcuts.home.selectPrevious") },
                { keys: "Enter", desc: t("shortcuts.home.openSelected") },
                { keys: "X", desc: t("shortcuts.home.deleteSelected") },
                { keys: "/", desc: t("shortcuts.home.focusSearch") },
                { keys: "S", desc: t("shortcuts.home.cycleSort") },
                { keys: "F", desc: t("shortcuts.home.newFolder") },
                { keys: t("shortcuts.home.goAllNotesKeys"), desc: t("shortcuts.home.goAllNotes") },
            ],
        },
        {
            title: t("shortcuts.editor.title"),
            shortcuts: [
                { keys: "Esc", desc: t("shortcuts.editor.backToNotes") },
                { keys: `${mod}+S`, desc: t("shortcuts.editor.saveNote") },
                { keys: "/", desc: t("shortcuts.editor.slashCommands") },
            ],
        },
        {
            title: t("shortcuts.formatting.title"),
            shortcuts: [
                { keys: `${mod}+B`, desc: t("shortcuts.formatting.bold") },
                { keys: `${mod}+I`, desc: t("shortcuts.formatting.italic") },
                { keys: `${mod}+U`, desc: t("shortcuts.formatting.underline") },
                { keys: `${mod}+Shift+X`, desc: t("shortcuts.formatting.strikethrough") },
                { keys: `${mod}+E`, desc: t("shortcuts.formatting.code") },
            ],
        },
    ];

    useHotkeys([
        { key: "shift+/", handler: () => setOpen((o) => !o) }, // ? key
    ]);

    return (
        <Dialog open={open} onClose={() => setOpen(false)} title={t("shortcuts.title")} panelClassName="w-full max-w-md overflow-hidden">
                <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--color-border-warm)]">
                    <h2 className="text-[15px] font-semibold text-[var(--color-ink)]">{t("shortcuts.title")}</h2>
                    <button onClick={() => setOpen(false)} aria-label={t("common.close")} className="text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] transition-colors">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                    </button>
                </div>
                <div className="max-h-[60vh] overflow-y-auto px-6 py-4 space-y-5">
                    {shortcutSections.map((section) => (
                        <div key={section.title}>
                            <h3 className="text-[10px] font-medium uppercase tracking-widest text-[var(--color-ink-muted)] mb-2">
                                {section.title}
                            </h3>
                            <div className="space-y-1">
                                {section.shortcuts.map((s) => (
                                    <div key={s.keys} className="flex items-center justify-between py-1.5">
                                        <span className="text-sm text-[var(--color-ink)]">{s.desc}</span>
                                        <kbd className="text-[11px] px-2 py-0.5 rounded border border-[var(--color-border-warm)] bg-[var(--color-paper)] text-[var(--color-ink-muted)] font-mono whitespace-nowrap">
                                            {s.keys}
                                        </kbd>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
                <div className="px-6 py-3 border-t border-[var(--color-border-warm)] text-center">
                    <p className="text-[11px] text-[var(--color-ink-muted)]">
                        {t("shortcuts.toggleHintBefore")}{" "}
                        <kbd className="px-1 py-px rounded border border-[var(--color-border-warm)] font-mono text-[10px]">?</kbd>{" "}
                        {t("shortcuts.toggleHintAfter")}
                    </p>
                </div>
        </Dialog>
    );
}
