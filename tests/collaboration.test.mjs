import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import * as Y from 'yjs';
import { buildApp } from '../src/server/app.ts';
import { Services } from '../src/server/services.ts';
import { commentActivity, commentSnapshot, touchesThreads, updateAllowed } from '../src/server/comment-guard.ts';
import { blockFingerprint, changedBlocks } from '../src/server/note-changes.ts';

async function fixture(t) {
    delete process.env.S3_BUCKET;
    process.env.LOG_LEVEL = 'error';
    const dir = mkdtempSync(join(tmpdir(), 'lutra-collab-'));
    const services = new Services(dir);
    const app = await buildApp(services);
    t.after(async () => {
        await app.close();
        services.close();
        rmSync(dir, { recursive: true, force: true });
    });
    const db = new Database(join(dir, 'auth.db'));
    const create = db.prepare('INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)');
    for (const id of ['owner', 'reader', 'other']) create.run(id, id, `${id}@example.invalid`);
    db.close();
    t.mock.method(services.auth, 'getSession', async req => {
        const id = req.headers.get('x-test-user');
        return id ? { user: { id, email: `${id}@example.invalid`, name: id } } : null;
    });
    const request = (user, method, url, payload) => app.inject({ method, url, payload, headers: { 'x-test-user': user } });
    return { request, services };
}

const doc = (...lines) => JSON.stringify({ type: 'doc', content: [{ type: 'blockGroup', content: lines.map((text, i) => ({
    type: 'blockContainer', attrs: { id: `b${i}` }, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
})) }] });

test('folder shares cover notes inside the folder and can be searched', async t => {
    const { request } = await fixture(t);
    await request('owner', 'POST', '/api/folders', { id: 'f1', name: 'Plans' });
    await request('owner', 'POST', '/api/notes', { id: 'n1', title: 'Roadmap', folder_id: 'f1', content: doc('quarterly goals') });
    await request('owner', 'POST', '/api/notes', { id: 'n2', title: 'Private', content: doc('quarterly secret') });
    const share = await request('owner', 'POST', '/api/shares', { folderId: 'f1', email: 'reader@example.invalid', permission: 'comment' });
    assert.equal(share.statusCode, 200);

    const folders = (await request('reader', 'GET', '/api/shared-folders')).json();
    assert.equal(folders[0].name, 'Plans');
    assert.equal(folders[0].unread, true);
    assert.equal((await request('reader', 'GET', '/api/notes/n1/meta')).json().permission, 'comment');
    assert.equal((await request('reader', 'GET', '/api/notes/n2/meta')).statusCode, 404);
    assert.equal((await request('other', 'GET', '/api/notes/n1/meta')).statusCode, 404);

    const hits = (await request('reader', 'GET', '/api/search?q=quarterly')).json();
    assert.deepEqual(hits.map(hit => hit.id), ['n1']);
    assert.equal(hits[0].shared, true);

    await request('reader', 'POST', '/api/notes/n1/visit');
    assert.equal((await request('reader', 'GET', '/api/shared-folders')).json()[0].unread, false);
    const recent = (await request('owner', 'GET', '/api/collaborators')).json();
    assert.equal(recent[0].id, 'reader');
});

test('access requests notify the owner and grant access once approved', async t => {
    const { request } = await fixture(t);
    await request('owner', 'POST', '/api/notes', { id: 'n1', title: 'Draft', content: doc('hello') });
    const { token } = (await request('owner', 'POST', '/api/shares', { noteId: 'n1', permission: 'collab' })).json();
    assert.equal((await request('reader', 'POST', '/api/access-requests', { token, permission: 'comment' })).json().pending, true);
    const [notice] = (await request('owner', 'GET', '/api/notifications')).json();
    assert.equal(notice.kind, 'access_request');
    assert.equal((await request('other', 'POST', `/api/access-requests/${notice.id}`, { approve: true })).statusCode, 404);
    assert.equal((await request('owner', 'POST', `/api/access-requests/${notice.id}`, { approve: true })).statusCode, 200);
    assert.equal((await request('reader', 'GET', '/api/notes/n1/meta')).json().permission, 'comment');
    assert.ok((await request('reader', 'GET', '/api/notifications')).json().some(n => n.kind === 'access_granted'));
});

