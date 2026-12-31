import type { EditorFont } from "@/lib/editor-style";
import { LoadingSkeleton } from "./loading-skeleton";
import { isDefaultNoteTitle, normalizeNoteTitle } from "@/lib/note-preview";

export function NoteLoading({ title, font, label }: { title?: string; font: EditorFont; label: string }) {
    return (
        <div className="note-canvas mx-auto w-full" data-font={font} aria-busy="true">
            <div className="kern-bn-page">
                <div className="kern-note-title-row">
                    <div className="kern-note-title-input break-words">
                        {isDefaultNoteTitle(title)
                            ? <span aria-hidden="true" className="block h-[1lh] w-2/5 rounded-lg bg-current opacity-10" />
                            : normalizeNoteTitle(title)}
                    </div>
                </div>
                <LoadingSkeleton variant="body" title={false} label={label} />
            </div>
        </div>
    );
}
