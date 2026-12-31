import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import { buildApp } from '../src/server/app.ts';
import { Services } from '../src/server/services.ts';

test('backlinks exclude deleted notes and other workspaces', async t => {
    const request = await fixture(t);
    const { markdownToNoteContent } = await import('../src/lib/markdown-note.ts');
    const content = markdownToNoteContent('Source', 'See [[Target]]');
    await request('owner', 'POST', '/api/notes', { id: 'source', title: 'Source', content });
    const links = async user => (await request(user, 'POST', '/api/notes/backlinks', { title: 'Target' })).json();
    assert.deepEqual(await links('owner'), ['source']);
    assert.deepEqual(await links('reader'), []);
    await request('owner', 'DELETE', '/api/notes/source');
    assert.deepEqual(await links('owner'), []);
});

async function fixture(t) {
    delete process.env.S3_BUCKET;
    process.env.LOG_LEVEL = 'error';
    const dir = mkdtempSync(join(tmpdir(), 'lutra-share-'));
    const services = new Services(dir);
    const app = await buildApp(services);
    t.after(async () => {
        await app.close();
        services.close();
        rmSync(dir, { recursive: true, force: true });
    });
    const db = new Database(join(dir, 'auth.db'));
    const create = db.prepare('INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)');
    for (const id of ['owner', 'reader']) create.run(id, id, `${id}@example.invalid`);
    db.close();
    t.mock.method(services.auth, 'getSession', async req => {
        const id = req.headers.get('x-test-user');
        return id ? { user: { id, email: `${id}@example.invalid` } } : null;
    });
    const request = (user, method, url, payload, headers) => app.inject({
        method, url, payload, headers: { 'x-test-user': user, ...headers },
    });
    return request;
}

test('outgoing shares are grouped, owner-only, and follow trash, restore and revocation', async t => {
    const request = await fixture(t);
    const list = async user => (await request(user, 'GET', '/api/shared-by-me')).json();
    const share = async email => (await request('owner', 'POST', '/api/shares', { noteId: 'n', permission: 'view', email })).json();
    const link = await share();
    const invite = await share('reader@example.invalid');
    const [row] = await list('owner');
    assert.equal(row.id, 'n');
    assert.equal(row.link_access, 'view');
    assert.equal(row.recipients, 1);
    assert.doesNotMatch(JSON.stringify(row), /token|email/);
    assert.deepEqual(await list('reader'), []);
    await request('owner', 'DELETE', '/api/notes/n');
    assert.deepEqual(await list('owner'), []);
    await request('owner', 'POST', '/api/notes/n/restore');
    await request('owner', 'DELETE', `/api/shares/${link.id}`);
    assert.equal((await list('owner'))[0].link_access, null);
    await request('owner', 'DELETE', `/api/shares/${invite.id}`);
    assert.deepEqual(await list('owner'), []);
});

test('trash suspends a shared link and permanent deletion removes its grant', async t => {
    const request = await fixture(t);
    const link = (await request('owner', 'POST', '/api/shares', { noteId: 'n', permission: 'edit' })).json();
    const resolve = () => request('reader', 'GET', `/api/shared/${link.token}`, undefined, { accept: 'application/json' });
    const opens = async () => (await request('owner', 'GET', '/api/shares?noteId=n')).json().find(row => row.id === link.id).opens;
    assert.equal(await opens(), 0);
    await resolve();
    assert.equal(await opens(), 1);
    assert.equal((await resolve()).statusCode, 200);
    await request('owner', 'DELETE', '/api/notes/n');
    assert.equal((await resolve()).statusCode, 404);
    await request('owner', 'POST', '/api/notes/n/restore');
    assert.equal((await resolve()).statusCode, 200);
    await request('owner', 'DELETE', '/api/notes/n');
    await request('owner', 'DELETE', '/api/notes/n/permanent');
    assert.deepEqual((await request('owner', 'GET', '/api/shares?noteId=n')).json(), []);
    await request('owner', 'POST', '/api/notes', { id: 'n', content: '' });
    assert.equal((await resolve()).statusCode, 404);
    assert.equal((await request('reader', 'GET', '/api/notes/n')).statusCode, 404);
});

