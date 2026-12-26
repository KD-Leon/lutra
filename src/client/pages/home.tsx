import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useNavigate } from "react-router";
import { useTabNavigate } from "@/context/tabs-context";
import { Pencil, Plus } from "lucide-react";
import { NoteFileList } from "@/components/note-file-list";
import { useNotes } from "@/context/notes-context";
import { useFolders, FAVORITES_VIEW_ID, UNCATEGORIZED_FOLDER_ID, isSystemFolderId } from "@/context/folders-context";
import { useHotkeys } from "@/lib/hotkeys";
import { OfflineBanner } from "@/components/sync-status";
import { useT } from "@/i18n";
import { DEFAULT_NOTE_TITLE } from "@/lib/note-preview";

type SortMode = "recent" | "created";

export function HomePage() {
    const t = useT();
    const navigate = useNavigate();
    const tabNavigate = useTabNavigate();
    const { notes, loading, deleteNote } = useNotes();
    const { folders, selectedFolderId, selectFolder, renameFolder, updateFolderDescription } = useFolders();
    const [sortMode, setSortMode] = useState<SortMode>("recent");
    const [selectedIndex, setSelectedIndex] = useState(-1);

    const [editingName, setEditingName] = useState(false);
    const [nameValue, setNameValue] = useState("");
    const [editingDesc, setEditingDesc] = useState(false);
    const [descValue, setDescValue] = useState("");
    const nameRef = useRef<HTMLInputElement>(null);
    const descRef = useRef<HTMLTextAreaElement>(null);

    const isFavoritesView = selectedFolderId === FAVORITES_VIEW_ID;
    const isUncategorizedView = selectedFolderId === UNCATEGORIZED_FOLDER_ID;
    const selectedFolder = isSystemFolderId(selectedFolderId) ? undefined : folders.find((f) => f.id === selectedFolderId);

    const filtered = useMemo(() => {
        if (isFavoritesView) return notes.filter((n) => !!(n as any).favorite);
        if (isUncategorizedView) return notes.filter((n) => !n.folder_id);
        if (selectedFolderId) return notes.filter((n) => n.folder_id === selectedFolderId);
        return notes;
    }, [notes, selectedFolderId, isFavoritesView, isUncategorizedView]);

    const sorted = useMemo(() =>
        [...filtered].sort((a, b) => {
            if (sortMode === "created") return (b.created_at || 0) - (a.created_at || 0);
            return (b.updated_at || 0) - (a.updated_at || 0);
        }),
    [filtered, sortMode]);

    useEffect(() => { setSelectedIndex((i) => Math.min(i, sorted.length - 1)); }, [sorted.length]);

    const createAndNavigate = useCallback(() => {
        const id = crypto.randomUUID();
        const folderParam = selectedFolderId && !isSystemFolderId(selectedFolderId) ? `?folder=${selectedFolderId}` : "";
        tabNavigate(`/note/${id}${folderParam}`, { titleKey: "common.newNote" });
    }, [tabNavigate, selectedFolderId]);

    useEffect(() => {
        if (selectedIndex < 0) return;
        document.querySelector(`[data-note-index="${selectedIndex}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, [selectedIndex]);

    useHotkeys([
        { key: "n", handler: createAndNavigate },
        { key: "j", handler: () => setSelectedIndex((i) => Math.min(i + 1, sorted.length - 1)) },
        { key: "arrowdown", handler: () => setSelectedIndex((i) => Math.min(i + 1, sorted.length - 1)) },
        { key: "k", handler: () => setSelectedIndex((i) => Math.max(i - 1, 0)) },
        { key: "arrowup", handler: () => setSelectedIndex((i) => Math.max(i - 1, 0)) },
        { key: "enter", handler: () => { if (sorted[selectedIndex]) tabNavigate(`/note/${sorted[selectedIndex].id}`, { title: sorted[selectedIndex].title || DEFAULT_NOTE_TITLE }); } },
        { key: "x", handler: () => { if (sorted[selectedIndex]) { deleteNote(sorted[selectedIndex].id); setSelectedIndex((i) => Math.max(i - 1, 0)); } } },
        { key: "s", handler: () => setSortMode((m) => m === "recent" ? "created" : "recent") },
        { key: "/", handler: () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true })) },
        { key: "g", handler: () => { selectFolder(null); navigate("/"); } },
    ]);

    const heading = isFavoritesView ? t("sidebar.favorites") : isUncategorizedView ? t("sidebar.uncategorized") : selectedFolder?.name || t("common.allNotes");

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
                <div className="max-w-[1080px] mx-auto px-5 py-7 sm:px-10 sm:py-9">
                    <div className="flex items-start justify-between gap-4 mb-6">
                        <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 group/title">
                                {editingName ? (
                                    <input ref={nameRef} value={nameValue}
                                        onChange={(e) => setNameValue(e.target.value)}
                                        onBlur={commitName}
                                        onKeyDown={(e) => { if (e.key === "Enter") commitName(); if (e.key === "Escape") setEditingName(false); }}
                                        className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--color-ink)] bg-transparent outline-none w-full"
                                    />
                                ) : (
                                    <>
                                        <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.02em] text-[var(--color-ink)]">{heading}</h1>
                                        {selectedFolder && (
                                            <button onClick={startEditName}
                                                className="opacity-0 group-hover/title:opacity-100 transition-opacity p-1 rounded-md text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)]"
                                                aria-label={t("home.editFolderName")}>
                                                <Pencil size={13} />
                                            </button>
                                        )}
                                    </>
                                )}
                            </div>
                            {selectedFolder && (
                                <div className="mt-1.5">
                                    {editingDesc ? (
                                        <textarea ref={descRef} value={descValue}
                                            onChange={(e) => setDescValue(e.target.value)} onBlur={commitDesc}
                                            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commitDesc(); } if (e.key === "Escape") setEditingDesc(false); }}
                                            rows={1} className="block w-full max-w-xl text-[13px] leading-[1.6] text-[var(--color-ink)] bg-transparent outline-none resize-none overflow-hidden"
                                            placeholder={t("home.descriptionPlaceholder")} />
                                    ) : (
                                        <p onClick={startEditDesc}
                                            className={`w-fit max-w-xl cursor-text text-[13px] leading-[1.6] transition-colors ${
                                                selectedFolder.description
                                                    ? "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                                                    : "text-[var(--color-ink-muted)]/40 hover:text-[var(--color-ink-muted)]"
                                            }`}>
                                            {selectedFolder.description || t("home.descriptionPlaceholder")}
                                        </p>
                                    )}
                                </div>
                            )}
                            <p className={`text-xs text-[var(--color-ink-muted)]/65 ${selectedFolder ? "mt-2" : "mt-1.5"}`}>
                                {t(filtered.length === 1 ? "home.fileCount.one" : "home.fileCount.other", { count: filtered.length })}
                            </p>
                        </div>
                        <button onClick={createAndNavigate}
                            className="mt-1 shrink-0 flex items-center gap-1.5 rounded-lg bg-[var(--color-ink)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--color-paper)] transition-all duration-150 hover:opacity-90 active:scale-[0.98]">
                            <Plus size={14} strokeWidth={2} />
                            <span>{t("home.newNote")}</span>
                        </button>
                    </div>

                    <div className="flex items-center gap-1 mb-5">
                        {(["recent", "created"] as const).map((mode) => (
                            <button key={mode} onClick={() => setSortMode(mode)}
                                className={`text-[12.5px] px-2.5 py-1 rounded-[7px] transition-colors ${
                                    sortMode === mode ? "bg-[var(--color-sidebar-active)]/70 text-[var(--color-ink)] font-medium" : "text-[var(--color-ink-muted)]/85 hover:text-[var(--color-ink)]"
                                }`}>
                                {mode === "recent" ? t("home.recentlyModified") : t("home.dateCreated")}
                            </button>
                        ))}
                    </div>

                    {loading && sorted.length === 0 ? (
                        <div className="grid gap-6 [grid-template-columns:repeat(auto-fill,192px)]">
                            {[1, 2, 3, 4, 5, 6].map((i) => (
                                <div key={i} className="h-[256px] rounded-[12px] bg-[var(--color-sidebar-active)]/35 animate-pulse" />
                            ))}
                        </div>
                    ) : sorted.length === 0 ? (
                        <div className="text-center py-28">
                            <p className="font-serif text-[21px] text-[var(--color-ink-muted)]/90 mb-3">
                                {selectedFolderId ? t("home.folderEmpty") : t("home.noNotesYet")}
                            </p>
                            <p className="text-[13px] text-[var(--color-ink-muted)]/60">
                                {t("home.pressNBefore")}{" "}
                                <kbd className="font-mono text-xs px-1 py-0.5 rounded border border-[var(--color-border-warm)]">N</kbd>{" "}
                                {t("home.pressNAfter")}
                            </p>
                        </div>
                    ) : (
                        <NoteFileList
                            notes={sorted}
                            selectedIndex={selectedIndex}
                            onSelect={setSelectedIndex}
                            onOpen={(note) => tabNavigate(`/note/${note.id}`, { title: note.title || DEFAULT_NOTE_TITLE })}
                        />
                    )}
                </div>
            </div>
            <OfflineBanner />
        </>
    );
}
