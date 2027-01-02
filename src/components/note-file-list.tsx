import { artifactDocument, artifactSandbox } from "@/lib/artifact-document";
import { readArtifact, artifactFormat, formatLabel, workFormat } from "@/lib/artifact";
import { folderTree } from "@/lib/folder-tree";
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { noteDragProps } from "@/lib/note-drag";
import { CARD_WIDTH, COVER_RATIO, GRID_GAP, META_HEIGHT, gridStyle, shelfSlot } from "@/lib/shelf-layout";
import { ArrowUp, ArrowDown, BookOpen, Ellipsis, Folder, FolderMinus, Star, Trash2 } from "lucide-react";
import type { Note } from "@/lib/adapter";
import { FolderIcon } from "./folder-icon";
import { LibraryRow, ListAction, RowActions, useLibraryLocation } from "./library-list";
import { useLanguage, useT } from "@/i18n";
import { formatShortDate } from "@/lib/date-utils";
import { isDefaultNoteTitle } from "@/lib/note-preview";
import { useContextMenu, type ContextMenuItem } from "./context-menu";
import { useSpaceMoves } from "./space-picker";
import { useFolders } from "@/context/folders-context";
import { useAdapter } from "@/context/adapter-context";
import { useAuth } from "@/context/auth-context";
import { coverKey, readCover, shelfEditions } from "@/lib/book-cover";
import { Book, CoverArt, CoverPicker } from "./book";
import { BookArt } from "./book-art";
import { useNotes } from "@/context/notes-context";

// Warm the lazy editor chunk (≈250KB gzip) on hover/focus so opening a note
// doesn't wait on a cold download. Deduped — the browser caches the module.
let editorPrefetched = false;
function prefetchEditor() {
    if (editorPrefetched) return;
    editorPrefetched = true;
    Promise.all([import("@/client/pages/note"), import("@/components/editor")]).catch(() => { editorPrefetched = false; });
}

const OVERSCAN_ROWS = 3;

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
    let node = el?.parentElement ?? null;
    while (node) {
        const overflowY = getComputedStyle(node).overflowY;
        if (overflowY === "auto" || overflowY === "scroll") return node;
        node = node.parentElement;
    }
    return null;
}



export function NoteGridSkeleton() {
    return (
        <div className="grid" style={gridStyle} aria-busy="true">
            {Array.from({ length: 4 }, (_, index) => (
                <div key={index} style={shelfSlot}><div className="h-full rounded-l-md rounded-r-xl bg-hover motion-safe:animate-pulse" /></div>
            ))}
        </div>
    );
}

/**
 * Windowed card grid. The page scrolls in <main>, so the window comes from the
 * scroll parent's position; only visible rows plus overscan are in the DOM.
 * Columns are derived from the measured width to keep the same fixed-width
 * column layout without rendering every card for large libraries.
 */
