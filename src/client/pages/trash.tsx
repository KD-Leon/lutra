import { useEffect, useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { LibraryList, LibraryRow, ListAction } from "@/components/library-list";
import { useNotes } from "@/context/notes-context";
import { extractPreview } from "@/lib/note-style";
import { useLanguage, useT } from "@/i18n";
import { formatShortDate } from "@/lib/date-utils";
import { isDefaultNoteTitle } from "@/lib/note-preview";
import { TRASH_RETENTION_DAYS } from "@/lib/trash-retention";

export function TrashPage() {
    const t = useT();
    const language = useLanguage();
    const { trash, trashStatus, restoreNote, permanentlyDeleteNote, emptyTrash, loadTrash } = useNotes();
    const [busy, setBusy] = useState(false);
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
            action={trash.length > 0 && <ListAction variant="quiet" leading={<Trash2 size={14} aria-hidden />} label={t("trash.emptyTrash")} danger disabled={busy} confirm={t("trash.confirmEmpty")} onClick={() => run(emptyTrash)} />}>
            {trash.map(note => {
                const title = isDefaultNoteTitle(note.title) ? t("common.untitled") : note.title.trim();
                return (
                    <LibraryRow key={note.id} title={title} detail={note.preview || extractPreview(note.content)}
                        date={note.deleted_at ? t("trash.deletedAt", { date: formatShortDate(note.deleted_at, language, true) }) : undefined}>
                        <ListAction variant="soft" leading={<RotateCcw size={14} aria-hidden />} label={t("trash.restore")} disabled={busy} onClick={() => run(() => restoreNote(note.id))} />
                        <ListAction label={t("trash.deleteForever")} icon={<Trash2 size={15} aria-hidden />} danger disabled={busy} confirm={t("trash.confirmDelete", { title })}
                            onClick={() => run(() => permanentlyDeleteNote(note.id))} />
                    </LibraryRow>
                );
            })}
        </LibraryList>
    );
}
