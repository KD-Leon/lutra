import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { buildApp } from '../src/server/app.ts';
import { Services } from '../src/server/services.ts';

test('a link keeps its URL and grants access to collaborator images only while authorized', async t => {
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
    const link = (await request('owner', 'POST', '/api/shares', { noteId: 'n', permission: 'view' })).json();
    const meta = () => request('reader', 'GET', `/api/notes/n/meta?share=${link.token}`);
    const change = permission => request('owner', 'PATCH', `/api/shares/${link.id}`, { permission });
    const upload = async () => {
        const form = new FormData();
        form.set('noteId', 'n');
        form.set('share', link.token);
        form.set('file', new Blob(['image'], { type: 'image/png' }), 'review.png');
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
    assert.equal((await request('reader', 'GET', `/api/notes/n/meta?share=${invite.token}`)).json().permission, 'view');
});