test('link expiry is stored and invited people are not listed twice', async t => {
    const { request, services } = await fixture(t);
    await request('owner', 'POST', '/api/notes', { id: 'n1', title: 'Draft', content: doc('hello') });
    await request('owner', 'POST', '/api/shares', { noteId: 'n1', email: 'reader@example.invalid', permission: 'edit' });
    const link = (await request('owner', 'POST', '/api/shares', { noteId: 'n1', permission: 'view', expiresIn: 86400 })).json();
    await request('reader', 'GET', `/api/notes/n1/meta?share=${link.token}`);
    await request('other', 'GET', `/api/notes/n1/meta?share=${link.token}`);
    const shares = (await request('owner', 'GET', '/api/shares?noteId=n1')).json();
    assert.equal(shares.filter(s => s.shared_with_id === 'reader').length, 1);
    const joined = shares.find(s => s.shared_with_id === 'other');
    assert.ok(joined.joined_via_link);
    assert.ok(joined.expires_at > Date.now() / 1000);
    services.auth.changeLinkExpiry(link.id, 'owner', 1);
    assert.equal((await request('other', 'GET', '/api/notes/n1/meta')).statusCode, 404);
    assert.equal((await request('reader', 'GET', '/api/notes/n1/meta')).json().permission, 'edit');
});

function comment(id, userId, content = [{ type: 'text', text: 'hi' }]) {
    const map = new Y.Map();
    map.set('id', id);
    map.set('userId', userId);
    map.set('createdAt', 1);
    map.set('body', [{ type: 'paragraph', content }]);
    map.set('reactionsByUser', new Y.Map());
    return map;
}

function thread(id, first) {
    const map = new Y.Map();
    map.set('id', id);
    map.set('createdAt', 1);
    map.set('resolved', false);
    const comments = new Y.Array();
    comments.push([first]);
    map.set('comments', comments);
    return map;
}

test('comment updates respect authorship and comment-only access', () => {
    const server = new Y.Doc();
    const paragraph = new Y.XmlElement('paragraph');
    const text = new Y.XmlText('hello world');
    paragraph.insert(0, [text]);
    server.getXmlFragment('default').insert(0, [paragraph]);
    server.getMap('threads').set('t1', thread('t1', comment('c1', 'owner')));

    const attempt = change => {
        const client = new Y.Doc();
        Y.applyUpdate(client, Y.encodeStateAsUpdate(server));
        const before = Y.encodeStateVector(client);
        client.transact(() => change(client));
        return Y.encodeStateAsUpdate(client, before);
    };
    const body = d => d.getXmlFragment('default').get(0).get(0);
    const comments = d => d.getMap('threads').get('t1').get('comments');

    const reply = attempt(d => comments(d).push([comment('c2', 'reader', [{ type: 'mention', props: { userId: 'owner', name: 'Owner' } }])]));
    assert.ok(touchesThreads(server, reply));
    assert.ok(updateAllowed(server, reply, 'reader', true));
    assert.ok(!updateAllowed(server, reply, 'other', true));

    const mark = attempt(d => body(d).format(0, 5, { 'comment--abcdefgh': { threadId: 't1', orphan: false } }));
    assert.ok(updateAllowed(server, mark, 'reader', true));
    const edit = attempt(d => body(d).insert(0, 'x'));
    assert.ok(!touchesThreads(server, edit));
    assert.ok(!updateAllowed(server, edit, 'reader', true));
    assert.ok(updateAllowed(server, edit, 'reader', false));

    const remove = attempt(d => comments(d).delete(0));
    assert.ok(touchesThreads(server, remove));
    assert.ok(!updateAllowed(server, remove, 'reader', false));

    const before = commentSnapshot(server);
    Y.applyUpdate(server, reply);
    const [activity] = commentActivity(before, commentSnapshot(server));
    assert.deepEqual(activity.mentions, ['owner']);
    assert.deepEqual(activity.participants, ['owner']);
});

test('changes since the last visit ignore comment marks and defaults', () => {
    const base = blockFingerprint(doc('one', 'two'));
    const next = JSON.parse(doc('one', 'three'));
    const first = next.content[0].content[0].content[0];
    first.attrs = { textColor: 'default', backgroundColor: 'default', textAlignment: 'left' };
    first.content[0].marks = [{ type: 'comment--abcdefgh', attrs: { threadId: 't' } }];
    assert.deepEqual(changedBlocks(base, JSON.stringify(next)), { changed: ['b1'], removed: 0 });
});
