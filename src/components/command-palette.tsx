import { Mascot } from "./reading-otter";
import { openShortcuts } from "./shortcuts-help";
import { useState, useEffect, useRef, useCallback, useMemo, type ReactNode } from "react";
import { Bot, ArrowDownUp, CornerDownLeft, FileText, Library, LogOut, Moon, Search, Settings, SquarePen, Users } from "lucide-react";
import { useCollaboration } from "@/context/collaboration-context";
import { FolderIcon } from "./folder-icon";
import { useNavigate } from "react-router";
import { useNotes } from "@/context/notes-context";
import { useFolders } from "@/context/folders-context";
import { useAuth } from "@/context/auth-context";
import { useAdapter } from "@/context/adapter-context";
import { useHotkeys, isImeComposing, isMac } from "@/lib/hotkeys";
import { toggleDarkMode } from "@/lib/dark-mode";
import type { Note } from "@/lib/adapter";
import { useT } from "@/i18n";
import { Dialog } from "./dialog";
import { isDefaultNoteTitle } from "@/lib/note-preview";

type CommandItem = {
    id: string;
    title: string;
    subtitle?: string;
    section: string;
    shortcut?: string;
    icon: ReactNode;
    action: () => void;
};

const mod = isMac ? "\u2318" : "Ctrl+";

const OPEN_EVENT = "kern:open-palette";
export const openCommandPalette = () => window.dispatchEvent(new Event(OPEN_EVENT));