function VirtualNoteGrid({ notes, renderBook, selectedIndex }: {
    notes: Note[];
    renderBook: (note: Note, index: number, style: CSSProperties) => ReactNode;
    selectedIndex: number;
}) {
    const containerRef = useRef<HTMLDivElement>(null);
    const [scrollParent, setScrollParent] = useState<HTMLElement | null>(null);
    const [width, setWidth] = useState(0);
    const [range, setRange] = useState({ start: 0, end: 0 });

    useEffect(() => {
        setScrollParent(findScrollParent(containerRef.current));
    }, []);

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const measure = () => setWidth(el.clientWidth);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    const cardWidth = Math.min(CARD_WIDTH, Math.max(0, (width - GRID_GAP) / 2));
    const columns = Math.max(2, Math.floor((width + GRID_GAP) / (cardWidth + GRID_GAP)));
    const cardHeight = cardWidth / COVER_RATIO + META_HEIGHT;
    const rowHeight = cardHeight + GRID_GAP;
    const rowCount = Math.ceil(notes.length / columns);

    useEffect(() => {
        if (!scrollParent || !containerRef.current || width === 0) return;
        const container = containerRef.current;

        const update = () => {
            const parentRect = scrollParent.getBoundingClientRect();
            const offsetInParent =
                container.getBoundingClientRect().top - parentRect.top + scrollParent.scrollTop;
            const top = scrollParent.scrollTop - offsetInParent;
            const height = scrollParent.clientHeight;
            const start = Math.max(0, Math.floor(top / rowHeight) - OVERSCAN_ROWS);
            const end = Math.min(
                rowCount,
                Math.ceil((top + height) / rowHeight) + OVERSCAN_ROWS
            );
            setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
        };

        update();
        scrollParent.addEventListener("scroll", update, { passive: true });
        window.addEventListener("resize", update);
        return () => {
            scrollParent.removeEventListener("scroll", update);
            window.removeEventListener("resize", update);
        };
    }, [scrollParent, rowCount, width, columns, rowHeight]);

    useEffect(() => {
        if (!scrollParent || !containerRef.current || selectedIndex < 0 || width === 0) return;
        const container = containerRef.current;
        const parentRect = scrollParent.getBoundingClientRect();
        const offsetInParent =
            container.getBoundingClientRect().top - parentRect.top + scrollParent.scrollTop;
        const rowTop = offsetInParent + Math.floor(selectedIndex / columns) * rowHeight;
        const rowBottom = rowTop + cardHeight;
        if (rowTop < scrollParent.scrollTop) {
            scrollParent.scrollTo({ top: rowTop - 16, behavior: "smooth" });
        } else if (rowBottom > scrollParent.scrollTop + scrollParent.clientHeight) {
            scrollParent.scrollTo({
                top: rowBottom - scrollParent.clientHeight + 16,
                behavior: "smooth",
            });
        }
    }, [scrollParent, selectedIndex, columns, width, rowHeight, cardHeight]);

    const cards = useMemo(() => {
        if (width === 0) return [];
        const out: Array<{ note: Note; index: number; top: number; left: number }> = [];
        const startIndex = range.start * columns;
        const endIndex = Math.min(notes.length, range.end * columns);
        for (let index = startIndex; index < endIndex; index++) {
            const note = notes[index];
            if (!note) continue;
            const row = Math.floor(index / columns);
            const col = index % columns;
            out.push({
                note,
                index,
                top: row * rowHeight,
                left: col * (cardWidth + GRID_GAP),
            });
        }
        return out;
    }, [notes, range.start, range.end, columns, cardWidth, width, rowHeight]);

    return (
        <div
            ref={containerRef}
            className="relative"
            style={{ height: Math.max(0, rowCount * rowHeight - GRID_GAP) }}
        >
            {cards.map(({ note, index, top, left }) => renderBook(note, index, {
                position: "absolute", top, left, width: cardWidth, height: cardHeight,
            }))}
        </div>
    );
}

const WorkThumbnail = memo(function WorkThumbnail({ id, title }: { id: string; title: string }) {
    const adapter = useAdapter();
    const language = useLanguage();
    const t = useT();
    const frame = useRef<HTMLSpanElement>(null);
    const [visible, setVisible] = useState(false);
    const [html, setHtml] = useState<string | null>();
    useEffect(() => {
        const box = frame.current!;
        const resize = new ResizeObserver(([entry]) => {
            box.style.setProperty("--preview-scale", String(entry.contentRect.width / 720));
        });
        const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
        resize.observe(box);
        observer.observe(box);
        return () => { observer.disconnect(); resize.disconnect(); };
    }, []);
    useEffect(() => {
        if (!visible) return;
        let live = true;
        adapter.getNote(id).then(note => {
            if (!live) return;
            const file = note?.content && readArtifact(note.content);
            setHtml(file ? artifactDocument(file, location.origin, language) : null);
        }).catch(() => { if (live) setHtml(null); });
        return () => { live = false; setHtml(undefined); };
    }, [adapter, id, language, visible]);
    return <span ref={frame} className="work-thumbnail" inert>
        {visible && html && <iframe title={title} tabIndex={-1} sandbox={artifactSandbox} referrerPolicy="no-referrer" srcDoc={html} />}
        {visible && !html && (html === null ? t("home.works.unavailable") : t("common.loading"))}
    </span>;
});

function WorkList({ notes, selected, open, menu }: {
    notes: Note[]; selected: number; open: (index: number) => void; menu: (event: React.MouseEvent) => void;
}) {
    const t = useT();
    return <ul className="work-gallery" onContextMenu={menu}>{notes.map((note, index) => {
            const format = workFormat(note);
            const name = format && artifactFormat(note.title) === format ? note.title.slice(0, note.title.lastIndexOf(".")) : note.title;
            return <li className="work-item" key={note.id} data-note-id={note.id} data-note-index={index} data-selected={selected === index || undefined}>
                <button type="button" className="work-name" onClick={() => open(index)} title={note.title}>
                    <WorkThumbnail key={note.updated_at} id={note.id} title={note.title} />
                    <span className="truncate">{name || note.title || t("common.untitled")}</span>
                    {!!note.favorite && <Star size={14} aria-label={t("sidebar.favorite")} />}
                    <span className="work-format">{format ? formatLabel(format) : "—"}</span>
                </button>
                <button type="button" className="ui-icon-btn" aria-label={t("sidebar.moreActions")} onClick={menu}><Ellipsis size={16} /></button>
            </li>;
        })}</ul>;
}

