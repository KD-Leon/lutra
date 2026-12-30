import assert from 'node:assert/strict';
import test from 'node:test';
import { markdownToNoteContent } from '../src/lib/markdown-note.ts';
import { countWords, PUBLIC_PAGE_SIZE, renderPublicPage, renderUnavailablePage } from '../src/server/public-page.ts';

test('the author page shows cards, writing activity and pages', () => {
    assert.equal(countWords('你好 world, again'), 4);
    const now = new Date(2026, 11, 28, 12);
    const content = markdownToNoteContent('x', '开头\n\n' + '很长的正文。'.repeat(200) + '结尾标记');
    const notes = Array.from({ length: PUBLIC_PAGE_SIZE + 2 }, (_, i) => ({ id: `n${i}`, title: `<b>${i}</b>`, content, published_at: now.getTime() / 1000 - i * 86400 }));
    const first = renderPublicPage({}, notes, 'https://e.com/u/me', 'zh', '', 1, now);
    assert.equal(first.match(/<article class="card">/g).length, PUBLIC_PAGE_SIZE);
    assert.ok(!first.includes('结尾标记'));
    assert.ok(first.includes('&lt;b&gt;0&lt;/b&gt;'));
    assert.ok(first.includes('写作记录'));
    assert.ok(first.includes('?page=2'));
    const last = renderPublicPage({}, notes, 'https://e.com/u/me', 'zh', '', 99, now);
    assert.equal(last.match(/<article class="card">/g).length, 2);
    assert.ok(!renderPublicPage({}, [], 'https://e.com/u/me').includes('class="activity"'));
    assert.ok(renderUnavailablePage('zh').includes('链接已失效'));
});
