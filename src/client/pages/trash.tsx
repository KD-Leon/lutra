import { useEffect, useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { LibraryList, LibraryRow, ListAction, RowActions, useLibraryLocation } from "@/components/library-list";
import { useNotes } from "@/context/notes-context";
import { useLanguage, useT } from "@/i18n";
import { formatShortDate } from "@/lib/date-utils";
import { isDefaultNoteTitle } from "@/lib/note-preview";
import { TRASH_RETENTION_DAYS } from "@/lib/trash-retention";

export function TrashPage() {
    const t = useT();
    const language = useLanguage();
    const { trash, trashStatus, restoreNote, permanentlyDeleteNote, emptyTrash, loadTrash } = useNotes();
    const [busy, setBusy] = useState(false);
    const location = useLibraryLocation();
    const [selected, setSelected] = useState(new Set<string>());
    const ids = trash.filter(note => selected.has(note.id)).map(note => note.id);
    const now = Date.now() / 1000;
    useEffect(() => {
        setSelected(previous => {
            if (!previous.size) return previous;
            const remaining = trash.filter(note => previous.has(note.id));
            return remaining.length === previous.size ? previous : new Set(remaining.map(note => note.id));
        });
    }, [trash]);
    useEffect(() => {
        loadTrash();
        window.addEventListener("focus", loadTrash);
        return () => window.removeEventListener("focus", loadTrash);
    }, [loadTrash]);

    const run = async (operation: () => Promise<void>) => {
        setBusy(true);
        try { await operation(); } finally { setBusy(false); }
    };

    return (
        <LibraryList emptyHint={t("trash.deletedNotesHere")} title={t("trash.title")} description={t("trash.retention", { days: TRASH_RETENTION_DAYS })} icon={Trash2} count={trash.length} status={trashStatus}
            empty={t("trash.emptyTitle")} retry={loadTrash}
            action={trash.length > 0 && (ids.length > 0
                ? <ListAction variant="soft" leading={<RotateCcw size={14} />} label={t("trash.restoreSelected", { count: ids.length })} disabled={busy} onClick={() => run(() => restoreNote(ids))} />
                : <ListAction variant="quiet" leading={<Trash2 size={14} aria-hidden />} label={t("trash.emptyTrash")} danger disabled={busy} confirm={t("trash.confirmEmpty")} onClick={() => run(emptyTrash)} />)}>
            <li className="library-selection">
                <label><input type="checkbox" disabled={busy} checked={ids.length === trash.length}
                    ref={node => { if (node) node.indeterminate = ids.length > 0 && ids.length < trash.length; }}
                    onChange={event => setSelected(new Set(event.target.checked ? trash.map(note => note.id) : []))} />{t("trash.selectAll")}</label>
            </li>
            {trash.map(note => {
                const title = isDefaultNoteTitle(note.title) ? t("common.untitled") : note.title.trim();
                const days = note.purge_at ? Math.ceil((note.purge_at - now) / 86400) : undefined;
                const date = days !== undefined ? (days <= 1 ? t("trash.soon") : t("trash.daysLeft", { days }))
                    : note.deleted_at ? t("trash.deletedAt", { date: formatShortDate(note.deleted_at, language, true) }) : undefined;
                return (
                    <LibraryRow key={note.id} title={title} detail={location(note.folder_id)} date={date} selected={selected.has(note.id)} urgent={days !== undefined && days <= 3}
                        icon={<input type="checkbox" checked={selected.has(note.id)} aria-label={t("trash.select", { title })} disabled={busy}
                            onChange={() => setSelected(prev => {
                                const next = new Set(prev);
                                if (next.has(note.id)) next.delete(note.id); else next.add(note.id);
                                return next;
                            })} />}>
                        <RowActions title={title}>
                            <ListAction icon={<RotateCcw size={15} aria-hidden />} label={t("trash.restore")} disabled={busy} onClick={() => run(() => restoreNote(note.id))} />
                            <ListAction label={t("trash.deleteForever")} icon={<Trash2 size={15} aria-hidden />} danger disabled={busy} confirm={t("trash.confirmDelete", { title })}
                                onClick={() => run(() => permanentlyDeleteNote(note.id))} />
                        </RowActions>
                    </LibraryRow>
                );
            })}
        </LibraryList>
    );
}
