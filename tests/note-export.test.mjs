import assert from 'node:assert/strict';
import test from 'node:test';
import { markdownToBlocks } from '../src/lib/markdown-note.ts';
import { renderContentHtml } from '../src/lib/content-html.ts';
import { buildMarkdownArchive, noteContentToMarkdown, noteContentToPlainText } from '../src/lib/note-export.ts';
import { unzipSync } from 'fflate';

const block = (type, text, children = [], attrs = {}) => ({
    type: 'blockContainer',
    content: [
        { type, attrs, content: [{ type: 'text', text }] },
        ...(children.length ? [{ type: 'blockGroup', content: children }] : []),
    ],
});
const doc = (...blocks) => JSON.stringify({ type: 'doc', content: [{ type: 'blockGroup', content: blocks }] });

test('a portable archive requires all uploaded images and keeps duplicate titles', async () => {
    const content = doc({ type: 'blockContainer', content: [{ type: 'image', attrs: { url: '/api/media/photo/file' } }] });
    const note = { title: 'Travel', folder: 'Life', content };
    await assert.rejects(buildMarkdownArchive([note], new Map()), { code: 'MISSING_EXPORT_MEDIA' });
    const images = new Map([['photo', { id: 'photo', blob: new Blob(['sample']), ext: 'png' }]]);
    const zip = await buildMarkdownArchive([note, note], images);
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    assert.equal(new TextDecoder().decode(files['assets/photo.png']), 'sample');
    for (const file of ['Life/Travel.md', 'Life/Travel (2).md']) {
        assert.ok(new TextDecoder().decode(files[file]).includes('../assets/photo.png'));
    }
});

test('toggle lists keep their text in exports', () => {
    const content = doc(block('toggleListItem', 'Parent', [block('paragraph', 'Child')]));
    assert.match(noteContentToMarkdown(content), /^- Parent\n\s+Child$/);
    assert.equal(renderContentHtml(content), '<ul><li>Parent<p>Child</p></li></ul>');
});

test('plain text keeps blocks on separate lines', () => {
    const content = doc(block('heading', 'Title', [], { level: 1 }), block('paragraph', 'One'), block('numberedListItem', 'A'), block('numberedListItem', 'B'));
    assert.equal(noteContentToPlainText(content), 'Title\nOne\n1. A\n2. B');
});

const rich = (...content) => doc({ type: 'blockContainer', content: [{ type: 'paragraph', content }] });
const run = (text, ...marks) => ({ type: 'text', text, marks: marks.map(type => ({ type })) });
const marksOf = (content) => markdownToBlocks(noteContentToMarkdown(content))[0].content[0].content
    .map(node => [node.text, (node.marks || []).map(mark => mark.type).sort().join(',')]);

test('inline formatting survives a Markdown round trip', () => {
    assert.deepEqual(marksOf(rich(run('under', 'underline'))), [['under', 'underline']]);
    assert.deepEqual(marksOf(rich(run('bold ', 'bold'), run('next'))), [['bold', 'bold'], [' next', '']]);
    assert.deepEqual(marksOf(rich(run('a`b', 'code'))), [['a`b', 'code']]);
    assert.deepEqual(marksOf(rich(run('前'), run('「引」', 'bold'), run('后'))), [['前', ''], ['「引」', 'bold'], ['后', '']]);
    const code = doc(block('codeBlock', '```js\nx\n```'));
    assert.equal(markdownToBlocks(noteContentToMarkdown(code))[0].content[0].content[0].text, '```js\nx\n```');
});

test('rendered notes keep colors and image sizes and skip empty images', () => {
    const html = renderContentHtml(rich({ type: 'text', text: 'hi', marks: [
        { type: 'textColor', attrs: { stringValue: 'red' } },
        { type: 'backgroundColor', attrs: { stringValue: 'yellow' } },
    ] }));
    assert.match(html, /color:var\(--note-red, #994a37\)/);
    assert.match(html, /background-color:var\(--note-yellow-bg, #f0e8cb\)/);
    const image = (attrs) => renderContentHtml(doc({ type: 'blockContainer', content: [{ type: 'image', attrs }] }));
    assert.equal(image({ url: '' }), '');
    assert.match(image({ url: '/api/media/x/file', previewWidth: 320 }), /width="320"/);
    assert.equal(renderContentHtml(rich({ type: 'text', text: 'x', marks: [{ type: 'textColor', attrs: { stringValue: 'red;position:fixed' } }] })), '<p>x</p>');
});
