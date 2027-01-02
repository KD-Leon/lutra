import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Eraser, FileUp, HardDrive, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAdapter } from "@/context/adapter-context";
import { DEFAULT_FOLDER_COLOR, useFolders } from "@/context/folders-context";
import { useNotes } from "@/context/notes-context";
import { useT } from "@/i18n";
import { flushOpenNotes } from "@/lib/note-flush";
import { isDefaultNoteTitle } from "@/lib/note-preview";
import { Card, Group, Row, SecondaryButton } from "./settings-ui";
import { Dialog } from "./dialog";

function formatBytes(bytes: number) {
    const mb = bytes / (1024 * 1024);
    if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
    if (bytes > 0 && mb < 0.1) return "< 0.1 MB";
    return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export function DataSection() {
    const t = useT();
    const adapter = useAdapter();
    const { notes, revalidate } = useNotes();
    const { folders, allFolders, createFolder, space } = useFolders();
    const directory = useRef<HTMLInputElement | null>(null);
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState<"import" | "export" | "cleanup" | null>(null);
    const [waiting, setWaiting] = useState(0);
    const [cleanup, setCleanup] = useState<{ unused: number; history: number; versions: number } | null>(null);
    const [cleanupOpen, setCleanupOpen] = useState(false);
    const [includeHistory, setIncludeHistory] = useState(false);
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

    const [storage, setStorage] = useState<{ used: number; quota: number } | null>(null);
    const [storageFailed, setStorageFailed] = useState(false);
    const loadStorage = useCallback(() => {
        setStorageFailed(false);
        void adapter.getStorageUsage().then(setStorage).catch(() => setStorageFailed(true));
    }, [adapter]);
    useEffect(loadStorage, [loadStorage]);
    const share = storage ? Math.min(1, storage.used / storage.quota) : 0;

    const runImport = async (files: File[]) => {
        if (!files.length || busy) return;
        setBusy("import");
        try {
            const { importMarkdownFiles } = await import("@/lib/markdown-import");
            const byName = new Map(folders.filter(folder => !folder.parent_id).map((folder) => [folder.name, folder.id]));
            const folderFor = async (name: string) => {
                const known = byName.get(name);
                if (known) return known;
                const folder = await createFolder(name, DEFAULT_FOLDER_COLOR);
                byName.set(name, folder.id);
                return folder.id;
            };
            const result = await importMarkdownFiles(adapter, files, folderFor, (done, total) => setProgress({ done, total }), setWaiting, space?.id);
            await revalidate();
            loadStorage();
            if (result.imported) toast.success(t("settings.data.imported", { count: result.imported }));
            if (result.failed) toast.error(t("settings.data.importFailed", { count: result.failed }));
            if (result.failedImages) toast.error(t("settings.data.imagesFailed", { count: result.failedImages }));
        } catch (e) {
            console.error("Import failed:", e);
            toast.error(t("settings.data.importFailed", { count: files.length }));
        } finally {
            setBusy(null);
            setProgress(null);
            setWaiting(0);
        }
    };

    const runExport = async () => {
        if (busy) return;
        setBusy("export");
        try {
            await flushOpenNotes();
            const [{ buildMarkdownArchive, downloadBlob }, all] = await Promise.all([import("@/lib/note-export"), adapter.getNotesWithContent()]);
            const names = new Map(allFolders.map((folder) => [folder.id, folder.name]));
            const archive = await buildMarkdownArchive(all.map((note) => ({
                title: isDefaultNoteTitle(note.title) ? t("common.untitled") : note.title!.trim(),
                content: note.content || "",
                folder: note.folder_id ? names.get(note.folder_id) : undefined,
            })));
            downloadBlob(`lutra-${new Date().toISOString().slice(0, 10)}.zip`, archive);
        } catch (e) {
            console.error("Export failed:", e);
            toast.error(t(e instanceof Error && "code" in e && e.code === "MISSING_EXPORT_MEDIA"
                ? "settings.data.missingMedia" : "share.export.failed"));
        } finally {
            setBusy(null);
        }
    };

    const prepareCleanup = async () => {
        if (busy) return;
        setBusy("cleanup");
        try {
            await flushOpenNotes().catch(() => {});
            const found = await adapter.getStorageCleanup();
            if (!found.unused && !found.history) {
                toast(t("settings.data.cleanupNothing"));
                return;
            }
            setCleanup(found);
            setIncludeHistory(false);
            setCleanupOpen(true);
        } catch (e) {
            console.error("Storage scan failed:", e);
            toast.error(t("settings.data.cleanupFailed"));
        } finally {
            setBusy(null);
        }
    };

    const runCleanup = async () => {
        if (busy) return;
        setBusy("cleanup");
        try {
            const { freed, used, quota } = await adapter.freeStorage(includeHistory);
            setStorage({ used, quota });
            setCleanupOpen(false);
            toast.success(t("settings.data.cleanupDone", { size: formatBytes(freed) }));
        } catch (e) {
            console.error("Storage cleanup failed:", e);
            toast.error(t("settings.data.cleanupFailed"));
        } finally {
            setBusy(null);
        }
    };
    const reclaim = cleanup ? cleanup.unused + (includeHistory ? cleanup.history : 0) : 0;

    const spinner = <Loader2 size={13} aria-hidden className="motion-safe:animate-spin" />;

    return (
        <div className="space-y-6">
            {storageFailed ? (
                <Group label={t("settings.data.storageGroup")}>
                    <Row title={<span role="alert">{t("settings.data.storageUnavailable")}</span>}
                        trailing={<SecondaryButton onClick={loadStorage}>{t("common.retry")}</SecondaryButton>} />
                </Group>
            ) : storage && (
                <Group label={t("settings.data.storageGroup")}>
                    <Card>
                        <div className="pb-3">
                            <Row
                                icon={<HardDrive />}
                                title={t("settings.data.storageTitle")}
                                description={t("settings.data.storageDescription")}
                                trailing={<span className="text-xs tabular-nums text-[var(--color-ink-muted)]">
                                    {t("settings.data.storageUsage", { used: formatBytes(storage.used), quota: formatBytes(storage.quota) })}
                                </span>}
                            />
                            <div role="meter" aria-label={t("settings.data.storageTitle")} aria-valuemin={0} aria-valuemax={storage.quota} aria-valuenow={Math.min(storage.used, storage.quota)}
                                aria-valuetext={t("settings.data.storageUsage", { used: formatBytes(storage.used), quota: formatBytes(storage.quota) })}
                                className="h-1.5 overflow-hidden rounded-full bg-pressed">
                                <div className={`h-full rounded-full ${share > 0.9 ? "bg-[var(--color-danger)]" : "bg-[var(--color-ink)]"}`}
                                    style={{ width: storage.used ? `max(4px, ${share * 100}%)` : 0 }} />
                            </div>
                        </div>
                        <Row
                            icon={<Eraser />}
                            title={t("settings.data.cleanupTitle")}
                            description={t("settings.data.cleanupDescription")}
                            trailing={<SecondaryButton disabled={!!busy || !storage.used} onClick={() => void prepareCleanup()}>
                                {busy === "cleanup" && !cleanupOpen && spinner}{t("settings.data.cleanup")}
                            </SecondaryButton>}
                        />
                    </Card>
                </Group>
            )}
            <Group label={t("settings.data.group")}>
                <Card>
                    <input
                        multiple type="file" className="hidden" ref={node => { directory.current = node; node?.setAttribute("webkitdirectory", ""); }}
                        onChange={event => {
                            void runImport(Array.from(event.currentTarget.files ?? []));
                            event.currentTarget.value = "";
                        }}
                    />
                    <Row icon={<FileUp />} title={t("sidebar.directory")} trailing={<SecondaryButton disabled={!!busy} onClick={() => directory.current?.click()}>{t("settings.data.import")}</SecondaryButton>} />
                    <input ref={input}
                        type="file"
                        multiple
                        accept=".md,.markdown,.mdown,.zip"
                        className="hidden"
                        aria-label={t("settings.data.importTitle")}
                        onChange={(e) => {
                            const files = Array.from(e.currentTarget.files ?? []);
                            e.currentTarget.value = "";
                            void runImport(files);
                        }}
                    />
                    <Row
                        icon={<FileUp />}
                        title={t("settings.data.importTitle")}
                        description={busy === "import" && progress
                            ? <span role="status" className="tabular-nums">{waiting ? t("settings.data.importWaiting", { seconds: waiting }) : t("settings.data.importing", progress)}</span>
                            : t("settings.data.importDescription")}
                        trailing={<SecondaryButton disabled={!!busy} onClick={() => input.current?.click()}>
                            {busy === "import" && spinner}{t("settings.data.import")}
                        </SecondaryButton>}
                    />
                    <Row
                        icon={<Download />}
                        title={t("settings.data.exportTitle")}
                        description={t("settings.data.exportDescription")}
                        trailing={<SecondaryButton disabled={!!busy || !notes.length} onClick={() => void runExport()}>
                            {busy === "export" && spinner}{t("settings.data.export")}
                        </SecondaryButton>}
                    />
                </Card>
            </Group>
            <Dialog open={cleanupOpen} onClose={() => { if (busy !== "cleanup") setCleanupOpen(false); }} title={t("settings.data.cleanupQuestion")} panelClassName="w-full max-w-[360px] overflow-hidden">
                {cleanup && <>
                    <div className="space-y-1 p-3.5">
                        <h2 className="text-[14px] font-semibold text-[var(--color-ink)]">{t("settings.data.cleanupQuestion")}</h2>
                        <p className="text-[13px] leading-relaxed text-pretty text-[var(--color-ink-muted)]">
                            {cleanup.unused ? t("settings.data.cleanupUnused", { size: formatBytes(cleanup.unused) }) : t("settings.data.cleanupNoUnused")}
                        </p>
                        {cleanup.history > 0 && (
                            <label className="mt-2.5 flex cursor-pointer items-start gap-2 rounded-md border border-[var(--color-border-warm)] p-2.5">
                                <input type="checkbox" checked={includeHistory} disabled={busy === "cleanup"} onChange={(e) => setIncludeHistory(e.target.checked)}
                                    className="mt-0.5 size-3.5 shrink-0 accent-[var(--color-ink)]" />
                                <span className="min-w-0">
                                    <span className="block text-[13px] font-medium leading-snug text-[var(--color-ink)]">{t("settings.data.cleanupHistory", { size: formatBytes(cleanup.history) })}</span>
                                    <span className="mt-0.5 block text-xs leading-normal text-pretty text-[var(--color-ink-muted)]">{t("settings.data.cleanupHistoryHint", { count: cleanup.versions })}</span>
                                </span>
                            </label>
                        )}
                    </div>
                    <div className="ui-dialog-foot">
                        <button type="button" autoFocus disabled={busy === "cleanup"} onClick={() => setCleanupOpen(false)} className="ui-btn ui-btn-ghost">{t("common.cancel")}</button>
                        <button type="button" disabled={busy === "cleanup" || !reclaim} onClick={() => void runCleanup()} className="ui-btn ui-btn-danger">
                            {busy === "cleanup" && spinner}{reclaim ? t("settings.data.cleanupConfirm", { size: formatBytes(reclaim) }) : t("settings.data.cleanup")}
                        </button>
                    </div>
                </>}
            </Dialog>
        </div>
    );
}
