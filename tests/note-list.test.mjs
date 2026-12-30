import assert from 'node:assert/strict';
import test from 'node:test';
import { BlockNoteEditor } from '@blocknote/core';
import { Selection, TextSelection } from 'prosemirror-state';
import { ListSelection, listSelectionPlugin, slashFormats } from '../src/components/list-selection.ts';

for (const type of ['bulletListItem', 'numberedListItem', 'checkListItem']) {
    test(type + ' converts selected paragraphs and explicit lines without touching adjacent blocks', () => {
        const editor = BlockNoteEditor.create({
            initialContent: ['before', 'one', 'two\nthree', 'after'].map(content => ({ type: 'paragraph', content })),
        });
        const positions = [];
        editor.prosemirrorState.doc.descendants((node, pos) => { if (node.isText) positions.push(pos); });
        editor.transact(tr => tr.setSelection(TextSelection.create(tr.doc, positions[3] + 4, positions[1])));
        const state = editor.prosemirrorState.reconfigure({ plugins: [listSelectionPlugin] });
        const result = state.apply(state.tr.setNodeMarkup(positions[1] - 1, state.schema.nodes[type]));
        const blocks = result.doc.firstChild.content.content;
        assert.deepEqual(blocks.map(b => b.firstChild.type.name), ['paragraph', type, type, type, 'paragraph']);
        assert.deepEqual(blocks.map(b => b.textContent), ['before', 'one', 'two', 'three', 'after']);
        assert.equal(new Set(blocks.map(b => b.attrs.id)).size, 5);
    });
}

test('a deliberate line break inside an existing list item survives a change of list style', () => {
    const editor = BlockNoteEditor.create({ initialContent: [{ type: 'bulletListItem', content: 'one\ntwo' }] });
    const state = editor.prosemirrorState.reconfigure({ plugins: [listSelectionPlugin] });
    const selected = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 3, 10)));
    const result = selected.apply(selected.tr.setNodeMarkup(2, state.schema.nodes.numberedListItem));
    assert.equal(result.doc.firstChild.childCount, 1);
    assert.equal(result.doc.firstChild.firstChild.firstChild.child(1).type.name, 'hardBreak');
});

test('whole-document selection splits explicit lines into separate list items', () => {
    const editor = BlockNoteEditor.create({ initialContent: ['one', 'two\nthree'].map(content => ({ type: 'paragraph', content })) });
    const state = editor.prosemirrorState.reconfigure({ plugins: [listSelectionPlugin] });
    const selected = state.apply(state.tr.setSelection(Selection.fromJSON(state.doc, { type: 'multiple-node', anchor: 1, head: state.doc.content.size - 1 })));
    const tr = selected.tr;
    selected.doc.firstChild.forEach((block, offset) => tr.setNodeMarkup(offset + 2, state.schema.nodes.bulletListItem));
    assert.deepEqual(selected.apply(tr).doc.firstChild.content.content.map(block => block.textContent), ['one', 'two', 'three']);
});

test('format shortcuts convert the entire selected range even when its first block already matches', () => {
    const editor = BlockNoteEditor.create({ initialContent: ['before', 'one', 'two', 'after'].map(content => ({ type: 'paragraph', content })) });
    const shortcuts = ListSelection()({ editor }).keyboardShortcuts;
    const [, one, two] = editor.document;
    editor.updateBlock(one, { type: 'heading', props: { level: 2 } });
    for (const [key, type] of [['Mod-Alt-2', 'heading'], ['Mod-Alt-q', 'quote'], ['Mod-Alt-0', 'paragraph'], ['Mod-Shift-8', 'bulletListItem'], ['Mod-Shift-6', 'toggleListItem'], ['Mod-Alt-c', 'codeBlock']]) {
        editor.setSelection(one.id, two.id);
        shortcuts[key]({ editor });
        assert.deepEqual(editor.document.map(block => block.type), ['paragraph', type, type, 'paragraph']);
        if (type === 'heading') assert.equal(editor.document[2].props.level, 2);
    }
});

test('code shortcut keeps explicit breaks and link labels', () => {
    const editor = BlockNoteEditor.create({ initialContent: [{ type: 'paragraph', content: [
        { type: 'text', text: 'one\n', styles: { bold: true } }, { type: 'link', href: 'https://example.org', content: 'two' },
    ] }] });
    ListSelection()({ editor }).keyboardShortcuts['Mod-Alt-c']({ editor });
    assert.equal(editor.document[0].content[0].text, 'one\ntwo');
});

test('slash formats reuse the current paragraph and leave insertion commands to BlockNote', () => {
    const editor = BlockNoteEditor.create({ initialContent: ['before', '正文', 'after'].map(content => ({ type: 'paragraph', content })) });
    const format = slashFormats(editor);
    const ids = editor.document.map(block => block.id);
    for (const [key, type] of [['bullet_list', 'bulletListItem'], ['toggle_heading_2', 'heading'], ['quote', 'quote'], ['code_block', 'codeBlock']]) {
        editor.setTextCursorPosition(ids[1], 'end');
        assert.equal(format(key), true);
        assert.deepEqual(editor.document.map(block => block.id), ids);
        assert.deepEqual(editor.document.map(block => block.type), ['paragraph', type, 'paragraph']);
        assert.equal(editor.document[1].content[0].text, '正文');
    }
    for (const key of ['image', 'table', 'emoji', 'divider']) assert.equal(format(key), false);
});
