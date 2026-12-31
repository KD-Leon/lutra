import type { EditorFont } from "@/lib/editor-style";
import { LoadingSkeleton } from "./loading-skeleton";
import { isDefaultNoteTitle, normalizeNoteTitle } from "@/lib/note-preview";

export function NoteLoading({ title, font, label }: { title?: string; font: EditorFont; label: string }) {
    return (
        <div className="note-canvas mx-auto w-full" data-font={font} aria-busy="true">
            <div className="kern-bn-page">
                {!isDefaultNoteTitle(title) && (
                    <div className="kern-note-title-row">
                        <div className="kern-note-title-input break-words">{normalizeNoteTitle(title)}</div>
                    </div>
                )}
                <LoadingSkeleton variant="body" title={isDefaultNoteTitle(title)} label={label} />
            </div>
        </div>
    );
}
