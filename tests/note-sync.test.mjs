import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { UserNotesService } from '../src/server/notes-service.ts';
import { SocketHub } from '../src/server/realtime.ts';
import { LocalDiskStorage } from '../src/server/storage.ts';
import { renderContentHtml } from '../src/lib/content-html.ts';
import { buildMarkdown, noteContentToMarkdown } from '../src/lib/note-export.ts';
import { renderPublicPage, renderPublicNote } from '../src/server/public-page.ts';
import { markdownToNoteContent } from '../src/lib/markdown-note.ts';
import { renderRSS } from '../src/server/rss.ts';

test('published artifacts render in a sandbox while ordinary HTML examples stay code', async t => {
    const { request } = fixture(t);
    const content = markdownToNoteContent('Gallery', '```html\n<h1>Spring</h1><script>document.title="Spring"</script><meta http-equiv="refresh" content="0"><a href="#work">link</a>\n```');
    await request('/notes', { id: 'n', title: 'Gallery', kind: 'artifact', content });
    await request('/notes/n/published', { published: true }, 'PATCH');
    const note = await request('/public-notes/n');
    const url = 'https://example.org/u/me';
    const page = renderPublicNote({}, note, url);
    assert.match(page, /sandbox="allow-scripts"/);
    assert.match(page, /&lt;script&gt;document.title=/);
    assert.match(page, /href=&quot;#work/);
    assert.doesNotMatch(page, /allow-same-origin|<pre>|<script>document.title/);
    assert.doesNotMatch(page.match(/srcdoc="([^"]*)"/)[1], /refresh/);
    const notes = await request('/public-notes');
    assert.doesNotMatch(renderPublicPage({}, notes, url), /allow-scripts|document.title=|&lt;script&gt;/);
    assert.doesNotMatch(renderRSS({}, notes, url), /Spring/);
    assert.match(renderPublicNote({}, { ...note, kind: 'note' }, url), /<pre><code>&lt;h1&gt;Spring/);
});

test('favoriting records the first star without changing the modification date', async t => {
    const { request } = fixture(t);
    const [note] = await request('/notes/initialize', { language: 'zh' });
    const toggle = favorite => request('/notes/' + note.id + '/favorite', { favorite }, 'PATCH');
    const read = async () => (await request('/notes/list')).find(row => row.id === note.id);
    await toggle(true);
    const starred = await read();
    assert.ok(starred.favorite_at > 0);
    assert.equal(starred.updated_at, note.updated_at);
    await toggle(true);
    assert.equal((await read()).favorite_at, starred.favorite_at);
    await toggle(false);
    assert.equal((await read()).favorite_at, null);
});

function fixture(t) {
    const dir = mkdtempSync(join(tmpdir(), 'lutra-'));
    const store = new UserNotesService(join(dir, 'notes.db'), 'owner', new LocalDiskStorage(dir), new SocketHub());
    t.after(() => {
        store.shutdown();
        rmSync(dir, { recursive: true, force: true });
    });
    const request = async (path, body, method = body ? 'POST' : 'GET') => {
        const result = await store.fetch(new Request(`https://local${path}`, { method, body: JSON.stringify(body) }));
        assert.equal(result.status, 200, `${method} ${path}`);
        return result.json();
    };
    function connect(permission = 'owner', noteId = 'n') {
        const doc = new Y.Doc();
        const socket = new EventEmitter();
        socket.close = () => socket.emit('close');
        socket.send = data => {
            const decoder = decoding.createDecoder(data);
            if (decoding.readVarUint(decoder) === 0) sync.readSyncMessage(decoder, encoding.createEncoder(), doc, socket);
        };
        store.attachWebSocket(socket, noteId, permission, permission);
        function send(write, payload) {
            const encoder = encoding.createEncoder();
            encoding.writeVarUint(encoder, 0);
            write(encoder, payload);
            socket.emit('message', encoding.toUint8Array(encoder), true);
        }
        send(sync.writeSyncStep1, doc);
        doc.on('update', (update, origin) => {
            if (origin !== socket) send(sync.writeUpdate, update);
        });
        return { doc, close: socket.close };
    }
    return { request, connect, store, path: join(dir, 'notes.db') };
}

function body(text, image) {
    const content = [{ type: 'paragraph', content: [{ type: 'text', text }] }];
    if (image) content.push({ type: 'image', attrs: { url: `/api/media/${image}/file` } });
    return JSON.stringify({ type: 'doc', content });
}

function guideImages(guide) {
    return JSON.parse(guide.content).content[0].content.flatMap(block => block.content)
        .filter(node => node.type === 'image').map(node => node.attrs.url);
}

test('signing in carries onboarding across once and preserves personalized guides', async t => {
    const account = fixture(t);
    const guest = fixture(t);
    await guest.request('/notes/initialize', { language: 'en' });
    account.store.mergeFrom(guest.path);
    const initialize = () => account.request('/notes/initialize', { language: 'zh' });
    assert.equal((await initialize()).length, 2);
    const next = fixture(t);
    const [favorite] = await next.request('/notes/initialize', { language: 'zh' });
    const db = new Database(next.path);
    db.prepare('UPDATE notes SET favorite=1 WHERE id=?').run(favorite.id);
    db.close();
    account.store.mergeFrom(next.path);
    const notes = await initialize();
    assert.equal(notes.length, 3);
    assert.ok(notes.some(note => note.id === favorite.id && note.favorite));
});

test('each shelf receives both guides once, even after permanent deletion', async t => {
    const { request, store } = fixture(t);
    const initialize = language => request('/notes/initialize', { language });
    const books = await initialize('zh');
    assert.equal(books.length, 2);
    assert.ok(books.some(book => book.title.includes('User Guide')));
    const guide = await request('/notes/' + books.find(book => book.title.includes('使用指南')).id);
    assert.deepEqual(guideImages(guide), ['/tutorial/lutra.png']);
    assert.match(guide.title, /使用指南/);
    assert.deepEqual(await initialize('en'), books);
    for (const book of books) {
        assert.ok(book.preview);
        assert.equal(book.published, 0);
        for (const suffix of ['', '/permanent']) {
            const result = await store.fetch(new Request(`https://local/notes/${book.id}${suffix}`, { method: 'DELETE' }));
            assert.equal(result.status, 200);
        }
    }
    assert.deepEqual(await initialize('zh'), []);
});

test('initializing a shelf leaves existing writing alone', async t => {
    const { request } = fixture(t);
    await request('/notes', { id: 'mine', title: 'My draft', content: body('First line') });
    const before = await request('/notes/list');
    const after = await request('/notes/initialize', { language: 'en' });
    assert.equal(after.length, 3);
    assert.deepEqual(after.filter(n => n.id === 'mine'), before);
    const guide = await request('/notes/' + after.find(n => n.title.includes('User Guide')).id);
    assert.deepEqual(guideImages(guide), ['/tutorial/lutra.png']);
    assert.match(guide.title, /User Guide/);
    assert.deepEqual(await request('/notes/initialize', { language: 'zh' }), after);
});

test('first sync before HTTP creation is readable by a new viewer', async t => {
    const { connect, request } = fixture(t);
    const owner = connect();
    const paragraph = new Y.XmlElement('paragraph');
    owner.doc.getXmlFragment('default').push([paragraph]);
    paragraph.push([new Y.XmlText('first')]);
    await request('/notes', { id: 'n', content: body('first') });
    owner.close();
    const viewer = connect('view');
    assert.match(viewer.doc.getXmlFragment('default').toString(), /first/);
    viewer.doc.getXmlFragment('default').delete(0, 1);
    viewer.close();
    assert.match(connect().doc.getXmlFragment('default').toString(), /first/);
});

test('an image without any text persists on first sync and can be published', async t => {
    const { request, connect } = fixture(t);
    const owner = connect();
    const image = new Y.XmlElement('image');
    image.setAttribute('url', '/api/media/aaa/file');
    owner.doc.getXmlFragment('default').push([image]);
    owner.close();
    await request('/notes/n/published', { published: true }, 'PATCH');
    const { content } = await request('/public-notes/n');
    assert.match(renderContentHtml(content), /<img src="\/api\/media\/aaa\/file"/);
});

test('a delayed editor autosave cannot overwrite the last WebSocket update after close', async t => {
    const { connect, request } = fixture(t);
    const owner = connect();
    const paragraph = new Y.XmlElement('paragraph');
    owner.doc.getXmlFragment('default').push([paragraph]);
    paragraph.push([new Y.XmlText('latest')]);
    owner.close();
    await request('/notes', { id: 'n', content: body('stale'), fromEditor: true });
    assert.match(connect('view').doc.getXmlFragment('default').toString(), /latest/);
});

test('a shared JSON-only snapshot seeds one persistent collaborative document', async t => {
    const { connect, request } = fixture(t);
    await request('/notes', { id: 'n', content: body('snapshot') });
    const first = connect('view');
    const vector = Y.encodeStateVector(first.doc);
    assert.match(first.doc.getXmlFragment('default').toString(), /snapshot/);
    first.close();
    assert.deepEqual(Y.encodeStateVector(connect('edit').doc), vector);
});

test('clearing a synced draft removes it from shared reads and search without changing its public copy', async t => {
    const { request, connect } = fixture(t);
    await request('/notes', { id: 'n', content: body('removeThisText') });
    await request('/notes/n/published', { published: true }, 'PATCH');
    const owner = connect();
    const root = owner.doc.getXmlFragment('default');
    const paragraph = root.get(0).get(0).get(0);
    paragraph.delete(0, paragraph.length);
    owner.close();
    assert.doesNotMatch((await request('/notes/n')).content, /removeThisText/);
    assert.deepEqual(await request('/notes/search?q=removeThisText'), []);
    assert.doesNotMatch(connect('view').doc.getXmlFragment('default').toString(), /removeThisText/);
    assert.match((await request('/public-notes/n')).content, /removeThisText/);
    assert.doesNotMatch((await request('/notes/n')).title, /removeThisText/);
});

test('restoring a version recovers its discussion and preserves the replaced draft', async t => {
    const { request, connect } = fixture(t);
    await request('/notes', { id: 'n', content: body('review') });
    const owner = connect();
    const { sessionId } = await request('/notes/n/sessions', {});
    owner.doc.getMap('threads').set('discussion', new Y.Map([['reply', 'original']]));
    const { versionId } = await request('/notes/n/sessions/' + sessionId + '/finalize', {});
    owner.doc.getMap('threads').get('discussion').set('reply', 'edited');
    const restore = version_id => request('/notes/n/history/restore', { version_id });
    await restore(versionId);
    assert.equal(connect().doc.getMap('threads').get('discussion').get('reply'), 'original');
    const history = await request('/notes/n/history');
    assert.deepEqual(history.map(v => v.kind), ['restore', 'backup', 'session']);
    assert.ok(history.every(v => !('branch_id' in v)));
    await restore(history[1].id);
    assert.equal(connect().doc.getMap('threads').get('discussion').get('reply'), 'edited');
});

test('old draft snapshots remain recoverable after editing the live note', async t => {
    const dir = mkdtempSync(join(tmpdir(), 'lutra-history-'));
    const path = join(dir, 'notes.db');
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const db = new Database(path);
    db.exec(`CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT, content TEXT, folder_id TEXT,
        published INTEGER, created_at INTEGER, updated_at INTEGER, current_branch_id TEXT);
        CREATE TABLE note_branches (id TEXT PRIMARY KEY, note_id TEXT, name TEXT, head_version_id TEXT, is_default INTEGER);
        INSERT INTO note_branches VALUES ('m','n','main',NULL,1),('b','n','draft','v',0);
        CREATE TABLE note_versions (id TEXT PRIMARY KEY, note_id TEXT, parent_id TEXT, title TEXT,
            is_checkpoint INTEGER, data TEXT, created_by TEXT, kind TEXT, storage TEXT, created_at INTEGER DEFAULT (unixepoch()));
        INSERT INTO note_versions VALUES ('v','n',NULL,'saved',1,'saved.json','session','session','r2',unixepoch())`);
    db.prepare("INSERT INTO notes VALUES ('n','live',?,NULL,0,1,1,'m')").run(body('live'));
    db.close();
    const storage = new LocalDiskStorage(dir);
    await storage.put('saved.json', body('saved'));
    const store = new UserNotesService(path, 'owner', storage, new SocketHub());
    t.after(() => store.shutdown());
    const post = async (url, payload) => {
        const res = await store.fetch(new Request('https://local/notes' + url, { method: 'POST', body: JSON.stringify(payload) }));
        assert.equal(res.status, 200);
        return res.json();
    };
    const { sessionId } = await post('/n/sessions', {});
    await post('', { id: 'n', content: body('new') });
    await post('/n/sessions/' + sessionId + '/finalize', {});
    assert.equal((await post('/n/history/restore', { version_id: 'v' })).content, body('saved'));
});

test('public text and media only change on explicit publish, including same-second updates', async t => {
    const { request, store } = fixture(t);
    for (const id of ['aaa', 'bbb']) await request('/media', { id, type: 'image', filename: id, r2_key: id, mime_type: 'image/png', size: 5 });
    const publish = published => request('/notes/n/published', { published }, 'PATCH');
    const save = (title, id) => request('/notes', { id: 'n', title, content: body(title, id) });
    await save('release', 'aaa');
    await publish(true);
    const revision = store.publicRevision();
    await save('secret', 'bbb');
    assert.equal((await request('/notes/list'))[0].published_title, 'release');
    assert.equal((await request('/public-notes'))[0].title, 'release');
    assert.deepEqual((await request('/public-media')).map(item => item.id), ['aaa']);
    await publish(true);
    assert.notEqual(store.publicRevision(), revision);
    assert.match((await request('/public-notes'))[0].content, /secret/);
    assert.deepEqual((await request('/public-media')).map(item => item.id), ['bbb']);
    await publish(false);
    assert.deepEqual(await request('/public-notes'), []);
    assert.deepEqual(await request('/public-media'), []);
});

test('a stale trash selection cannot permanently delete a restored note', async t => {
    const { request, store } = fixture(t);
    const remove = path => store.fetch(new Request(`https://local/notes/n${path}`, { method: 'DELETE' }));
    await request('/notes', { id: 'n', title: 'kept', content: body('kept') });
    await remove('');
    assert.equal((await request('/notes/trash'))[0].id, 'n');
    await request('/notes/n/restore', {});
    assert.equal((await remove('/permanent')).status, 409);
    assert.equal((await request('/notes/n')).title, 'kept');
    await remove('');
    assert.equal((await remove('/permanent')).status, 200);
    assert.deepEqual(await request('/notes/trash'), []);
});

test('upgrading legacy published notes captures the old public copy only once', async t => {
    const dir = mkdtempSync(join(tmpdir(), 'lutra-upgrade-'));
    const path = join(dir, 'notes.db');
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const db = new Database(path);
    db.exec(`CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT, content TEXT, folder_id TEXT,
        published INTEGER, created_at INTEGER, updated_at INTEGER)`);
    const insert = db.prepare('INSERT INTO notes VALUES (?, ?, ?, NULL, ?, 1, 1)');
    insert.run('n', 'release', body('release'), 1);
    insert.run('other', 'private', body('private'), 0);
    db.close();
    const open = () => new UserNotesService(path, 'owner', new LocalDiskStorage(dir), new SocketHub());
    const read = async store => (await store.fetch(new Request('https://local/public-notes'))).json();
    const store = open();
    try {
        assert.deepEqual((await read(store)).map(note => note.content), [body('release')]);
        const response = await store.fetch(new Request('https://local/notes', {
            method: 'POST', body: JSON.stringify({ id: 'n', title: 'draft', content: body('draft') }),
        }));
        assert.equal((await response.json()).content, body('draft'));
    } finally {
        store.shutdown();
    }
    const reopened = open();
    try {
        assert.deepEqual((await read(reopened)).map(note => note.content), [body('release')]);
    } finally {
        reopened.shutdown();
    }
});

function headingBody(heading, paragraph) {
    return JSON.stringify({
        type: 'doc',
        content: [{
            type: 'blockGroup',
            content: [
                { type: 'blockContainer', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: heading }] }] },
                { type: 'blockContainer', content: [{ type: 'paragraph', content: [{ type: 'text', text: paragraph }] }] },
            ],
        }],
    });
}

