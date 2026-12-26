import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Folder, FolderMinus, Star, Trash2 } from "lucide-react";
import type { Note } from "@/lib/adapter";
import { FolderIcon } from "./folder-icon";
import { useT } from "@/i18n";
import { isDefaultNoteTitle } from "@/lib/note-preview";
import { useContextMenu, type ContextMenuItem } from "./context-menu";
import { useFolders } from "@/context/folders-context";
import { useNotes } from "@/context/notes-context";

// Warm the lazy editor chunk (≈250KB gzip) on hover/focus so opening a note
// doesn't wait on a cold download. Deduped — the browser caches the module.
let editorPrefetched = false;
function prefetchEditor() {
    if (editorPrefetched) return;
    editorPrefetched = true;
    import("@/components/editor").catch(() => { editorPrefetched = false; });
}

const CARD_WIDTH = 192;
const CARD_HEIGHT = 256;
const GRID_GAP = 24;
const OVERSCAN_ROWS = 3;
const ROW_HEIGHT = CARD_HEIGHT + GRID_GAP;

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
    let node = el?.parentElement ?? null;
    while (node) {
        const overflowY = getComputedStyle(node).overflowY;
        if (overflowY === "auto" || overflowY === "scroll") return node;
        node = node.parentElement;
    }
    return null;
}

function NoteCardContent({ note, folder }: { note: Note; folder?: { icon?: string; color: string } }) {
    const t = useT();
    const preview = (note.preview || "").trim();
    const lines = preview ? preview.split(/\n+/).map((line) => line.trim()).filter(Boolean).slice(0, 14) : [];

    return (
        <>
            {folder && (
                <span className="absolute right-4 top-4 flex h-[22px] w-[22px] items-center justify-center rounded-full text-white shadow-sm" style={{ backgroundColor: folder.color }}>
                    <FolderIcon name={folder.icon} size={12} />
                </span>
            )}
            <span className="flex items-start gap-1.5 shrink-0 pr-7">
                {(note as any).favorite ? (
                    <Star size={12} fill="currentColor" className="mt-[3px] shrink-0 text-amber-500" aria-label={t("sidebar.favorite")} />
                ) : null}
                <span className="text-[15px] font-bold leading-[1.4] tracking-[-0.01em] text-[var(--color-ink)] line-clamp-2">
                    {isDefaultNoteTitle(note.title) ? t("common.untitled") : note.title!.trim()}
                </span>
            </span>
            {preview ? (
                <span className="mt-3 flex-1 min-h-0 overflow-hidden space-y-1.5 text-[11.5px] leading-[1.6]">
                    {lines.map((line, index) => {
                        const headingLike = line.length <= 14 && !/[，。！？,;:.、：]$/.test(line);
                        const tone = headingLike ? "font-semibold text-[var(--color-ink)]/85" : index === 0 ? "text-[var(--color-ink)]/70" : "text-[var(--color-ink-muted)]";
                        return <span key={index} className={`block ${tone}`}>{line}</span>;
                    })}
                </span>
            ) : null}
            <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-14 rounded-b-[12px] bg-gradient-to-t from-[var(--color-card)] via-[var(--color-card)]/85 to-transparent" />
        </>
    );
}

function cardClassName(selected: boolean) {
    return `note-card group relative flex flex-col text-left rounded-[12px] p-4 border border-[var(--color-border-warm)] transition-[box-shadow,transform] duration-200 ${
        selected
            ? "bg-[var(--color-card)] shadow-[var(--shadow-raised)] ring-1 ring-[var(--color-ink)]/10"
            : "bg-[var(--color-card)] shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-raised)] hover:-translate-y-[2px]"
    }`;
}

/**
 * Windowed card grid. The page scrolls in <main>, so the window comes from the
 * scroll parent's position; only visible rows plus overscan are in the DOM.
 * Columns are derived from the measured width to keep the same fixed-width
 * column layout without rendering every card for large libraries.
 */