test('a link keeps its URL and grants access to collaborator images only while authorized', async t => {
    const request = await fixture(t);
    const link = (await request('owner', 'POST', '/api/shares', { noteId: 'n', permission: 'view' })).json();
    const meta = () => request('reader', 'GET', `/api/notes/n/meta?share=${link.token}`);
    const change = permission => request('owner', 'PATCH', `/api/shares/${link.id}`, { permission });
    const upload = async () => {
        const form = new FormData();
        form.set('noteId', 'n');
        form.set('share', link.token);
        const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } }).png().toBuffer();
        form.set('file', new Blob([png], { type: 'image/png' }), 'review.png');
        const data = new Response(form);
        return request('reader', 'POST', '/api/media', Buffer.from(await data.arrayBuffer()), {
            'content-type': data.headers.get('content-type'),
        });
    };
    assert.equal((await meta()).json().permission, 'view');
    assert.equal((await upload()).statusCode, 403);
    assert.equal((await change('edit')).statusCode, 200);
    assert.equal((await meta()).json().permission, 'edit');
    const image = (await upload()).json();
    const url = `/api/media/${image.id}/file`;
    assert.equal((await request('owner', 'GET', url)).statusCode, 200);
    assert.equal((await request('reader', 'GET', url)).statusCode, 404);
    const content = JSON.stringify({ type: 'doc', content: [{ type: 'image', attrs: { url } }] });
    assert.equal((await request('reader', 'PUT', `/api/notes/n?share=${link.token}`, { content })).statusCode, 200);
    assert.equal((await request('reader', 'GET', url)).statusCode, 200);
    assert.equal((await change('view')).statusCode, 200);
    assert.equal((await request('reader', 'GET', '/api/notes/n/meta')).json().permission, 'view');
    assert.equal((await change('collab')).statusCode, 200);
    assert.equal((await meta()).statusCode, 404);
    assert.equal((await request('reader', 'GET', url)).statusCode, 404);
    assert.equal((await request('owner', 'GET', url)).statusCode, 200);
    const invite = (await request('owner', 'POST', '/api/shares', {
        noteId: 'n', email: 'reader@example.invalid', permission: 'view',
    })).json();
    const preview = await request('reader', 'GET', `/api/shared/${invite.token}`);
    assert.doesNotMatch(preview.body, /og:image/);
    const redirect = preview.body.match(/http-equiv="refresh" content="0;url=([^"]+)"/);
    assert.ok(redirect);
    assert.equal(new URL(redirect[1]).pathname, `/shared/${invite.token}`);
    assert.equal((await request('reader', 'GET', `/api/notes/n/meta?share=${invite.token}`)).json().permission, 'view');
});

test('owners change an invitee permission and recipients can leave', async t => {
    const request = await fixture(t);
    const incoming = async () => (await request('reader', 'GET', '/api/shared-with-me')).json();
    const invite = (await request('owner', 'POST', '/api/shares', { noteId: 'n', permission: 'view', email: 'reader@example.invalid' })).json();
    assert.equal((await request('reader', 'PATCH', `/api/shares/${invite.id}`, { permission: 'edit' })).statusCode, 404);
    assert.equal((await request('owner', 'PATCH', `/api/shares/${invite.id}`, { permission: 'collab' })).statusCode, 404);
    assert.equal((await request('owner', 'PATCH', `/api/shares/${invite.id}`, { permission: 'edit' })).statusCode, 200);
    assert.equal((await incoming())[0].permission, 'edit');
    assert.equal((await request('reader', 'DELETE', '/api/shared-with-me/n')).statusCode, 200);
    assert.deepEqual(await incoming(), []);
    assert.deepEqual((await request('owner', 'GET', '/api/shares?noteId=n')).json(), []);
});