test('editing the independent title updates saved rows and never comes from body blocks', async t => {
    const { request, connect } = fixture(t);
    await request('/notes', { id: 'n', title: 'Initial title', content: body('First body line') });
    const owner = connect();
    const session = await request('/notes/n/sessions', {});
    assert.equal(owner.doc.getText('title').toString(), 'Initial title');

    owner.doc.getText('title').delete(0, 'Initial title'.length);
    owner.doc.getText('title').insert(0, 'Renamed in title box');
    await new Promise(resolve => setTimeout(resolve, 650));
    owner.close();

    const saved = await request('/notes/n');
    assert.equal(saved.title, 'Renamed in title box');
    assert.match(saved.content, /First body line/);
    assert.equal((await request('/notes/list'))[0].title, 'Renamed in title box');

    await request('/notes/n/sessions/' + session.sessionId + '/finalize', {});
    const history = await request('/notes/n/history');
    assert.equal(history[0].title, 'Renamed in title box');
});

test('a legacy leading H1 moves into the title field once, while paragraphs stay in the body', async t => {
    const { request, connect } = fixture(t);
    await request('/notes', { id: 'n', title: '我挖到了！', content: headingBody('我挖到了！', '正文第一段') });
    const owner = connect();
    assert.equal(owner.doc.getText('title').toString(), '我挖到了！');
    assert.doesNotMatch(owner.doc.getXmlFragment('default').toString(), /我挖到了！/);
    assert.match(owner.doc.getXmlFragment('default').toString(), /正文第一段/);
    owner.close();

    const saved = await request('/notes/n');
    assert.equal(saved.title, '我挖到了！');
    assert.doesNotMatch(saved.content, /我挖到了！/);

    await new Promise(resolve => setTimeout(resolve, 650));
});

