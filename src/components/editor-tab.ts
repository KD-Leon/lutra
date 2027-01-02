import type { BlockNoteEditor } from "@blocknote/core";
import { TableBehaviorExtension } from "@blocknote/core/extensions";
import { TextSelection } from "prosemirror-state";

export function handleBlockTab(editor: BlockNoteEditor, backwards: boolean) {
    const view = editor.prosemirrorView;
    if (!editor.isEditable || !view.hasFocus()) return false;
    const { tr } = view.state;
    let selection = view.state.selection;
    // Native keyboard selection can precede ProseMirror's selectionchange handler.
    const native = view.dom.ownerDocument.getSelection();
    const anchor = native?.anchorNode;
    const head = native?.focusNode;
    const code = (anchor instanceof Element ? anchor : anchor?.parentElement)?.closest("pre code");
    if (native && anchor && head && code && view.dom.contains(code) && code.contains(head)) {
        const start = view.posAtDOM(anchor, native.anchorOffset);
        const end = view.posAtDOM(head, native.focusOffset);
        selection = TextSelection.create(tr.doc, start, end);
    }
    const { $from, $to } = selection;
    if (!(selection instanceof TextSelection) || !$from.sameParent($to)) return false;
    if ($from.parent.type.name === "codeBlock") {
        if (selection.empty && !backwards) return false;
        const source = $from.parent.textContent;
        const start = source.slice(0, $from.parentOffset).lastIndexOf("\n") + 1;
        const end = Math.max(start, $to.parentOffset - 1);
        const newline = source.indexOf("\n", end);
        const until = newline < 0 ? source.length : newline;
        const lines = source.slice(start, until);
        const changed = backwards ? lines.replace(/^(?: {1,2}|\t)/gm, "") : lines.replace(/^/gm, "  ");
        if (changed === lines) return true;
        const pos = $from.start() + start;
        tr.insertText(changed, pos, $from.start() + until);
        const cursor = Math.max(pos, selection.from + changed.length - lines.length);
        const from = selection.empty ? cursor : pos;
        const to = selection.empty ? cursor : pos + changed.length;
        const reverse = selection.anchor > selection.head;
        tr.setSelection(TextSelection.create(tr.doc, reverse ? to : from, reverse ? from : to));
        view.dispatch(tr.scrollIntoView());
        return true;
    }
    if (backwards || !selection.empty) return false;
    const cell = view.domAtPos(selection.from).node.parentElement?.closest("td,th");
    const row = cell?.parentElement;
    if (!row || cell?.nextElementSibling || row.nextElementSibling) return false;
    const { block } = editor.getTextCursorPosition();
    if (block.type !== "table") return false;
    const rowIndex = block.content.rows.length - 1;
    if (!editor.getExtension(TableBehaviorExtension)?.insertRow({ id: block.id, rowIndex, side: "after" })) return false;
    const last = editor.domElement?.querySelector('[data-id="' + CSS.escape(block.id) + '"] tbody tr:last-child > :first-child');
    if (last) {
        const pos = view.posAtDOM(last, 0);
        view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))).scrollIntoView());
    }
    return true;
}
