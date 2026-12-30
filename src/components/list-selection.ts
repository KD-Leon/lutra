import { createExtension, getDefaultBlockTypeItems, type BlockNoteEditor, type PartialBlock } from "@blocknote/core";
import { Plugin, TextSelection } from "prosemirror-state";
import { ySyncPluginKey, yUndoPluginKey } from "y-prosemirror";

const lists = new Set(["bulletListItem", "numberedListItem", "checkListItem", "toggleListItem"]);
const convertible = new Set(["paragraph", "heading", "quote", ...lists]);

export const listSelectionPlugin = new Plugin({
    appendTransaction(transactions, before, after) {
        const { selection } = before;
        if (selection.empty || before.doc.content.size !== after.doc.content.size
            || !transactions.some(tr => tr.docChanged) || transactions.some(tr => tr.getMeta(ySyncPluginKey))) return;
        if (!(selection instanceof TextSelection) && selection.toJSON().type !== "multiple-node") return;
        const positions: number[] = [];
        let target: string | undefined;
        before.doc.nodesBetween(selection.from, selection.to, (node, pos, parent) => {
            if (parent?.type.name !== "blockContainer" || !convertible.has(node.type.name)) return;
            const updated = after.doc.nodeAt(pos);
            if (!updated || !node.content.eq(updated.content)) return false;
            if (node.type !== updated.type && lists.has(updated.type.name)) target = updated.type.name;
            positions.push(pos);
            return false;
        });
        if (!target) return;
        yUndoPluginKey.getState(before)?.undoManager?.stopCapturing();
        const tr = after.tr;
        for (const pos of positions.reverse()) {
            const node = tr.doc.nodeAt(pos)!;
            if (node.type.name !== target) tr.setNodeMarkup(pos, after.schema.nodes[target], node.attrs);
            if (lists.has(before.doc.nodeAt(pos)!.type.name)) continue;
            const breaks: number[] = [];
            node.forEach((child, offset) => {
                if (child.type.name === "hardBreak") breaks.push(pos + 1 + offset);
            });
            for (const at of breaks.reverse()) {
                tr.delete(at, at + 1);
                tr.split(at, 2, [{ type: after.schema.nodes.blockContainer, attrs: { id: crypto.randomUUID() } }, null]);
            }
        }
        return tr.docChanged ? tr : null;
    },
});

function applyFormat(editor: BlockNoteEditor, blocks: BlockNoteEditor["document"], format: PartialBlock) {
    const undo = yUndoPluginKey.getState(editor.prosemirrorState)?.undoManager;
    undo?.stopCapturing();
    editor.transact(() => {
        for (const block of blocks) {
            if (!convertible.has(block.type)) continue;
            if (format.type === "codeBlock" && Array.isArray(block.content)) {
                const content = block.content.map(part => part.type === "link"
                    ? part.content.map(text => text.text).join("") : part.text).join("");
                editor.updateBlock(block, { type: "codeBlock", content });
            } else {
                editor.updateBlock(block, format);
            }
        }
    });
    undo?.stopCapturing();
}

export function slashFormats(editor: BlockNoteEditor) {
    const formats = new Map<string, PartialBlock>([["code_block", { type: "codeBlock" }]]);
    for (const { key, type, props } of getDefaultBlockTypeItems(editor)) {
        if (convertible.has(type)) formats.set(key, { type, props } as PartialBlock);
    }
    return (key: string) => {
        const format = formats.get(key);
        if (!format || !editor.isEditable) return false;
        const { block } = editor.getTextCursorPosition();
        if (!convertible.has(block.type)) return false;
        applyFormat(editor, [block], format);
        editor.focus();
        return true;
    };
}

function formatSelection(format: PartialBlock) {
    return ({ editor }: { editor: BlockNoteEditor }) => {
        const blocks = editor.getSelection()?.blocks ?? [editor.getTextCursorPosition().block];
        if (!blocks.some(block => convertible.has(block.type))) return false;
        if (!editor.isEditable) return true;
        applyFormat(editor, blocks, format);
        return true;
    };
}

export const ListSelection = createExtension(() => ({
    key: "listSelection",
    runsBefore: ["heading-shortcuts", "paragraph-shortcuts", "quote-block-shortcuts",
        "bullet-list-item-shortcuts", "check-list-item-shortcuts", "numbered-list-item-shortcuts",
        "toggle-list-item-shortcuts", "code-block-keyboard-shortcuts"],
    keyboardShortcuts: {
        ...Object.fromEntries(([1, 2, 3, 4, 5, 6] as const).map(level => ["Mod-Alt-" + level, formatSelection({ type: "heading", props: { level, isToggleable: false } })])),
        "Mod-Alt-0": formatSelection({ type: "paragraph" }),
        "Mod-Alt-q": formatSelection({ type: "quote" }),
        "Mod-Alt-c": formatSelection({ type: "codeBlock" }),
        "Mod-Shift-6": formatSelection({ type: "toggleListItem" }),
        "Mod-Shift-7": formatSelection({ type: "numberedListItem" }),
        "Mod-Shift-8": formatSelection({ type: "bulletListItem" }),
        "Mod-Shift-9": formatSelection({ type: "checkListItem" }),
        "Mod-a": ({ editor }) => {
            const { doc, selection } = editor.prosemirrorState;
            if (!convertible.has(selection.$from.parent.type.name)) return false;
            const range = TextSelection.between(doc.resolve(0), doc.resolve(doc.content.size));
            if (!(range instanceof TextSelection) || range.$from.depth !== 3 || range.$to.depth !== 3 || range.$from.index(1) !== 0 || range.$to.indexAfter(1) !== doc.firstChild?.childCount) return false;
            editor.transact(tr => tr.setSelection(range));
            return true;
        },
    },
    prosemirrorPlugins: [listSelectionPlugin],
}));