function VirtualNoteGrid({
    notes,
    onOpen,
    selectedIndex,
    onSelect,
}: {
    notes: Note[];
    onOpen: (note: Note) => void;
    selectedIndex: number;
    onSelect?: (index: number) => void;
}) {
    const containerRef = useRef<HTMLDivElement>(null);
    const { folders } = useFolders();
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

    const columns = Math.max(1, Math.floor((width + GRID_GAP) / (CARD_WIDTH + GRID_GAP)));
    const cardWidth = CARD_WIDTH;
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
            const start = Math.max(0, Math.floor(top / ROW_HEIGHT) - OVERSCAN_ROWS);
            const end = Math.min(
                rowCount,
                Math.ceil((top + height) / ROW_HEIGHT) + OVERSCAN_ROWS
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
    }, [scrollParent, rowCount, width, columns]);

    useEffect(() => {
        if (!scrollParent || !containerRef.current || selectedIndex < 0 || width === 0) return;
        const container = containerRef.current;
        const parentRect = scrollParent.getBoundingClientRect();
        const offsetInParent =
            container.getBoundingClientRect().top - parentRect.top + scrollParent.scrollTop;
        const rowTop = offsetInParent + Math.floor(selectedIndex / columns) * ROW_HEIGHT;
        const rowBottom = rowTop + CARD_HEIGHT;
        if (rowTop < scrollParent.scrollTop) {
            scrollParent.scrollTo({ top: rowTop - 16, behavior: "smooth" });
        } else if (rowBottom > scrollParent.scrollTop + scrollParent.clientHeight) {
            scrollParent.scrollTo({
                top: rowBottom - scrollParent.clientHeight + 16,
                behavior: "smooth",
            });
        }
    }, [scrollParent, selectedIndex, columns, width]);

    const cards = useMemo(() => {
        if (width === 0) return [];
        const out: Array<{ note: Note; index: number; top: number; left: number }> = [];
        const startRow = Math.floor(range.start / columns) * columns;
        const endRow = Math.min(notes.length, range.end * columns);
        for (let index = startRow; index < endRow; index++) {
            const note = notes[index];
            if (!note) continue;
            const row = Math.floor(index / columns);
            const col = index % columns;
            out.push({
                note,
                index,
                top: row * ROW_HEIGHT,
                left: col * (cardWidth + GRID_GAP),
            });
        }
        return out;
    }, [notes, range.start, range.end, columns, cardWidth, width]);

    return (
        <div
            ref={containerRef}
            className="relative"
            style={{ height: Math.max(0, rowCount * ROW_HEIGHT - GRID_GAP) }}
        >
            {cards.map(({ note, index, top, left }) => (
                <button
                    key={note.id}
                    data-note-index={index}
                    data-note-id={note.id}
                    onMouseEnter={prefetchEditor}
                    onFocus={prefetchEditor}
                    onClick={() => {
                        onSelect?.(index);
                        onOpen(note);
                    }}
                    style={{ top, left, width: cardWidth, height: CARD_HEIGHT }}
                    className={`absolute ${cardClassName(selectedIndex === index)}`}
                >
                    <NoteCardContent note={note} folder={note.folder_id ? folders.find((f) => f.id === note.folder_id) : undefined} />
                </button>
            ))}
        </div>
    );
}

function NoteFileListComponent({
    notes,
    onOpen,
    selectedIndex = -1,
    onSelect,
    compact = false,
}: {
    notes: Note[];
    onOpen: (note: Note) => void;
    selectedIndex?: number;
    onSelect?: (index: number) => void;
    compact?: boolean;
}) {
    const t = useT();
    const { openMenu } = useContextMenu();
    const { folders } = useFolders();
    const { moveNoteToFolder, deleteNote, setNoteFavorite } = useNotes();

    function handleCardContextMenu(e: React.MouseEvent) {
        const card = (e.target as HTMLElement).closest("[data-note-id]") as HTMLElement | null;
        const note = card ? notes.find((n) => n.id === card.dataset.noteId) : undefined;
        if (!note) return;
        e.preventDefault();
        e.stopPropagation();

        const moveTargets: ContextMenuItem[] = [
            ...(note.folder_id ? [{
                type: "action" as const,
                label: t("sidebar.moveOutOfFolder"),
                icon: <FolderMinus size={14} />,
                onSelect: () => moveNoteToFolder(note.id, null),
            }] : []),
            ...folders.filter((f) => f.id !== note.folder_id).map((f) => ({
                type: "action" as const,
                label: f.name,
                icon: <Folder size={14} />,
                onSelect: () => moveNoteToFolder(note.id, f.id),
            })),
        ];
        const items: ContextMenuItem[] = [];
        const isFavorite = !!(note as any).favorite;
        items.push({
            type: "action",
            label: isFavorite ? t("sidebar.unfavorite") : t("sidebar.favorite"),
            icon: <Star size={14} fill={isFavorite ? "currentColor" : "none"} />,
            onSelect: () => setNoteFavorite(note.id, !isFavorite),
        });
        if (moveTargets.length > 0) items.push({ type: "submenu", label: t("sidebar.moveTo"), icon: <Folder size={14} />, items: moveTargets });
        items.push({ type: "action", label: t("common.delete"), icon: <Trash2 size={14} />, danger: true, onSelect: () => { void deleteNote(note.id); } });
        openMenu({ x: e.clientX, y: e.clientY, id: note.id, items });
    }

    if (notes.length === 0) return null;

    if (compact) {
        return (
            <div className="space-y-px" onContextMenu={handleCardContextMenu}>
                {notes.map((note, i) => (
                    <button
                        key={note.id}
                        data-note-id={note.id}
                        onClick={() => {
                            onSelect?.(i);
                            onOpen(note);
                        }}
                        className={`w-full flex items-center gap-2 px-3 py-[6px] rounded-lg text-left text-[13px] transition-colors ${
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

    if (notes.length > 60) {
        return (
            <div onContextMenu={handleCardContextMenu}>
                <VirtualNoteGrid
                    notes={notes}
                    onOpen={onOpen}
                    selectedIndex={selectedIndex}
                    onSelect={onSelect}
                />
            </div>
        );
    }

    return (
        <div className="grid gap-6 [grid-template-columns:repeat(auto-fill,192px)]" onContextMenu={handleCardContextMenu}>
            {notes.map((note, i) => (
                <button
                    key={note.id}
                    data-note-index={i}
                    data-note-id={note.id}
                    onMouseEnter={prefetchEditor}
                    onFocus={prefetchEditor}
                    onClick={() => {
                        onSelect?.(i);
                        onOpen(note);
                    }}
                    style={{ height: CARD_HEIGHT }}
                    className={cardClassName(selectedIndex === i)}
                >
                    <NoteCardContent note={note} folder={note.folder_id ? folders.find((f) => f.id === note.folder_id) : undefined} />
                </button>
            ))}
        </div>
    );
}

export const NoteFileList = memo(NoteFileListComponent);
