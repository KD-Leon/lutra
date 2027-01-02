import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { BookOpenCheck, Ellipsis, MessageSquare, Star, Users, X } from "lucide-react";
import { toast } from "sonner";
import type { Folder as NoteFolder, Note } from "@/lib/adapter";
import { ArtifactPaper } from "./artifact-preview";
import { readArtifact, artifactFormat, type ArtifactFile } from "@/lib/artifact";
import { useAdapter } from "@/context/adapter-context";
import { useLanguage, useT } from "@/i18n";
import { formatShortDate } from "@/lib/date-utils";
import { bookDetails, type Edition, editions, firstCoverImage, readCover, type Cover } from "@/lib/book-cover";
import { noteDragProps } from "@/lib/note-drag";
import { isDefaultNoteTitle } from "@/lib/note-preview";
import { mediaThumbnailUrl } from "@/lib/media-image";
import { Dialog } from "./dialog";
import { FolderIcon } from "./folder-icon";
import { BookVolume, EditionArt } from "./book-volume";

export const CoverArt = memo(function CoverArt({ cover }: { cover: Cover }) {
    const adapter = useAdapter();
    const [failed, setFailed] = useState(false);
    if (cover.startsWith("media:") && !failed) {
        return <img className="book-photo" alt="" loading="lazy" decoding="async" draggable={false}
            src={mediaThumbnailUrl(adapter.getMediaUrl(cover.slice(6)))} onError={() => setFailed(true)} />;
    }
    return <EditionArt edition={editions.find(item => item === cover) ?? editions[0]} />;
});

function setTilt(el: HTMLButtonElement, clientX: number, clientY: number) {
    if (!window.matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)").matches) return;
    const rect = el.getBoundingClientRect();
    const x = (clientX - rect.left) / rect.width - 0.5;
    const y = (clientY - rect.top) / rect.height - 0.5;
    el.style.setProperty("--tilt-x", `${(-y * 8).toFixed(1)}deg`);
    el.style.setProperty("--tilt-y", `${(x * 10).toFixed(1)}deg`);
    el.style.setProperty("--glint", `${(x * 70).toFixed(1)}%`);
}

function ArtifactCover({ id, title }: { id: string; title: string }) {
    const adapter = useAdapter();
    const ref = useRef<HTMLSpanElement>(null);
    const [file, setFile] = useState<ArtifactFile | null>(null);
    useEffect(() => {
        let live = true;
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry?.isIntersecting) return;
            observer.disconnect();
            adapter.getNote(id).then(note => {
                if (!live || !note?.content) return;
                setFile(readArtifact(note.content));
            }).catch(() => { if (live) setFile(null); });
        });
        observer.observe(ref.current!);
        return () => { live = false; observer.disconnect(); };
    }, [adapter, id]);
    const format = file?.format ?? artifactFormat(title);
    const preview = format === "html" || format === "svg";
    return <span ref={ref} inert className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden bg-[var(--color-card)]">
        {preview && file && <span className="absolute inset-0 h-[500%] w-[500%] origin-top-left scale-[0.2]">
            <ArtifactPaper source={file.source} title={title} />
        </span>}
        {format && <img alt={format.toUpperCase()} src={`/artifacts/${preview ? "paper-mini" : "paper"}/${format}.svg`}
            className={preview ? "absolute bottom-2 right-2 size-8 rounded-lg bg-[var(--color-card)] p-1" : "w-3/5"} />}
    </span>;
}

