import test from 'node:test';
import assert from 'node:assert/strict';
import { Schema } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import { findText, replaceText } from '../src/lib/editor-search.ts';

const schema = new Schema({
    nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'inline*' }, text: { group: 'inline' }, image: { group: 'inline', inline: true } },
    marks: { strong: {} },
});
test('dense matches in one text node require only one replacement step', () => {
    const doc = schema.node('doc', null, [para(text('中国'.repeat(1000)))]);
    const tr = replaceText(EditorState.create({ doc }), findText(doc, '中'), '我');
    assert.equal(tr.doc.textContent, '我国'.repeat(1000));
    assert.equal(tr.steps.length, 1);
});

const para = (...items) => schema.node('paragraph', null, items);
const text = (s, bold = false) => schema.text(s, bold ? [schema.mark('strong')] : []);

test('literal search crosses styles but never crosses images or paragraphs', () => {
    const doc = schema.node('doc', null, [para(text('中文', true), text('输入中文'), schema.node('image'), text('输入中文')), para(text('输入'))]);
    assert.deepEqual(findText(doc, '中文输入'), [{ from: 1, to: 5 }]);
    assert.equal(findText(doc, '中文', { from: 3, to: 8 }).length, 1);
    assert.deepEqual(findText(doc, ''), []);
});

test('replace all in a single transaction preserves marks, case options and unicode offsets', () => {
    const doc = schema.node('doc', null, [para(text('🦦A.b', true), text(' a.b axb'))]);
    const state = EditorState.create({ doc });
    assert.equal(findText(doc, 'a.b', { matchCase: true }).length, 1);
    const tr = replaceText(state, findText(doc, 'a.b'), '笔记');
    assert.equal(tr.doc.textContent, '🦦笔记 笔记 axb');
    assert.equal(tr.doc.firstChild.firstChild.text, '🦦笔记');
    assert.equal(replaceText(state, findText(doc, 'a.b'), '').doc.textContent, '🦦  axb');
});