function NoteFileListComponent({
    notes,
    onOpen,
    selectedIndex = -1,
    onSelect,
    compact = false,
    favorites = false,
    artifacts = false,
    onReorder, manual,
}: {
    notes: Note[];
    onOpen: (note: Note) => void;
    selectedIndex?: number;
    onSelect?: (index: number) => void;
    compact?: boolean;
    favorites?: boolean;
    artifacts?: boolean;
    onReorder?: (from: number, to: number) => void;
    manual?: boolean;
}) {
    const t = useT();
    const language = useLanguage();
    const { openMenu } = useContextMenu();
    const { folders, space } = useFolders();
    const tree = useMemo(() => folderTree(folders), [folders]);
    const spaceMoves = useSpaceMoves();
    const { notes: library, moveNoteToFolder, deleteNote, setNoteFavorite } = useNotes();

    const { user } = useAuth();
    const adapter = useAdapter();
    const [editingCover, setEditingCover] = useState<Note | null>(null);
    const defaults = useMemo(() => shelfEditions(compact ? [] : library), [compact, library]);
    const location = useLibraryLocation();
    const dragged = useRef<string | null>(null);
    const [revisions, setRevisions] = useState<Record<string, number>>({});
    const [outgoing, setOutgoing] = useState<Set<string>>();
    const owner = user?.id ?? "";
    useEffect(() => {
        setOutgoing(undefined);
        if (compact || favorites || !owner || !adapter.getSharedByMe) return;
        let active = true;
        adapter.getSharedByMe().then(rows => {
            if (active) setOutgoing(new Set(rows.map(row => row.folder_id ? "folder:" + row.folder_id : row.id)));
        }).catch(() => { if (active) setOutgoing(undefined); });
        return () => { active = false; };
    }, [adapter, compact, favorites, owner]);

    function handleCardContextMenu(e: React.MouseEvent) {
        const card = (e.target as HTMLElement).closest("[data-note-id]") as HTMLElement | null;
        const note = card ? notes.find((n) => n.id === card.dataset.noteId) : undefined;
        if (!note) return;
        e.preventDefault();
        e.stopPropagation();

        const moveTargets: ContextMenuItem[] = [
            ...spaceMoves(note.id, note.folder_id),
            ...(note.folder_id && note.folder_id !== space?.id ? [{
                type: "action" as const,
                label: t("sidebar.moveOutOfFolder"),
                icon: <FolderMinus size={14} />,
                onSelect: () => moveNoteToFolder(note.id, space?.id ?? null),
            }] : []),
            ...tree.ordered.filter((f) => note.kind !== "artifact" && f.id !== note.folder_id).map((f) => ({
                type: "action" as const,
                label: tree.path(f.id).map(p => p.name).join(" / "),
                icon: <span className="inline-flex" style={{ color: f.color }}><FolderIcon name={f.icon} size={14} /></span>,
                onSelect: () => moveNoteToFolder(note.id, f.id),
            })),
        ];
        const items: ContextMenuItem[] = [];
        const isFavorite = !!note.favorite;
        items.push({
            type: "action",
            label: isFavorite ? t("sidebar.unfavorite") : t("sidebar.favorite"),
            icon: <Star size={14} fill={isFavorite ? "currentColor" : "none"} />,
            onSelect: () => setNoteFavorite(note.id, !isFavorite),
        });
        if (!artifacts && !favorites && !compact) items.push({
            type: "action", label: t("home.cover.change"), icon: <BookOpen size={14} />, onSelect: () => setEditingCover(note),
        });
        if (moveTargets.length > 0) items.push({ type: "submenu", label: t("sidebar.moveTo"), icon: <Folder size={14} />, items: moveTargets });
        items.push({ type: "separator" });
        items.push({ type: "action", label: t("common.delete"), icon: <Trash2 size={14} />, danger: true, onSelect: () => { void deleteNote(note.id); } });
        openMenu({ x: e.clientX, y: e.clientY, id: note.id, items });
    }

    if (notes.length === 0) return null;

    if (artifacts) return <WorkList notes={notes} selected={selectedIndex} menu={handleCardContextMenu}
        open={index => { onSelect?.(index); onOpen(notes[index]); }} />;

    if (favorites) {
        return (
            <><BookArt /><ul className="library-list" onContextMenu={handleCardContextMenu}
                onDragStart={event => { dragged.current = (event.target as Element).closest<HTMLElement>("[data-note-id]")?.dataset.noteId ?? null; }}
                onDragEnd={() => { dragged.current = null; }}
                onDragOver={event => { if (dragged.current && onReorder) event.preventDefault(); }}
                onDrop={event => {
                    const target = (event.target as Element).closest<HTMLElement>("[data-note-index]");
                    if (!dragged.current || !target || !onReorder) return;
                    event.preventDefault();
                    onReorder(notes.findIndex(n => n.id === dragged.current), Number(target.dataset.noteIndex));
                    dragged.current = null;
                }}>
                {notes.map((note, index) => {
                    const cover = readCover(coverKey(owner, note.id)) ?? defaults.get(note.id);
                    const title = isDefaultNoteTitle(note.title) ? t("common.untitled") : note.title.trim();
                    return (
                    <LibraryRow key={note.id} noteId={note.id} index={index} selected={selectedIndex === index}
                        icon={cover && <span className="library-cover" data-edition={cover} aria-hidden><CoverArt cover={cover} /></span>}
                        title={title}
                        date={t("collab.updatedAt", { date: formatShortDate(note.updated_at, language, true) })}
                        detail={location(note.folder_id)}
                        onOpen={() => { onSelect?.(index); onOpen(note); }}>
                        {manual && onReorder && <RowActions title={title}>
                            <ListAction icon={<ArrowUp size={15} />} disabled={!index} label={t("home.moveUp")} onClick={() => onReorder(index, index - 1)} />
                            <ListAction icon={<ArrowDown size={15} />} disabled={index === notes.length - 1} label={t("home.moveDown")} onClick={() => onReorder(index, index + 1)} />
                        </RowActions>}
                        <ListAction icon={<Star size={16} fill="currentColor" />} label={t("sidebar.unfavorite")} onClick={() => setNoteFavorite(note.id, false)} />
                    </LibraryRow>
                );})}
            </ul></>
        );
    }

    if (compact) {
        return (
            <div className="space-y-px" onContextMenu={handleCardContextMenu}>
                {notes.map((note, i) => (
                    <button
                        key={note.id}
                        data-note-id={note.id}
                        {...noteDragProps(note.id)}
                        onClick={() => {
                            onSelect?.(i);
                            onOpen(note);
                        }}
                        className={`w-full flex h-8 items-center gap-2 px-2.5 rounded-md text-left text-[13px] transition-colors duration-100 ${
                            selectedIndex === i
                                ? "bg-[var(--color-sidebar-active)] text-[var(--color-ink)]"
                                : "text-[var(--color-ink-muted)] hover:bg-[var(--color-sidebar-active)]/60 hover:text-[var(--color-ink)]"
                        }`}
                    >
                        <span className="truncate">{isDefaultNoteTitle(note.title) ? t("common.untitled") : note.title!.trim()}</span>
                    </button>
                ))}
            </div>
        );
    }

    function renderBook(note: Note, index: number, style: CSSProperties) {
        const folder = note.folder_id ? folders.find(f => f.id === note.folder_id) : undefined;
        const key = coverKey(owner, note.id);
        return (
            <Book key={key + ":" + (revisions[key] ?? 0)} storageKey={key} note={note} index={index} selected={index === selectedIndex}
                folder={note.kind === "artifact" ? undefined : folder} shared={!!(note.shared || outgoing?.has(note.id) || (space && outgoing?.has("folder:" + space.id)))}
                edition={defaults.get(note.id)} style={style} prefetch={prefetchEditor} onChoose={() => setEditingCover(note)}
                onOpen={() => { onSelect?.(index); onOpen(note); }} />
        );
    }

    return (
        <>
            <BookArt />
            <div style={{ "--book-meta": `${META_HEIGHT}px` } as CSSProperties} onContextMenu={handleCardContextMenu}>
                {notes.length > 60 ? (
                    <VirtualNoteGrid notes={notes} renderBook={renderBook} selectedIndex={selectedIndex} />
                ) : (
                    <div className="grid" style={gridStyle}>
                        {notes.map((note, index) => renderBook(note, index, shelfSlot))}
                    </div>
                )}
            </div>
            {editingCover && <CoverPicker note={editingCover} edition={defaults.get(editingCover.id)} storageKey={coverKey(owner, editingCover.id)}
                close={() => setEditingCover(null)} changed={key => setRevisions(prev => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }))} />}
        </>
    );
}

export const NoteFileList = memo(NoteFileListComponent);