test('paragraph-first notes keep their first line in the body and render it on public pages and exports', async t => {
    const { request, connect, store } = fixture(t);
    await request('/notes', { id: 'n', title: '表格笔记', content: body('第一行就是正文') });
    const owner = connect();
    assert.equal(owner.doc.getXmlFragment('default').toString().includes('第一行就是正文'), true);
    assert.equal(owner.doc.getText('title').toString(), '表格笔记');
    owner.close();

    const saved = await request('/notes/n');
    assert.match(saved.content, /第一行就是正文/);
    assert.equal(saved.title, '表格笔记');

    await request('/notes/n/published', { published: true }, 'PATCH');
    const pub = await request('/public-notes/n');
    assert.equal(pub.title, '表格笔记');
    assert.match(renderContentHtml(pub.content), /第一行就是正文/);
    const html = renderPublicNote({ user_id: 'owner' }, pub, 'https://example.com/u/me');
    assert.match(html, /第一行就是正文/);
    assert.match(buildMarkdown(pub.title, pub.content), /^# 表格笔记\n\n第一行就是正文\n$/);
    assert.equal(store.getNoteMeta('n').title, '表格笔记');
});

test('restoring a version restores its independent title into open Yjs docs', async t => {
    const { request, connect } = fixture(t);
    await request('/notes', { id: 'n', title: 'Version zero', content: body('Body one') });
    const { sessionId } = await request('/notes/n/sessions', {});
    const first = connect();
    first.doc.getText('title').delete(0, first.doc.getText('title').length);
    first.doc.getText('title').insert(0, 'Version one');
    await request(`/notes/n/sessions/${sessionId}/finalize`, {});
    first.close();
    await new Promise(resolve => setTimeout(resolve, 650));
    const version = (await request('/notes/n/history'))[0];
    assert.ok(version);
    assert.equal(version.title, 'Version one');

    const second = connect();
    second.doc.getText('title').delete(0, second.doc.getText('title').length);
    second.doc.getText('title').insert(0, 'Version two');
    await new Promise(resolve => setTimeout(resolve, 650));
    second.close();
    assert.equal((await request('/notes/n')).title, 'Version two');
    await request('/notes/n/history/restore', { version_id: version.id });
    const restored = await request('/notes/n');
    assert.equal(restored.title, 'Version one');
    assert.match(restored.content, /Body one/);
    assert.doesNotMatch(restored.content, /Body two/);
    assert.equal(connect().doc.getText('title').toString(), 'Version one');
    assert.equal((await request('/notes/list'))[0].title, 'Version one');
});

test('a legacy paragraph on line one always stays in the body', async t => {
    const { request, connect } = fixture(t);
    const docWith = first => JSON.stringify({ type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: first }] },
        { type: 'paragraph', content: [{ type: 'text', text: '第二段正文' }] },
    ] });
    await request('/notes', { id: 'match', title: '我挖到了！', content: docWith('我挖到了！') });
    await request('/notes', { id: 'other', title: '标题不一样', content: docWith('正文首行不同') });
    const a = connect('owner', 'match');
    const b = connect('owner', 'other');
    assert.equal(a.doc.getText('title').toString(), '我挖到了！');
    assert.match(a.doc.getXmlFragment('default').toString(), /我挖到了！/);
    assert.match(a.doc.getXmlFragment('default').toString(), /第二段正文/);
    assert.equal(b.doc.getText('title').toString(), '标题不一样');
    assert.match(b.doc.getXmlFragment('default').toString(), /正文首行不同/);
});
