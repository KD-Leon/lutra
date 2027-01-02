import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useNavigate } from "react-router";
import { FileText, FolderOpen, Pencil, Plus, Star, LayoutGrid, List, ArrowDownWideNarrow } from "lucide-react";
import { Select } from "@/components/select";
import { useAuth } from "@/context/auth-context";
import { FolderIcon } from "@/components/folder-icon";
import { NoteFileList, NoteGridSkeleton } from "@/components/note-file-list";
import { LibraryEmpty, LibraryError } from "@/components/library-list";
import { useNotes } from "@/context/notes-context";
import { useFolders, FAVORITES_VIEW_ID, UNCATEGORIZED_FOLDER_ID, isSystemFolderId } from "@/context/folders-context";
import { isControlFocused, isImeComposing, useHotkeys } from "@/lib/hotkeys";
import { openCommandPalette } from "@/components/command-palette";
import { useLayoutControls } from "@/context/layout-context";
import { OfflineBanner } from "@/components/sync-status";
import { useT } from "@/i18n";
import { turnBook } from "@/lib/book-motion";
import { usePageTitle } from "@/lib/use-page-title";

type SortMode = "recent" | "created";
type FavoriteSort = SortMode | "name" | "starred" | "manual";

function readFavorites(key: string) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? "null");
        const order: string[] = Array.isArray(saved?.order) && saved.order.every((id: unknown) => typeof id === "string") ? saved.order : [];
        const sort: FavoriteSort = ["recent", "created", "name", "manual", "starred"].includes(saved?.sort) ? saved.sort : "starred";
        return { grid: saved?.grid === true, sort, order };
    } catch {
        return { grid: false, sort: "starred" as const, order: [] as string[] };
    }
}

