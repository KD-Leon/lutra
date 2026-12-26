import { createExtension, type BlockNoteEditor } from "@blocknote/core";
import { CommentsExtension } from "@blocknote/core/comments";
import { Plugin } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { getLanguage, translate } from "@/i18n";

type Positions = Map<string, { from: number; to: number }>;
type DocumentNode = BlockNoteEditor["prosemirrorState"]["doc"];

export function commentNumbers(doc: DocumentNode, positions: Positions) {
    const numbers = new Map<string, number>();
    // BlockNote collects the first mark of each thread in document order.
    for (const [id, { from }] of positions) {
        const mark = doc.nodeAt(from)?.marks.find(m => m.type.name === "comment" && m.attrs.threadId === id);
        if (mark && !mark.attrs.orphan) numbers.set(id, numbers.size + 1);
    }
    return numbers;
}

export function badgeClass(number: number) {
    return `kern-comment-badge kern-comment-tone-${(number - 1) % 5}`;
}

export const CommentMarkers = createExtension(({ editor }: { editor: BlockNoteEditor }) => {
    let previous: Positions | undefined;
    let markers = DecorationSet.empty;
    return {
        key: "commentMarkers",
        prosemirrorPlugins: [new Plugin({
            props: {
                decorations({ doc }) {
                    const comments = editor.getExtension(CommentsExtension);
                    if (!comments) return DecorationSet.empty;
                    const positions = comments.store.state.threadPositions;
                    if (positions === previous) return markers;
                    previous = positions;
                    const widgets = Array.from(commentNumbers(doc, positions), ([id, number]) =>
                        Decoration.widget(positions.get(id)!.to, () => {
                            const badge = document.createElement("button");
                            badge.type = "button";
                            badge.className = badgeClass(number);
                            badge.dataset.commentNumber = String(number);
                            badge.textContent = String(number);
                            badge.setAttribute("aria-label", translate(getLanguage(), "editor.comments.open", { number }));
                            badge.onmousedown = event => event.preventDefault();
                            badge.onclick = () => comments.selectThread(id, false);
                            return badge;
                        }, { key: JSON.stringify([id, number]), side: -1, marks: [], stopEvent: () => true })
                    );
                    markers = DecorationSet.create(doc, widgets);
                    return markers;
                },
            },
        })],
    };
});
