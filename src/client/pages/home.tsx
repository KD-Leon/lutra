import { folderTree, folderLimit } from "@/lib/folder-tree";
import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useNavigate } from "react-router";
import { Popover } from "radix-ui";
import { Search, SlidersHorizontal, Check, X, FileText, FolderOpen, Pencil, Plus, Star, LayoutGrid, List, ArrowDownWideNarrow } from "lucide-react";
import { Select } from "@/components/select";
import { useAuth } from "@/context/auth-context";
import { FolderIcon } from "@/components/folder-icon";
import { LoadingSkeleton } from "@/components/loading-skeleton";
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
import { useAdapter } from "@/context/adapter-context";
import { artifactContent, artifactFormat, formats, formatLabel, workFormat, type ArtifactFormat } from "@/lib/artifact";
import { toast } from "sonner";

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
    const notes = useMemo(() => library.filter(n => includesNote(n) && (n.kind === "artifact") === artifacts), [library, includesNote, artifacts]);
    const [sortMode, setSortMode] = useState<SortMode>("recent");
    const [selectedIndex, setSelectedIndex] = useState(-1);

    const [editingName, setEditingName] = useState(false);
    const [nameValue, setNameValue] = useState("");
    const [editingDesc, setEditingDesc] = useState(false);
    const [descValue, setDescValue] = useState("");
    const nameRef = useRef<HTMLInputElement>(null);
    const descRef = useRef<HTMLTextAreaElement>(null);

    const selectedFolderId = artifacts ? null : activeFolderId;
    const adapter = useAdapter();
    const picker = useRef<HTMLInputElement>(null);
    const [importing, setImporting] = useState(false);
    const [view, setView] = useState<"all" | "favorites" | "published">("all");
    const [formatFilter, setFormatFilter] = useState<ArtifactFormat | null>(null);
    const [query, setQuery] = useState<string | null>(null);
    function resetWorks() {
        setView("all");
        setFormatFilter(null);
        setQuery(null);
        setSelectedIndex(-1);
    }
    const [dragging, setDragging] = useState(false);
    async function importFiles(files: File[]) {
        if (!files.length || importing) return;
        setImporting(true);
        let opened: string | undefined;
        try {
            for (const file of files) {
                const format = artifactFormat(file.name);
                if (!format || file.size > 2 * 1024 * 1024) {
                    toast.error(t("sidebar.invalidArtifact", { name: file.name }));
                    continue;
                }
                try {
                    const source = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
                    if (!source.trim()) throw new Error("Empty artifact");
                    const id = crypto.randomUUID();
                    const result = await adapter.saveNote(id, file.name, artifactContent(format, source), space?.id ?? null, "artifact");
                    if (!result.ok) throw new Error("Artifact save failed");
                    opened = id;
                } catch {
                    toast.error(t("sidebar.importFailed", { name: file.name }));
                }
            }
            if (opened) {
                resetWorks();
                await revalidate();
                if (files.length === 1) navigate("/artifact/" + opened + "?from=artifacts");
            }
        } finally {
            setImporting(false);
        }
    }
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

    const tree = useMemo(() => folderTree(folders), [folders]);
    const path = selectedFolder ? tree.path(selectedFolder.id) : [];
    const children = selectedFolder ? tree.children.get(selectedFolder.id) : undefined;
    const filtered = useMemo(() => {
        if (artifacts) {
            const search = query?.trim().toLowerCase();
            return notes.filter(note => (view === "all" || (view === "favorites" ? note.favorite : note.published))
                && (!formatFilter || workFormat(note) === formatFilter)
                && (!search || note.title.toLowerCase().includes(search)));
        }
        if (isFavoritesView) return notes.filter((n) => !!n.favorite);
        if (isUncategorizedView) return notes.filter((n) => (n.folder_id ?? null) === (space?.id ?? null));
        if (selectedFolderId) return notes.filter((n) => n.folder_id === selectedFolderId);
        return notes;
    }, [artifacts, query, view, formatFilter, notes, space, selectedFolderId, isFavoritesView, isUncategorizedView]);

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

    const openBook = (id: string) => artifacts
        ? navigate(`/artifact/${id}?from=artifacts`)
        : turnBook(id, "open", () => navigate(`/note/${id}`, { state: { fromShelf: true } }));
    const layout = useLayoutControls();
    useHotkeys([
        { key: "n", when: () => !artifacts, handler: createAndNavigate },
        { key: "f", when: () => !artifacts && path.length < folderLimit, handler: () => layout?.setNewFolderOpen(true, selectedFolder) },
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
            <div className="min-h-full"
                onDragOver={artifacts ? e => {
                    if (!e.dataTransfer.types.includes("Files")) return;
                    e.preventDefault();
                    setDragging(true);
                } : undefined}
                onDragLeave={artifacts ? e => {
                    if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setDragging(false);
                } : undefined}
                onDrop={artifacts ? e => {
                    e.preventDefault();
                    setDragging(false);
                    void importFiles(Array.from(e.dataTransfer.files));
                } : undefined}>
                <div className={isFavoritesView || artifacts ? "ui-page library-page" : "ui-page note-grid-page"}>
                    {path.length > 1 && <nav className="mb-2 flex flex-wrap items-center gap-1 text-xs text-[var(--color-ink-muted)]">
                        {path.slice(0,-1).map(f => <span key={f.id}><button className="hover:underline" onClick={() => selectFolder(f.id)}>{f.name}</button> / </span>)}
                        <span aria-current="page">{selectedFolder?.name}</span>
                    </nav>}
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
                            {!artifacts && !isFavoritesView && sorted.length > 1 && (
                                <div role="group" className="ui-segmented ui-segmented-tabs @max-lg:hidden">
                                    {(["recent", "created"] as const).map((mode) => (
                                        <button key={mode} type="button" aria-pressed={sortMode === mode} onClick={() => setSortMode(mode)}>
                                            {mode === "recent" ? t("home.recentlyModified") : t("home.dateCreated")}
                                        </button>
                                    ))}
                                </div>
                            )}
                            {isFavoritesView ? null : artifacts ? (
                                <>
                                    <button className="ui-icon-btn" aria-label={t("sidebar.search")} aria-pressed={query !== null} onClick={() => setQuery(query === null ? "" : null)}><Search size={17} /></button>
                                    <Popover.Root>
                                        <Popover.Trigger asChild>
                                            <button className="ui-icon-btn" aria-label={t("home.works.filter")}>{formatFilter ? <Check size={17}/> : <SlidersHorizontal size={17}/>}</button>
                                        </Popover.Trigger>
                                        <Popover.Portal>
                                            <Popover.Content align="end" sideOffset={6} className="ui-menu ui-pop z-50 w-48" aria-label={t("home.works.filter")}>
                                                {[null, ...formats].map(value => <Popover.Close key={value ?? "all"} asChild>
                                                    <button className="ui-menu-item" aria-pressed={formatFilter === value} onClick={() => setFormatFilter(value)}>
                                                        <span className="flex-1 text-left">{value ? formatLabel(value) : t("home.works.any")}</span>
                                                        {value === formatFilter && <Check size={14}/>}
                                                    </button>
                                                </Popover.Close>)}
                                                <a className="ui-menu-item" href="/agents">{t("sidebar.agentGuide")}</a>
                                            </Popover.Content>
                                        </Popover.Portal>
                                    </Popover.Root>
                                    <input hidden multiple type="file" ref={picker} accept={[...formats, "markdown"].map(ext => "." + ext).join(",")}
                                        onChange={e => { void importFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
                                    <button className="ui-btn ui-btn-primary" disabled={importing} onClick={() => picker.current?.click()}>
                                        <Plus size={14} />{t(importing ? "sidebar.importingWorks" : "sidebar.importWork")}
                                    </button>
                                </>
                            ) : (
                                <button onClick={createAndNavigate} className="ui-btn ui-btn-primary ui-btn-pill">
                                    <Plus size={14} strokeWidth={2.2} />
                                    <span>{t("home.newNote")}</span>
                                </button>
                            )}
                        </div>
                    </header>
                    {artifacts && <>
                        {query !== null && <div className="mb-2 flex items-center gap-2">
                            <input autoFocus className="ui-input min-w-0 flex-1" type="search" value={query} placeholder={t("sidebar.search")} aria-label={t("sidebar.search")}
                                onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === "Escape") setQuery(null); }} />
                            <button className="ui-icon-btn" aria-label={t("common.close")} onClick={() => setQuery(null)}><X size={16}/></button>
                        </div>}
                        <div className="work-nav">
                            {(["all","favorites","published"] as const).map(tab => <button key={tab} aria-pressed={view === tab} onClick={() => setView(tab)}>
                                {t(tab === "all" ? "home.works.all" : tab === "favorites" ? "sidebar.favorites" : "sidebar.published")}
                            </button>)}
                            <div className="ml-auto">
                                <Select<SortMode> variant="inline" ariaLabel={t("home.works.sort")} menuAlign="end" value={sortMode} onChange={setSortMode}
                                    options={[{value:"recent",label:t("home.recentlyModified")},{value:"created",label:t("home.dateCreated")}]} />
                            </div>
                        </div>
                        {formatFilter && <button className="ui-btn ui-btn-ghost mt-2" onClick={() => setFormatFilter(null)}>{formatLabel(formatFilter)} <X size={13}/></button>}
                    </>}
                    {selectedFolder && <div className="mb-3 flex flex-wrap gap-2">
                        {children?.map(f => <button key={f.id} className="ui-btn ui-btn-ghost max-w-full" onClick={() => selectFolder(f.id)}>
                            <span style={{ color: f.color }}><FolderIcon name={f.icon} size={15} /></span><span className="truncate">{f.name}</span>
                        </button>)}
                        {path.length < folderLimit && <button className="ui-btn ui-btn-ghost" onClick={() => layout?.setNewFolderOpen(true, selectedFolder)}><Plus size={14}/>{t("sidebar.newChild")}</button>}
                    </div>}

                    {!artifacts && !isFavoritesView && sorted.length > 1 && (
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
                        artifacts ? <LoadingSkeleton variant="list" /> : <NoteGridSkeleton />
                    ) : artifacts && (view !== "all" || formatFilter || query?.trim()) && !dragging && !sorted.length ? (
                        <LibraryEmpty icon={Search} title={t("home.works.empty")} hint={<button className="ui-btn ui-btn-ghost" onClick={resetWorks}>{t("home.works.reset")}</button>} />
                    ) : artifacts && (dragging || !sorted.length) ? (
                        <LibraryEmpty icon={FileText} title={t("sidebar.artifacts")} hint={t("sidebar.artifactHint")} />
                    ) : sorted.length === 0 && children?.length ? null : sorted.length === 0 ? (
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
                            artifacts={artifacts}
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
