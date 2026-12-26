import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Search, X } from "lucide-react";
import { useAdapter } from "@/context/adapter-context";
import { MobileShell, timeAgo } from "@/components/mobile/mobile-shell";
import type { Note } from "@/lib/adapter";
import { useT } from "@/i18n";
import { isDefaultNoteTitle } from "@/lib/note-preview";

export function MobileSearchPage() {
    const t = useT();
    const navigate = useNavigate();
    const adapter = useAdapter();
    const [query, setQuery] = useState("");
    const [results, setResults] = useState<Note[]>([]);
    const [searching, setSearching] = useState(false);
    // Guards against a slow request landing after a newer one.
    const requestSeq = useRef(0);

    useEffect(() => {
        const q = query.trim();
        const seq = ++requestSeq.current;
        if (!q) {
            setResults([]);
            setSearching(false);
            return;
        }
        setSearching(true);
        // Bodies live only on the server (the list endpoint omits `content`), so
        // search is a network call — debounce typing instead of firing per key.
        const timer = setTimeout(async () => {
            const hits = adapter.searchNotes ? await adapter.searchNotes(q, 50) : [];
            if (seq !== requestSeq.current) return;
            setResults(hits);
            setSearching(false);
        }, 180);
        return () => clearTimeout(timer);
    }, [query, adapter]);

    return (
        <MobileShell>
            <div
                className="sticky top-0 z-30 bg-[var(--color-paper)]/85 backdrop-blur-xl border-b border-[var(--color-border-warm)]/70 px-4 pb-3"
                style={{ paddingTop: "calc(env(safe-area-inset-top) + 12px)" }}
            >
                <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-[var(--color-sidebar-active)]">
                    <Search size={18} className="text-[var(--color-ink-muted)] shrink-0" />
                    <input
                        autoFocus
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={t("home.mobile.searchPlaceholder")}
                        className="flex-1 bg-transparent outline-none text-[16px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]"
                        autoCapitalize="none"
                        autoCorrect="off"
                    />
                    {query && (
                        <button onClick={() => setQuery("")} aria-label={t("home.mobile.clear")} className="shrink-0 text-[var(--color-ink-muted)]">
                            <X size={17} />
                        </button>
                    )}
                </div>
            </div>

            <div className="px-4">
                {!query.trim() ? (
                    <p className="text-center text-sm text-[var(--color-ink-muted)] pt-24">
                        {t("home.mobile.searchHint")}
                    </p>
                ) : results.length === 0 ? (
                    <p className="text-center text-sm text-[var(--color-ink-muted)] pt-24">
                        {searching
                            ? t("home.mobile.searching")
                            : t("home.mobile.noMatches", { query: query.trim() })}
                    </p>
                ) : (
                    <ul className="divide-y divide-[var(--color-border-warm)]/60 pt-1">
                        {results.map((note) => (
                            <li key={note.id}>
                                <button
                                    onClick={() => navigate(`/m/note/${note.id}`)}
                                    className="w-full flex items-baseline justify-between gap-3 py-3.5 px-1 text-left active:bg-[var(--color-sidebar-active)]/40 rounded-xl transition-colors"
                                >
                                    <div className="min-w-0">
                                        <p className="font-medium text-[15px] text-[var(--color-ink)] truncate flex items-center gap-1.5">
                                            {isDefaultNoteTitle(note.title) ? t("common.untitled") : note.title!.trim()}
                                        </p>
                                        {note.preview && (
                                            <p className="mt-0.5 text-[13px] text-[var(--color-ink-muted)] truncate">{note.preview}</p>
                                        )}
                                    </div>
                                    <span className="shrink-0 text-[11px] font-mono text-[var(--color-ink-muted)]">
                                        {timeAgo(note.updated_at)}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </MobileShell>
    );
}