export function Book({ note, index, selected, folder, shared, storageKey, edition, onOpen, onChoose, prefetch, style }: {
    note: Note; index: number; selected: boolean; folder?: NoteFolder; shared: boolean;
    storageKey: string; edition?: Edition; onOpen: () => void; onChoose: () => void; prefetch: () => void; style: CSSProperties;
}) {
    const t = useT();
    const language = useLanguage();
    const [details, setDetails] = useState<ReturnType<typeof bookDetails>>();
    useLayoutEffect(() => {
        const saved = bookDetails(storageKey);
        if (saved) setDetails(saved);
    }, [storageKey]);
    const [choice] = useState(() => readCover(storageKey));
    const cover = choice ?? edition ?? editions[0];
    const frame = useRef<number | undefined>(undefined);
    function stopTilt() {
        if (frame.current !== undefined) cancelAnimationFrame(frame.current);
        frame.current = undefined;
    }
    useEffect(() => stopTilt, []);
    function move(event: PointerEvent<HTMLButtonElement>) {
        if (event.pointerType !== "mouse") return;
        const { currentTarget, clientX, clientY } = event;
        stopTilt();
        frame.current = requestAnimationFrame(() => {
            frame.current = undefined;
            setTilt(currentTarget, clientX, clientY);
        });
    }
    const title = isDefaultNoteTitle(note.title) ? t("common.untitled") : note.title.trim();
    const thumbnail = note.kind === "artifact" && !choice;
    const preview = note.kind === "artifact" ? undefined : note.preview?.trim();
    const size = details?.size ?? preview?.length ?? 0;
    const depth = size > 3500 ? 4 : size > 500 ? 3 : size > 100 ? 2 : size > 12 ? 1 : 0;
    return (
        <div className="book-slot" style={style}>
            <button type="button" className="note-card" data-note-index={index} data-note-id={note.id}
                aria-label={title} data-selected={selected || undefined} data-depth={depth} data-preview={preview ? "" : undefined}
                {...note.kind === "artifact" ? {} : noteDragProps(note.id)} onFocus={prefetch} onMouseEnter={prefetch} onPointerMove={move} onPointerLeave={stopTilt} onClick={onOpen}>
                <BookVolume cover={cover} title={thumbnail ? "" : title} preview={preview} tabs={<>
                    {shared && <span className="book-tab book-shared" aria-label={t("sidebar.sharedByMe")}><Users size={12} /></span>}
                    {!!details?.comments && <span className="book-tab book-comments" aria-label={t("home.cover.comments")}><MessageSquare size={12} /></span>}
                </>} badges={<>
                    {!!note.published && <span className="book-seal" aria-label={t("sidebar.published")}><BookOpenCheck size={15} /></span>}
                    {!!note.favorite && <span className="book-ribbon" aria-label={t("sidebar.favorite")}><Star size={10} fill="currentColor" /></span>}
                </>}>
                    {thumbnail ? <ArtifactCover key={note.updated_at} id={note.id} title={title} /> : <CoverArt key={cover} cover={cover} />}
                </BookVolume>
                <span className="book-meta">
                    {thumbnail ? <span className="truncate">{title}</span> : <span className="shrink-0 tabular-nums">{formatShortDate(note.updated_at, language)}</span>}
                    {folder && <><span className="shrink-0" style={{ color: folder.color }}><FolderIcon name={folder.icon} size={12} /></span>
                        <span className="truncate">{folder.name}</span></>}
                </span>
            </button>
            <button type="button" className="ui-icon-btn book-more" aria-label={t("home.cover.change")} data-tip={t("home.cover.change")} onClick={onChoose}>
                <Ellipsis size={16} />
            </button>
        </div>
    );
}

export function CoverPicker({ note, edition, storageKey, close, changed }: {
    note: Note; edition?: Edition; storageKey: string; close: () => void; changed: (key: string) => void;
}) {
    const t = useT();
    const adapter = useAdapter();
    const [image, setImage] = useState<Cover | null | "failed">();
    const [uploading, setUploading] = useState(false);
    const picker = useRef<HTMLInputElement>(null);
    const current = readCover(storageKey) ?? edition ?? editions[0];
    useEffect(() => {
        let active = true;
        adapter.getNote(note.id).then(row => {
            if (!active) return;
            if (!row) return setImage("failed");
            setImage(row.content ? firstCoverImage(row.content) ?? null : null);
        }).catch(() => { if (active) setImage("failed"); });
        return () => { active = false; };
    }, [adapter, note.id]);
    function apply(value?: Cover) {
        try {
            if (value) localStorage.setItem(storageKey, value);
            else localStorage.removeItem(storageKey);
        } catch {
            toast.error(t("home.cover.failed"));
            return;
        }
        changed(storageKey);
        close();
    }
    const covers: readonly Cover[] = image && image !== "failed" ? [image, ...editions] : editions;
    return (
        <Dialog open onClose={close} title={t("home.cover.change")} panelClassName="w-full max-w-md max-h-[85dvh] overflow-y-auto p-4">
            <input hidden type="file" accept="image/png,image/jpeg,image/webp" ref={picker} onChange={async event => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file || uploading) return;
                setUploading(true);
                try {
                    const media = await adapter.uploadMedia(file);
                    if (picker.current) apply(`media:${media.id}`);
                } catch { toast.error(t("home.cover.failed")); }
                finally { setUploading(false); }
            }} />
            <button className="ui-btn" disabled={uploading} onClick={() => picker.current?.click()}>{t("sidebar.coverUpload")}</button>
            <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">{t("home.cover.change")}</h2>
                <button className="ui-icon-btn" onClick={close} aria-label={t("common.close")}><X size={16} /></button>
            </div>
            <div className="my-4 grid grid-cols-4 gap-3" aria-busy={image === undefined}>
                {covers.map(cover => (
                    <button type="button" className="book-sample" key={cover} aria-pressed={cover === current} onClick={() => apply(cover)}>
                        <span className="book-face" data-edition={cover.startsWith("media:") ? "photo" : cover}><CoverArt cover={cover} /></span>
                        <span className="text-xs">{t(`home.cover.${editions.find(item => item === cover) ?? "image"}`)}</span>
                    </button>
                ))}
            </div>
            {image === "failed" && <p role="status" className="text-xs">{t("home.cover.unavailable")}</p>}
            <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[var(--color-ink-muted)]">{t("home.cover.local")}</span>
                <button className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => apply()}>{t("home.cover.reset")}</button>
            </div>
        </Dialog>
    );
}
