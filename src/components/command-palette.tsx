import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate } from "react-router";
import { useNotes } from "@/context/notes-context";
import { useFolders } from "@/context/folders-context";
import { useAuth } from "@/context/auth-context";
import { useTabNavigate } from "@/context/tabs-context";
import { useAdapter } from "@/context/adapter-context";
import { useHotkeys, isMac } from "@/lib/hotkeys";
import { toggleDarkMode } from "@/lib/dark-mode";
import type { Note } from "@/lib/adapter";
import { useT } from "@/i18n";
import { Dialog } from "./dialog";
import { DEFAULT_NOTE_TITLE, isDefaultNoteTitle } from "@/lib/note-preview";

type CommandItem = {
    id: string;
    title: string;
    subtitle?: string;
    section: string;
    shortcut?: string;
    action: () => void;
};

const mod = isMac ? "\u2318" : "Ctrl+";

export function CommandPalette() {
    const t = useT();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [selected, setSelected] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const navigate = useNavigate();
    const tabNavigate = useTabNavigate();
    const { notes } = useNotes();
    const adapter = useAdapter();
    const { folders, selectFolder } = useFolders();
    const { user, signOut } = useAuth();
    const isAnonymous = user?.isAnonymous || !user?.email;
    const [bodyHits, setBodyHits] = useState<Note[]>([]);
    const searchSeq = useRef(0);

    const close = useCallback(() => { setOpen(false); setQuery(""); setSelected(0); }, []);

    useHotkeys([
        { key: "mod+k", handler: () => setOpen(true), allowInInput: true },
        { key: "mod+p", handler: () => setOpen(true), allowInInput: true },
    ]);

    useEffect(() => {
        if (open) setTimeout(() => inputRef.current?.focus(), 0);
    }, [open]);

    const createNewNote = useCallback(() => {
        const id = crypto.randomUUID();
        tabNavigate(`/note/${id}`, { titleKey: "common.newNote" });
        close();
    }, [tabNavigate, close]);

    const toggleDark = useCallback(() => {
        toggleDarkMode();
        close();
    }, [close]);

    const commands = useMemo((): CommandItem[] => {
        const items: CommandItem[] = [];

        // Actions
        items.push({ id: "new-note", title: t("palette.newNote"), section: t("palette.actions"), shortcut: "N", action: createNewNote });
        items.push({ id: "toggle-dark", title: t("palette.toggleDarkMode"), section: t("palette.actions"), shortcut: `${mod}D`, action: toggleDark });
        items.push({ id: "go-home", title: t("palette.goAllNotes"), section: t("palette.actions"), shortcut: "Esc", action: () => { navigate("/"); close(); } });
        if (!isAnonymous) {
            items.push({ id: "go-settings", title: t("settings.title"), section: t("palette.actions"), action: () => { navigate("/settings"); close(); } });
            items.push({ id: "sign-out", title: t("palette.signOut"), section: t("palette.actions"), action: () => { signOut(); close(); } });
        }

        // Folders
        items.push({ id: "folder-all", title: t("palette.allNotes"), section: t("palette.folders"), action: () => { selectFolder(null); navigate("/"); close(); } });
        for (const f of folders) {
            items.push({
                id: `folder-${f.id}`,
                title: f.name,
                subtitle: t("palette.folder"),
                section: t("palette.folders"),
                action: () => { selectFolder(f.id); navigate("/"); close(); },
            });
        }

        // Notes
        for (const n of notes.slice(0, 50)) {
            const title = isDefaultNoteTitle(n.title) ? t("common.untitled") : n.title!.trim();
            items.push({
                id: `note-${n.id}`,
                title,
                subtitle: n.preview || undefined,
                section: t("palette.notes"),
                action: () => { tabNavigate(`/note/${n.id}`, { title: n.title || DEFAULT_NOTE_TITLE }); close(); },
            });
        }

        return items;
    }, [notes, folders, createNewNote, toggleDark, navigate, tabNavigate, selectFolder, close, isAnonymous, signOut, t]);

    // Body matches come from the server: the notes list carries no `content`
    // (a long-standing payload optimisation), so nothing here can grep bodies.
    useEffect(() => {
        const q = query.trim();
        const seq = ++searchSeq.current;
        if (!open || q.length < 2 || !adapter.searchNotes) {
            setBodyHits([]);
            return;
        }
        const timer = setTimeout(async () => {
            const hits = await adapter.searchNotes!(q, 20);
            if (seq !== searchSeq.current) return;
            setBodyHits(hits);
        }, 160);
        return () => clearTimeout(timer);
    }, [query, open, adapter]);

    const filtered = useMemo(() => {
        if (!query.trim()) return commands;
        const q = query.toLowerCase();
        return commands.filter(
            (c) => c.title.toLowerCase().includes(q) || c.subtitle?.toLowerCase().includes(q)
        );
    }, [commands, query]);

    // Notes already listed by title above shouldn't appear twice.
    const shown = useMemo(() => {
        const byTitle = new Set(filtered.filter((c) => c.id.startsWith("note-")).map((c) => c.id));
        const extra: CommandItem[] = bodyHits
            .filter((n) => !byTitle.has(`note-${n.id}`))
            .map((n) => ({
                id: `hit-${n.id}`,
                title: isDefaultNoteTitle(n.title) ? t("common.untitled") : n.title!.trim(),
                subtitle: n.preview || undefined,
                section: t("palette.inNoteText"),
                action: () => { tabNavigate(`/note/${n.id}`, { title: n.title || DEFAULT_NOTE_TITLE }); close(); },
            }));
        return extra.length ? [...filtered, ...extra] : filtered;
    }, [filtered, bodyHits, tabNavigate, close, t]);

    useEffect(() => { setSelected(0); }, [query]);

    // Scroll selected into view
    useEffect(() => {
        const el = listRef.current?.querySelector(`[data-index="${selected}"]`);
        el?.scrollIntoView({ block: "nearest" });
    }, [selected]);

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "ArrowDown") { e.preventDefault(); setSelected((s) => Math.min(s + 1, shown.length - 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setSelected((s) => Math.max(s - 1, 0)); }
        else if (e.key === "Enter" && shown[selected]) { e.preventDefault(); shown[selected].action(); }
        else if (e.key === "Escape") { e.preventDefault(); close(); }
    };

    // Group by section
    const sections: { name: string; items: (CommandItem & { globalIdx: number })[] }[] = [];
    let idx = 0;
    for (const item of shown) {
        let section = sections.find((s) => s.name === item.section);
        if (!section) { section = { name: item.section, items: [] }; sections.push(section); }
        section.items.push({ ...item, globalIdx: idx++ });
    }

    return (
        <Dialog open={open} onClose={close} align="top" title={t("palette.placeholder")} panelClassName="w-full max-w-lg overflow-hidden">
                {/* Search input */}
                <div className="flex items-center gap-3 px-5 py-4 border-b border-[var(--color-border-warm)]">
                    <svg className="text-[var(--color-ink-muted)] shrink-0" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                    <input
                        ref={inputRef}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder={t("palette.placeholder")}
                        className="flex-1 bg-transparent text-sm text-[var(--color-ink)] placeholder-[var(--color-ink-muted)] outline-none"
                        autoComplete="off"
                        spellCheck={false}
                    />
                    <kbd className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--color-border-warm)] text-[var(--color-ink-muted)] font-mono">
                        esc
                    </kbd>
                </div>

                {/* Results */}
                <div ref={listRef} className="max-h-[360px] overflow-y-auto py-2">
                    {shown.length === 0 && (
                        <p className="px-5 py-8 text-center text-sm text-[var(--color-ink-muted)]">{t("palette.noResults")}</p>
                    )}
                    {sections.map((section) => (
                        <div key={section.name}>
                            <p className="px-5 pt-3 pb-1.5 text-[10px] font-medium uppercase tracking-widest text-[var(--color-ink-muted)]">
                                {section.name}
                            </p>
                            {section.items.map((item) => (
                                <button
                                    key={item.id}
                                    data-index={item.globalIdx}
                                    onClick={item.action}
                                    onMouseEnter={() => setSelected(item.globalIdx)}
                                    className={`w-full flex items-center justify-between px-5 py-2.5 text-left transition-colors ${
                                        selected === item.globalIdx
                                            ? "bg-[var(--color-sidebar-active)] text-[var(--color-ink)]"
                                            : "text-[var(--color-ink-muted)] hover:bg-[var(--color-sidebar-active)]/50"
                                    }`}
                                >
                                    <div className="min-w-0">
                                        <p className="text-sm font-medium truncate flex items-center gap-1.5">
                                            <span className="truncate">{item.title}</span>
                                        </p>
                                        {item.subtitle && (
                                            <p className="text-xs text-[var(--color-ink-muted)] truncate mt-0.5">{item.subtitle}</p>
                                        )}
                                    </div>
                                    {item.shortcut && (
                                        <kbd className="ml-3 shrink-0 text-[10px] px-1.5 py-0.5 rounded border border-[var(--color-border-warm)] text-[var(--color-ink-muted)] font-mono">
                                            {item.shortcut}
                                        </kbd>
                                    )}
                                </button>
                            ))}
                        </div>
                    ))}
                </div>

                {/* Footer hint */}
                <div className="px-5 py-2.5 border-t border-[var(--color-border-warm)] flex items-center gap-4 text-[10px] text-[var(--color-ink-muted)]">
                    <span className="flex items-center gap-1">
                        <kbd className="px-1 py-px rounded border border-[var(--color-border-warm)] font-mono">&uarr;&darr;</kbd>
                        {t("palette.navigate")}
                    </span>
                    <span className="flex items-center gap-1">
                        <kbd className="px-1 py-px rounded border border-[var(--color-border-warm)] font-mono">&crarr;</kbd>
                        {t("palette.select")}
                    </span>
                    <span className="flex items-center gap-1">
                        <kbd className="px-1 py-px rounded border border-[var(--color-border-warm)] font-mono">?</kbd>
                        {t("palette.allShortcuts")}
                    </span>
                </div>
        </Dialog>
    );
}
