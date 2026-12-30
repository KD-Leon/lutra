import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { ChevronLeft, Folder, LogOut, Loader2, Search, Users, X } from "lucide-react";
import { LevelBadge } from "@/components/access-request";
import { toast } from "sonner";
import { PersonAvatar } from "@/components/collaborator-avatar";
import { FolderIcon } from "@/components/folder-icon";
import { LibraryEmpty, LibraryRow, ListAction } from "@/components/library-list";
import { useAdapter } from "@/context/adapter-context";
import { useCollaboration } from "@/context/collaboration-context";
import { useLanguage, useT } from "@/i18n";
import type { SharedFolder, SharedNote } from "@/lib/adapter";
import { formatClockTime, formatShortDate } from "@/lib/date-utils";
import { isDefaultNoteTitle } from "@/lib/note-preview";
import { usePageTitle } from "@/lib/use-page-title";


const folderKey = (folder: { owner_id: string; id: string }) => `${folder.owner_id}:${folder.id}`;

export function SharedWithMePage() {
    const t = useT();
    const language = useLanguage();
    const adapter = useAdapter();
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const { notes, folders, status, refresh } = useCollaboration();
    const [query, setQuery] = useState("");
    const [hits, setHits] = useState<{ q: string; found: Map<string, string> } | null>(null);
    const openFolder = folders.find((folder) => folderKey(folder) === params.get("folder"));
    usePageTitle(openFolder?.name ?? t("collab.sharedTitle"));

    useEffect(() => { refresh(); }, [refresh]);
    const unseen = openFolder?.unread ? folderKey(openFolder) : null;
    useEffect(() => {
        if (!unseen) return;
        const [ownerId, folderId] = unseen.split(":");
        adapter.seeSharedFolder(ownerId!, folderId!).then(refresh).catch(() => {});
    }, [adapter, unseen, refresh]);

    const q = query.trim();
    useEffect(() => {
        if (!q || !adapter.searchNotes) return;
        let active = true;
        const timer = window.setTimeout(() => {
            adapter.searchNotes!(q, 100, "shared").then((rows) => {
                if (active) setHits({ q, found: new Map(rows.filter((row) => row.shared).map((row) => [row.id, row.preview ?? ""])) });
            }).catch(() => {});
        }, 180);
        return () => { active = false; window.clearTimeout(timer); };
    }, [adapter, q]);

    const titleOf = (value: string) => isDefaultNoteTitle(value) ? t("common.untitled") : value.trim();
    const stamp = (ts: number) => t("collab.updatedAt", { date: `${formatShortDate(ts, language)} ${formatClockTime(ts, language)}` });

    const visible = useMemo(() => {
        const needle = q.toLowerCase();
        const found = hits?.q === q ? hits.found : null;
        return notes.filter((note) => {
            const inFolder = note.folder ? `${note.owner_id}:${note.folder.id}` : null;
            if (openFolder && inFolder !== folderKey(openFolder)) return false;
            if (!needle) return openFolder ? true : !note.folder;
            if (found?.has(note.id)) return true;
            return [note.title, note.preview, note.owner_name, note.folder?.name].some((value) => value?.toLowerCase().includes(needle));
        }).map((note) => ({ ...note, preview: found?.get(note.id) || note.preview }));
    }, [notes, q, hits, openFolder]);

    const visibleFolders = openFolder ? [] : folders.filter((folder) => !q || [folder.name, folder.owner_name].some((v) => v.toLowerCase().includes(q.toLowerCase())));

    const leaveNote = async (note: SharedNote) => {
        try { await adapter.leaveSharedNote?.(note.id); refresh(); } catch { toast.error(t("errors.adapter.deleteShare")); }
    };
    const leaveFolder = async (folder: SharedFolder) => {
        try {
            await adapter.leaveSharedFolder(folder.owner_id, folder.id);
            setParams({}, { replace: true });
            refresh();
        } catch { toast.error(t("errors.adapter.deleteShare")); }
    };

    const total = notes.length + folders.filter((f) => !f.count).length;
    const sharer = (item: SharedNote | SharedFolder) => (
        <span className="inline-flex min-w-0 items-center gap-1.5">
            <PersonAvatar id={item.owner_id} name={item.owner_name} image={item.owner_image} size={16} />
            <span className="truncate">{t("collab.sharedFrom", { name: item.owner_name })}</span>
        </span>
    );

    return (
        <section className="ui-page library-page">
            <header className="mb-4 flex min-h-[30px] flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                    {openFolder && (
                        <button type="button" className="ui-icon-btn -ml-1" aria-label={t("common.back")} onClick={() => setParams({})}>
                            <ChevronLeft size={16} />
                        </button>
                    )}
                    {openFolder && <span className="inline-flex" style={{ color: openFolder.color }}><FolderIcon name={openFolder.icon} size={17} /></span>}
                    <h1 className="ui-page-title truncate">{openFolder?.name ?? t("collab.sharedTitle")}</h1>
                    {status === "ready" && <span className="ui-count">{openFolder ? openFolder.count : notes.length}</span>}
                </div>
                {total > 0 && (
                    <label className="ui-input flex w-full items-center gap-1.5 @lg:w-60">
                        <Search size={13} aria-hidden className="shrink-0 text-[var(--color-ink-muted)]" />
                        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("collab.searchShared")}
                            aria-label={t("collab.searchShared")} className="min-w-0 flex-1 bg-transparent text-base outline-none sm:text-[13px] [&::-webkit-search-cancel-button]:hidden" />
                        {query && <button type="button" aria-label={t("common.close")} onClick={() => setQuery("")} className="text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"><X size={13} /></button>}
                    </label>
                )}
            </header>

            {openFolder && (
                <div className="-mt-1 mb-4 flex flex-wrap items-center gap-2 text-xs text-[var(--color-ink-muted)]">
                    {sharer(openFolder)}
                    <LevelBadge level={openFolder.permission} />
                    <span className="flex-1" />
                    <ListAction variant="quiet" leading={<LogOut size={14} aria-hidden />} label={t("collab.leaveFolder")} confirm={t("collab.leaveFolderHint")} danger onClick={() => void leaveFolder(openFolder)} />
                </div>
            )}

            {status === "loading" ? (
                <p role="status" className="flex items-center justify-center gap-2 py-24 text-[13px] text-[var(--color-ink-muted)]"><Loader2 size={14} className="motion-safe:animate-spin" />{t("common.loading")}</p>
            ) : status === "error" ? (
                <div role="alert" className="py-24 text-center text-[13px]">
                    <p className="mb-3 text-[var(--color-ink-muted)]">{t("home.loadFailed")}</p>
                    <ListAction label={t("common.retry")} onClick={refresh} />
                </div>
            ) : total === 0 ? (
                <LibraryEmpty icon={Users} title={t("collab.sharedEmpty")} />
            ) : !visible.length && !visibleFolders.length ? (
                <LibraryEmpty icon={q ? Search : Folder} title={q ? t("collab.noResults") : t("sidebar.emptyFolder")} />
            ) : (
                <div className="space-y-5">
                    {visibleFolders.length > 0 && (
                        <div>
                            <h2 className="mb-1.5 text-xs font-medium text-[var(--color-ink-muted)]">{t("collab.folders")}</h2>
                            <ul className="library-list">
                                {visibleFolders.map((folder) => (
                                    <LibraryRow key={folderKey(folder)} title={folder.name} unread={!!folder.unread}
                                        icon={<span className="inline-flex w-8 shrink-0 justify-center" style={{ color: folder.color }}><FolderIcon name={folder.icon} size={23} /></span>}
                                        metadata={<>{sharer(folder)}<span>{t("collab.folderCount", { count: folder.count })}</span></>}
                                        onOpen={() => { setQuery(""); setParams({ folder: folderKey(folder) }); }}>
                                        <LevelBadge level={folder.permission} />
                                    </LibraryRow>
                                ))}
                            </ul>
                        </div>
                    )}
                    {visible.length > 0 && (
                        <div>
                            {visibleFolders.length > 0 && <h2 className="mb-1.5 text-xs font-medium text-[var(--color-ink-muted)]">{t("collab.notes")}</h2>}
                            <ul className="library-list">
                                {visible.map((note) => (
                                    <LibraryRow key={note.id} title={titleOf(note.title)} unread={!!note.unread} detail={note.preview}
                                        metadata={<>{sharer(note)}{note.folder && !openFolder && <span className="truncate">{note.folder.name}</span>}
                                            <span className="tabular-nums">{stamp(note.updated_at)}</span></>}
                                        onOpen={() => navigate(`/note/${note.id}?shared=1&from=shared-with-me`)}>
                                        <LevelBadge level={note.permission} />
                                        {!note.folder && <ListAction label={t("sidebar.leaveShared")} confirm={t("sidebar.leaveSharedHint")} danger
                                            icon={<LogOut size={14} strokeWidth={1.7} />} onClick={() => void leaveNote(note)} />}
                                    </LibraryRow>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}
