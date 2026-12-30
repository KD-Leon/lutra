import type { DragEvent } from "react";

export const NOTE_DRAG_TYPE = "application/x-lutra-note";

let dragged: string | null = null;

export function draggedNoteId() {
    return dragged;
}

/** The dragged element may unmount on drop, which skips its dragend. */
export function endNoteDrag() {
    dragged = null;
}

export function noteDragProps(id: string) {
    return {
        draggable: typeof window === "undefined" || !window.matchMedia?.("(pointer: coarse)").matches,
        onDragStart: (e: DragEvent<HTMLElement>) => {
            dragged = id;
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData(NOTE_DRAG_TYPE, id);
            e.currentTarget.dataset.dragging = "";
        },
        onDragEnd: (e: DragEvent<HTMLElement>) => {
            dragged = null;
            delete e.currentTarget.dataset.dragging;
        },
    };
}