export function CommandPalette() {
    const t = useT();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [selected, setSelected] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const navigate = useNavigate();
    const { notes } = useNotes();
    const { notes: sharedNotes } = useCollaboration();
    const adapter = useAdapter();
    const { folders, selectFolder, destination } = useFolders();
    const { user, requestSignOut } = useAuth();
    const isAnonymous = user?.isAnonymous || !user?.email;
    const [bodyHits, setBodyHits] = useState<Note[]>([]);
    const searchSeq = useRef(0);

    const close = useCallback(() => { setOpen(false); setQuery(""); setSelected(0); }, []);

    useHotkeys([
        { key: "mod+k", handler: () => setOpen(true), allowInInput: true },
        { key: "mod+p", handler: () => setOpen(true), allowInInput: true },
    ]);

    useEffect(() => {
        const show = () => setOpen(true);
        window.addEventListener(OPEN_EVENT, show);
        return () => window.removeEventListener(OPEN_EVENT, show);
    }, []);

    useEffect(() => {
        if (open) setTimeout(() => inputRef.current?.focus(), 0);
    }, [open]);

    const createNewNote = useCallback(() => {
        const id = crypto.randomUUID();
        navigate(`/note/${id}${destination ? `?folder=${destination}` : ""}`, { state: { newNoteId: id } });
        close();
    }, [navigate, close, destination]);

    const toggleDark = useCallback(() => {
        toggleDarkMode();
        close();
    }, [close]);

    const commands = useMemo((): CommandItem[] => {
        const items: CommandItem[] = [];

        // Actions
        items.push({ id: "new-note", title: t("palette.newNote"), section: t("palette.actions"), shortcut: "N", icon: <SquarePen size={15} />, action: createNewNote });
        items.push({ id: "toggle-dark", title: t("palette.toggleDarkMode"), section: t("palette.actions"), shortcut: `${mod}D`, icon: <Moon size={15} />, action: toggleDark });
        items.push({ id: "go-home", title: t("palette.goAllNotes"), section: t("palette.actions"), shortcut: "Esc", icon: <Library size={15} />, action: () => { navigate("/"); close(); } });
        items.push({ id: "go-ai-tools", icon: <Bot size={15} />, title: t("connect.palette"), section: t("palette.actions"), action: () => { navigate("/settings/ai"); close(); } });
        items.push({ id: "go-data", icon: <ArrowDownUp size={15} />, title: t("settings.data.palette"), section: t("palette.actions"), action: () => { navigate("/settings/data"); close(); } });
        items.push({ id: "go-settings", icon: <Settings size={15} />, title: t("settings.title"), section: t("palette.actions"), action: () => { navigate("/settings"); close(); } });
        if (!isAnonymous) {
            items.push({ id: "sign-out", icon: <LogOut size={15} />, title: t("palette.signOut"), section: t("palette.actions"), action: () => { close(); requestSignOut(); } });
        }

        // Folders
        items.push({ id: "folder-all", icon: <Library size={15} />, title: t("palette.allNotes"), section: t("palette.folders"), action: () => { selectFolder(null); navigate("/"); close(); } });
        for (const f of folders) {
            items.push({
                id: `folder-${f.id}`,
                title: f.name,
                icon: <span className="inline-flex" style={{ color: f.color }}><FolderIcon name={f.icon} size={15} /></span>,
                section: t("palette.folders"),
                action: () => { selectFolder(f.id); navigate("/"); close(); },
            });
        }

        // Notes
        for (const n of notes) {
            const title = isDefaultNoteTitle(n.title) ? t("common.untitled") : n.title!.trim();
            items.push({
                id: `note-${n.id}`,
                title,
                icon: <FileText size={15} />,
                subtitle: n.preview || undefined,
                section: t("palette.notes"),
                action: () => { navigate(`/note/${n.id}`); close(); },
            });
        }

        if (sharedNotes.length) {
            items.push({ id: "go-shared", icon: <Users size={15} />, title: t("collab.sharedTitle"), section: t("palette.actions"), action: () => { navigate("/shared-with-me"); close(); } });
        }
        for (const n of sharedNotes) {
            items.push({
                id: `note-${n.id}`,
                title: isDefaultNoteTitle(n.title) ? t("common.untitled") : n.title.trim(),
                icon: <Users size={15} />,
                subtitle: [t("collab.sharedFrom", { name: n.owner_name }), n.preview].filter(Boolean).join(" · "),
                section: t("collab.sharedTitle"),
                action: () => { navigate(`/note/${n.id}?shared=1`); close(); },
            });
        }

        return items;
    }, [notes, sharedNotes, folders, createNewNote, toggleDark, navigate, selectFolder, close, isAnonymous, requestSignOut, t]);

    // Body matches come from the server: the notes list carries no `content`
    // (a long-standing payload optimisation), so nothing here can grep bodies.
    useEffect(() => {
        const q = query.trim();
        const seq = ++searchSeq.current;
        // One CJK character is already a meaningful query.
        const searchable = q.length >= 2 || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(q);
        if (!open || !searchable || !adapter.searchNotes) {
            setBodyHits([]);
            return;
        }
        const timer = setTimeout(async () => {
            const hits = await adapter.searchNotes!(q, 20).catch(() => []);
            if (seq !== searchSeq.current) return;
            setBodyHits(hits);
        }, 160);
        return () => clearTimeout(timer);
    }, [query, open, adapter]);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        let shownNotes = 0;
        return commands.filter((c) => {
            const isNote = c.id.startsWith("note-");
            if (q && !c.title.toLowerCase().includes(q) && !c.subtitle?.toLowerCase().includes(q)) return false;
            return !isNote || shownNotes++ < 50;
        });
    }, [commands, query]);

    // Notes already listed by title above shouldn't appear twice.
    const shown = useMemo(() => {
        const byTitle = new Set(filtered.filter((c) => c.id.startsWith("note-")).map((c) => c.id));
        const snippets = new Map(bodyHits.map((n) => [`note-${n.id}`, n.preview]));
        const listed = snippets.size ? filtered.map((c) => {
            const snippet = snippets.get(c.id);
            if (!snippet) return c;
            const shared = sharedNotes.find((n) => `note-${n.id}` === c.id);
            return { ...c, subtitle: shared ? `${t("collab.sharedFrom", { name: shared.owner_name })} · ${snippet}` : snippet };
        }) : filtered;
        const extra: CommandItem[] = bodyHits
            .filter((n) => !byTitle.has(`note-${n.id}`))
            .map((n) => ({
                id: `hit-${n.id}`,
                title: isDefaultNoteTitle(n.title) ? t("common.untitled") : n.title!.trim(),
                icon: n.shared ? <Users size={15} /> : <FileText size={15} />,
                subtitle: n.shared ? [t("collab.sharedFrom", { name: n.owner_name ?? "" }), n.preview].filter(Boolean).join(" · ") : n.preview || undefined,
                section: t("palette.inNoteText"),
                action: () => { navigate(`/note/${n.id}${n.shared ? "?shared=1" : ""}`); close(); },
            }));
        return extra.length ? [...listed, ...extra] : listed;
    }, [filtered, bodyHits, sharedNotes, navigate, close, t]);

    useEffect(() => { setSelected(0); }, [query]);

    // Scroll selected into view
    useEffect(() => {
        const el = listRef.current?.querySelector(`[data-index="${selected}"]`);
        el?.scrollIntoView({ block: "nearest" });
    }, [selected]);

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (isImeComposing(e)) return;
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
        <Dialog open={open} onClose={close} align="top" instant title={t("palette.placeholder")} panelClassName="w-full max-w-[560px] overflow-hidden">
                <div className="flex h-11 items-center gap-2.5 border-b border-[var(--color-border-warm)] px-3.5">
                    <Search size={15} strokeWidth={1.8} aria-hidden className="shrink-0 text-[var(--color-ink-muted)]" />
                    <input
                        ref={inputRef}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder={t("palette.placeholder")}
                        aria-label={t("palette.placeholder")}
                        className="min-w-0 flex-1 bg-transparent text-base text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-muted)]/80 sm:text-[14px]"
                        autoComplete="off"
                        spellCheck={false}
                    />
                    <kbd className="ui-kbd">esc</kbd>
                </div>

                <div ref={listRef} className="max-h-[min(380px,55dvh)] overflow-y-auto overscroll-contain p-1.5">
                    {shown.length === 0 && (
                        <div role="status" className="flex flex-col items-center gap-2 px-4 py-5">
                            <div className="w-20"><Mascot pose="search" /></div>
                            <p className="text-sm text-[var(--color-ink-muted)]">{t("palette.noResults")}</p>
                        </div>
                    )}
                    {sections.map((section) => (
                        <div key={section.name} className="pb-1 last:pb-0">
                            <p className="px-2 pb-1 pt-1.5 text-[11.5px] font-medium text-[var(--color-ink-muted)]">
                                {section.name}
                            </p>
                            {section.items.map((item) => {
                                const active = selected === item.globalIdx;
                                return (
                                    <button
                                        key={item.id}
                                        data-index={item.globalIdx}
                                        onClick={item.action}
                                        onMouseMove={() => { if (!active) setSelected(item.globalIdx); }}
                                        className={`flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] text-[var(--color-ink)] sm:h-8 ${active ? "bg-pressed" : ""}`}
                                    >
                                        <span aria-hidden className={`inline-flex shrink-0 ${active ? "text-[var(--color-ink)]" : "text-[var(--color-ink-muted)]"}`}>{item.icon}</span>
                                        <span className="max-w-[60%] shrink-0 truncate">{item.title}</span>
                                        <span className="min-w-0 flex-1 truncate text-xs text-[var(--color-ink-muted)]">{item.subtitle}</span>
                                        {item.shortcut
                                            ? <kbd className="ui-kbd shrink-0">{item.shortcut}</kbd>
                                            : active && <CornerDownLeft size={13} aria-hidden className="shrink-0 text-[var(--color-ink-muted)]" />}
                                    </button>
                                );
                            })}
                        </div>
                    ))}
                </div>

                <div className="ui-dialog-foot justify-start gap-3.5 px-3.5 py-2 text-[11.5px] text-[var(--color-ink-muted)] max-sm:hidden">
                    <span className="flex items-center gap-1">
                        <kbd className="ui-kbd">&uarr;</kbd><kbd className="ui-kbd">&darr;</kbd>
                        <span className="ml-0.5">{t("palette.navigate")}</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                        <kbd className="ui-kbd">&crarr;</kbd>
                        {t("palette.select")}
                    </span>
                    <button type="button" onClick={() => { close(); openShortcuts(); }} className="-mr-1.5 ml-auto flex items-center gap-1.5 rounded-md px-1.5 py-0.5 transition-colors duration-100 hover:bg-hover hover:text-[var(--color-ink)]">
                        <kbd className="ui-kbd">?</kbd>
                        {t("palette.allShortcuts")}
                    </button>
                </div>
        </Dialog>
    );
}