export function HomePage({ artifacts = false }: { artifacts?: boolean }) {
    const t = useT();
    const navigate = useNavigate();
    const { notes: library, loading, loadFailed, revalidate, deleteNote } = useNotes();
    const { folders, space, destination, includesNote, selectedFolderId: activeFolderId, selectFolder, renameFolder, updateFolderDescription } = useFolders();
    const notes = useMemo(() => library.filter(includesNote), [library, includesNote]);
    const [sortMode, setSortMode] = useState<SortMode>("recent");
    const [selectedIndex, setSelectedIndex] = useState(-1);

    const [editingName, setEditingName] = useState(false);
    const [nameValue, setNameValue] = useState("");
    const [editingDesc, setEditingDesc] = useState(false);
    const [descValue, setDescValue] = useState("");
    const nameRef = useRef<HTMLInputElement>(null);
    const descRef = useRef<HTMLTextAreaElement>(null);

    const selectedFolderId = artifacts ? null : activeFolderId;
    const isFavoritesView = selectedFolderId === FAVORITES_VIEW_ID;
    const { user } = useAuth();
    const prefKey = "lutra:favorites:" + user?.id + ":" + (space?.id ?? "personal");
    const [prefs, setPrefs] = useState(() => ({ key: prefKey, ...readFavorites(prefKey) }));
    const favorite = useMemo(() => prefs.key === prefKey ? prefs : readFavorites(prefKey), [prefs, prefKey]);
    const updateFavorite = (change: Partial<ReturnType<typeof readFavorites>>) => {
        const next = { ...favorite, ...change, key: prefKey };
        setPrefs(next);
        try { localStorage.setItem(prefKey, JSON.stringify(next)); } catch { /* Keep the session preference. */ }
    };
    const isUncategorizedView = selectedFolderId === UNCATEGORIZED_FOLDER_ID;
    const selectedFolder = isSystemFolderId(selectedFolderId) ? undefined : folders.find((f) => f.id === selectedFolderId);

    const filtered = useMemo(() => {
        if (artifacts) return notes.filter(note => note.kind === "artifact");
        if (isFavoritesView) return notes.filter((n) => !!n.favorite);
        if (isUncategorizedView) return notes.filter((n) => (n.folder_id ?? null) === (space?.id ?? null));
        if (selectedFolderId) return notes.filter((n) => n.folder_id === selectedFolderId);
        return notes;
    }, [artifacts, notes, space, selectedFolderId, isFavoritesView, isUncategorizedView]);

    const sort = isFavoritesView ? favorite.sort : sortMode;
    const sorted = useMemo(() => {
        const rank = new Map(sort === "manual" ? favorite.order.map((id, i) => [id, i] as const) : []);
        const byName = sort === "name" ? new Intl.Collator(undefined, { numeric: true }) : null;
        return [...filtered].sort((a, b) => {
            if (sort === "manual") return (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size);
            if (byName) return byName.compare(a.title, b.title);
            if (sort === "starred" && (a.favorite_at || 0) !== (b.favorite_at || 0)) return (b.favorite_at || 0) - (a.favorite_at || 0);
            if (sort === "created") return (b.created_at || 0) - (a.created_at || 0);
            return (b.updated_at || 0) - (a.updated_at || 0);
        });
    }, [filtered, sort, favorite.order]);

    const moveFavorite = (from: number, to: number) => {
        if (from === to || !sorted[from] || !sorted[to]) return;
        const order = sorted.map(note => note.id);
        order.splice(to, 0, ...order.splice(from, 1));
        updateFavorite({ sort: "manual", order });
        setSelectedIndex(to);
    };

    useEffect(() => { setSelectedIndex((i) => Math.min(i, sorted.length - 1)); }, [sorted.length]);

    const createAndNavigate = useCallback(() => {
        const id = crypto.randomUUID();
        const folderParam = destination ? `?folder=${destination}` : "";
        navigate(`/note/${id}${folderParam}`, { state: { fromShelf: true, newNoteId: id } });
    }, [navigate, destination]);

    useEffect(() => {
        if (selectedIndex < 0) return;
        document.querySelector(`[data-note-index="${selectedIndex}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, [selectedIndex]);

    const openBook = (id: string) => turnBook(id, "open", () => navigate(`/${notes.find(n => n.id === id)?.kind === "artifact" ? "artifact" : "note"}/${id}`, { state: { fromShelf: true } }));
    const layout = useLayoutControls();
    useHotkeys([
        { key: "n", when: () => !artifacts, handler: createAndNavigate },
        { key: "f", handler: () => layout?.setNewFolderOpen(true) },
        { key: "j", handler: () => setSelectedIndex((i) => Math.min(i + 1, sorted.length - 1)) },
        { key: "arrowdown", handler: () => setSelectedIndex((i) => Math.min(i + 1, sorted.length - 1)) },
        { key: "k", handler: () => setSelectedIndex((i) => Math.max(i - 1, 0)) },
        { key: "arrowup", handler: () => setSelectedIndex((i) => Math.max(i - 1, 0)) },
        { key: "enter", when: () => !!sorted[selectedIndex] && !isControlFocused(), handler: () => openBook(sorted[selectedIndex].id) },
        { key: "x", when: () => !!sorted[selectedIndex], handler: () => { deleteNote(sorted[selectedIndex].id); setSelectedIndex((i) => Math.max(i - 1, 0)); } },
        { key: "s", handler: () => isFavoritesView ? updateFavorite({ sort: sort === "recent" ? "created" : "recent" }) : setSortMode((m) => m === "recent" ? "created" : "recent") },
        { key: "/", handler: openCommandPalette },
        { key: "g", handler: () => { selectFolder(null); navigate("/"); } },
    ].map((hotkey) => ({ ...hotkey, page: true })));

    const heading = artifacts ? t("sidebar.artifacts") : isFavoritesView ? t("sidebar.favorites") : isUncategorizedView ? t("sidebar.uncategorized") : selectedFolder?.name || space?.name || t("common.allNotes");

    usePageTitle(artifacts || selectedFolderId ? heading : undefined);

    const startEditName = () => {
        if (!selectedFolder) return;
        setNameValue(selectedFolder.name);
        setEditingName(true);
        setTimeout(() => nameRef.current?.focus(), 0);
    };
    const commitName = () => {
        if (selectedFolder && nameValue.trim()) renameFolder(selectedFolder.id, nameValue.trim());
        setEditingName(false);
    };
    const startEditDesc = () => {
        if (!selectedFolder) return;
        setDescValue(selectedFolder.description || "");
        setEditingDesc(true);
        setTimeout(() => descRef.current?.focus(), 0);
    };
    const commitDesc = () => {
        if (selectedFolder) updateFolderDescription(selectedFolder.id, descValue);
        setEditingDesc(false);
    };

    return (
        <>
            <div className="min-h-full">
                <div className={isFavoritesView ? "ui-page library-page" : "ui-page note-grid-page"}>
                    <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
                        <div className={isFavoritesView ? "min-w-fit flex-1" : "min-w-0 flex-1"}>
                            <div className="group/title flex min-h-8.5 items-center gap-2">
                                {selectedFolder && (
                                    <span className="ui-tile size-6 rounded-md" style={{ color: selectedFolder.color, background: `color-mix(in srgb, ${selectedFolder.color} 12%, transparent)` }}>
                                        <FolderIcon name={selectedFolder.icon} size={14} />
                                    </span>
                                )}
                                {editingName ? (
                                    <input ref={nameRef} value={nameValue}
                                        aria-label={t("home.editFolderName")}
                                        onChange={(e) => setNameValue(e.target.value)}
                                        onBlur={commitName}
                                        onKeyDown={(e) => { if (isImeComposing(e)) return; if (e.key === "Enter") commitName(); if (e.key === "Escape") setEditingName(false); }}
                                        className="ui-page-title ui-input -ml-1.5 min-h-0 min-w-0 flex-1 px-1.5 py-0 text-[18px] font-semibold leading-[1.3]"
                                    />
                                ) : (
                                    <>
                                        <h1 className="ui-page-title truncate">{heading}</h1>
                                        <span className="ui-count" aria-hidden>{filtered.length}</span>
                                        <span className="sr-only">{t(filtered.length === 1 ? "home.fileCount.one" : "home.fileCount.other", { count: filtered.length })}</span>
                                        {selectedFolder && (
                                            <button onClick={startEditName}
                                                className="ui-icon-btn size-6 pointer-fine:opacity-0 group-hover/title:opacity-100 focus-visible:opacity-100"
                                                aria-label={t("home.editFolderName")}
                                                data-tip={t("home.editFolderName")}>
                                                <Pencil size={13} />
                                            </button>
                                        )}
                                    </>
                                )}
                            </div>
                            {selectedFolder && (
                                <div className="mt-1">
                                    {editingDesc ? (
                                        <textarea ref={descRef} value={descValue}
                                            aria-label={t("home.descriptionPlaceholder")}
                                            onChange={(e) => setDescValue(e.target.value)} onBlur={commitDesc}
                                            onKeyDown={(e) => { if (isImeComposing(e)) return; if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commitDesc(); } if (e.key === "Escape") setEditingDesc(false); }}
                                            rows={1} className="ui-input -mx-1.5 block max-w-xl min-h-0 resize-none field-sizing-content px-1.5 py-0.5"
                                            placeholder={t("home.descriptionPlaceholder")} />
                                    ) : (
                                        <button type="button" onClick={startEditDesc}
                                            className={`-mx-1.5 block w-fit max-w-xl cursor-text whitespace-pre-wrap rounded-md px-1.5 py-0.5 text-left text-[13px] leading-5 transition-colors duration-100 hover:bg-hover ${
                                                selectedFolder.description
                                                    ? "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                                                    : "text-[var(--color-ink-muted)]/60 hover:text-[var(--color-ink-muted)]"
                                            }`}>
                                            {selectedFolder.description || t("home.descriptionPlaceholder")}
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                            {isFavoritesView && sorted.length > 1 && (
                                <Select<FavoriteSort> variant="inline" ariaLabel={t("home.favoriteSort")} value={favorite.sort} leftIcon={<ArrowDownWideNarrow size={15} />} menuAlign="end"
                                    onChange={sort => updateFavorite({ sort })} options={[
                                        { value: "starred", label: t("home.starredAt") }, { value: "recent", label: t("home.recentlyModified") },
                                        { value: "created", label: t("home.dateCreated") }, { value: "name", label: t("home.byName") },
                                        { value: "manual", label: t("home.manualOrder") },
                                    ]} />
                            )}
                            {isFavoritesView && <div role="group" className="ui-segmented ui-segmented-tabs">
                                <button aria-label={t("home.listView")} aria-pressed={!favorite.grid} onClick={() => updateFavorite({ grid: false })}><List size={16} /></button>
                                <button aria-label={t("home.gridView")} aria-pressed={favorite.grid} onClick={() => updateFavorite({ grid: true })}><LayoutGrid size={16} /></button>
                            </div>}
                            {!isFavoritesView && sorted.length > 1 && (
                                <div role="group" className="ui-segmented ui-segmented-tabs @max-lg:hidden">
                                    {(["recent", "created"] as const).map((mode) => (
                                        <button key={mode} type="button" aria-pressed={sortMode === mode} onClick={() => setSortMode(mode)}>
                                            {mode === "recent" ? t("home.recentlyModified") : t("home.dateCreated")}
                                        </button>
                                    ))}
                                </div>
                            )}
                            {isFavoritesView ? null : artifacts ? (
                                <a className="ui-btn ui-btn-primary" href="/agents">{t("sidebar.agentGuide")}</a>
                            ) : (
                                <button onClick={createAndNavigate} className="ui-btn ui-btn-primary ui-btn-pill">
                                    <Plus size={14} strokeWidth={2.2} />
                                    <span>{t("home.newNote")}</span>
                                </button>
                            )}
                        </div>
                    </header>

                    {!isFavoritesView && sorted.length > 1 && (
                        <div role="group" className="ui-segmented ui-segmented-tabs mb-3 @lg:hidden">
                            {(["recent", "created"] as const).map((mode) => (
                                <button key={mode} type="button" aria-pressed={sortMode === mode} onClick={() => setSortMode(mode)}>
                                    {mode === "recent" ? t("home.recentlyModified") : t("home.dateCreated")}
                                </button>
                            ))}
                        </div>
                    )}

                    {loadFailed && sorted.length > 0 && <LibraryError compact retry={revalidate} />}
                    {loadFailed && !sorted.length ? (
                        <LibraryError retry={revalidate} />
                    ) : isFavoritesView && sorted.length === 0 ? (
                        loading ? <NoteGridSkeleton />
                            : <LibraryEmpty icon={Star} title={t("sidebar.favoritesEmpty")} hint={t("sidebar.favoritesHint")} />
                    ) : loading && sorted.length === 0 ? (
                        <NoteGridSkeleton />
                    ) : artifacts && !sorted.length ? (
                        <LibraryEmpty icon={FileText} title={t("sidebar.artifacts")} hint={t("sidebar.artifactHint")} />
                    ) : sorted.length === 0 ? (
                        <LibraryEmpty icon={selectedFolderId ? FolderOpen : FileText}
                            title={selectedFolderId ? t("home.folderEmpty") : t("home.noNotesYet")}
                            hint={<>
                                <span className="max-sm:hidden">{t("home.pressNBefore")} <kbd className="ui-kbd">N</kbd> {t("home.pressNAfter")}</span>
                                <button type="button" className="ui-btn ui-btn-primary sm:hidden" onClick={createAndNavigate}>
                                    <Plus size={14} />{t("home.newNote")}
                                </button>
                            </>} />
                    ) : (
                        <NoteFileList
                            notes={sorted}
                            favorites={isFavoritesView && !favorite.grid}
                            onReorder={isFavoritesView && !favorite.grid ? moveFavorite : undefined}
                            manual={sort === "manual"}
                            selectedIndex={selectedIndex}
                            onSelect={setSelectedIndex}
                            onOpen={(note) => openBook(note.id)}
                        />
                    )}
                </div>
            </div>
            <OfflineBanner />
        </>
    );
}
