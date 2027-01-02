import { useEffect, useState } from "react";
import { useHotkeys, isMac } from "@/lib/hotkeys";
import { useT } from "@/i18n";
import { X } from "lucide-react";
import { Dialog } from "./dialog";

const mod = isMac ? "\u2318" : "Ctrl";

const OPEN_EVENT = "kern:open-shortcuts";
export const openShortcuts = () => window.dispatchEvent(new Event(OPEN_EVENT));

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
                { keys: "G", desc: t("shortcuts.home.goAllNotes") },
            ],
        },
        {
            title: t("shortcuts.editor.title"),
            shortcuts: [
                { keys: "Esc", desc: t("shortcuts.editor.backToNotes") },
                { keys: `${mod}+S`, desc: t("shortcuts.editor.saveNote") },
                { keys: `${mod}+F`, desc: t("editor.find.title") },
                { keys: `${mod}+${isMac ? "⌥" : "Alt"}+F`, desc: t("shortcuts.editor.replace") },
                { keys: `${mod}+Shift+↑/↓`, desc: t("shortcuts.editor.moveBlocks") },
                { keys: "/", desc: t("shortcuts.editor.slashCommands") },
            ],
        },
        {
            title: t("shortcuts.formatting.title"),
            shortcuts: [
                { keys: `${mod}+B`, desc: t("shortcuts.formatting.bold") },
                { keys: `${mod}+I`, desc: t("shortcuts.formatting.italic") },
                { keys: `${mod}+U`, desc: t("shortcuts.formatting.underline") },
                { keys: `${mod}+Shift+S`, desc: t("shortcuts.formatting.strikethrough") },
                { keys: `${mod}+E`, desc: t("shortcuts.formatting.code") },
            ],
        },
    ];

    useHotkeys([
        { key: "shift+?", page: !open, handler: () => setOpen((o) => !o) },
        { key: "shift+/", page: !open, handler: () => setOpen((o) => !o) },
    ]);

    useEffect(() => {
        const show = () => setOpen(true);
        window.addEventListener(OPEN_EVENT, show);
        return () => window.removeEventListener(OPEN_EVENT, show);
    }, []);

    return (
        <Dialog open={open} onClose={() => setOpen(false)} instant title={t("shortcuts.title")} panelClassName="w-full max-w-[400px] overflow-hidden">
                <div className="ui-dialog-head">
                    <h2>{t("shortcuts.title")}</h2>
                    <button onClick={() => setOpen(false)} aria-label={t("common.close")} className="ui-icon-btn">
                        <X size={15} strokeWidth={1.7} />
                    </button>
                </div>
                <div className="max-h-[60vh] space-y-3.5 overflow-y-auto overscroll-contain px-3.5 py-3">
                    {shortcutSections.map((section) => (
                        <div key={section.title}>
                            <h3 className="mb-1 text-[11.5px] font-medium text-[var(--color-ink-muted)]">
                                {section.title}
                            </h3>
                            {section.shortcuts.map((s) => (
                                <div key={s.keys} className="flex h-7 items-center justify-between gap-3">
                                    <span className="truncate text-[13px] text-[var(--color-ink)]">{s.desc}</span>
                                    <span className="flex shrink-0 items-center gap-1">
                                        {s.keys.split(" / ").map((alt, i) => (
                                            <span key={alt} className="flex items-center gap-0.5">
                                                {i > 0 && <span className="px-0.5 text-[11px] text-[var(--color-ink-muted)]">/</span>}
                                                {alt.split(/[+ ]/).map((key, j) => j === 1 && alt.includes(" ")
                                                    ? <span key={key} className="px-0.5 text-[11px] text-[var(--color-ink-muted)]">{key}</span>
                                                    : <kbd key={key} className="ui-kbd">{key}</kbd>)}
                                            </span>
                                        ))}
                                    </span>
                                </div>
                            ))}
                        </div>
                    ))}
                </div>
                <div className="ui-dialog-foot justify-start px-3.5 py-2.5">
                    <p className="text-[11.5px] text-[var(--color-ink-muted)]">
                        {t("shortcuts.toggleHintBefore")}{" "}
                        <kbd className="ui-kbd mx-0.5">?</kbd>{" "}
                        {t("shortcuts.toggleHintAfter")}
                    </p>
                </div>
        </Dialog>
    );
}
