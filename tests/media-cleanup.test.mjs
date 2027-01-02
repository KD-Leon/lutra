import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import { markdownToNoteContent } from '../src/lib/markdown-note.ts';
import { buildApp } from '../src/server/app.ts';
import { Services } from '../src/server/services.ts';

async function fixture(t) {
    delete process.env.S3_BUCKET;
    process.env.LOG_LEVEL = 'error';
    const dir = mkdtempSync(join(tmpdir(), 'lutra-cleanup-'));
    const services = new Services(dir);
    const app = await buildApp(services);
    t.after(async () => {
        await app.close();
        services.close();
        rmSync(dir, { recursive: true, force: true });
    });
    const db = new Database(join(dir, 'auth.db'));
    db.prepare('INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)').run('owner', 'owner', 'owner@example.invalid');
    db.close();
    t.mock.method(services.auth, 'getSession', async () => ({ user: { id: 'owner', email: 'owner@example.invalid' } }));
    const request = (method, url, payload, headers) => app.inject({ method, url, payload, headers });
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#789' } }).png().toBuffer();
    const upload = async () => {
        const form = new FormData();
        form.set('file', new Blob([png], { type: 'image/png' }), 'a.png');
        const body = new Response(form);
        return (await request('POST', '/api/media', Buffer.from(await body.arrayBuffer()), { 'content-type': body.headers.get('content-type') })).json();
    };
    return { services, request, upload };
}

const withImage = (id) => JSON.stringify({
    type: 'doc', content: [{ type: 'blockGroup', content: [{ type: 'blockContainer', attrs: { id: 'b1' }, content: [{ type: 'image', attrs: { url: `/api/media/${id}/file` } }] }] }],
});

test('unused images are removed only after the grace period', async t => {
    const { services, request, upload } = await fixture(t);
    const store = services.store('owner');
    const used = await upload();
    const historic = await upload();
    const unused = await upload();
    await request('POST', '/api/notes', { id: 'a', title: 'A', content: withImage(used.id) });
    await request('POST', '/api/notes', { id: 'b', title: 'B', content: withImage(historic.id) });
    await store.createVersion('b', 'B', withImage(historic.id));
    await request('POST', '/api/notes', { id: 'b', title: 'B', content: markdownToNoteContent('B', 'plain') });
    store.sql.exec('UPDATE note_versions SET media_ids = NULL');

    const now = Math.floor(Date.now() / 1000);
    assert.equal(await store.cleanupUnusedMedia(now), 0);
    assert.equal(await store.cleanupUnusedMedia(now + 6 * 86400), 0);
    assert.equal(await store.cleanupUnusedMedia(now + 8 * 86400), 1);
    const left = (await request('GET', '/api/media')).json().map(item => item.id).sort();
    assert.deepEqual(left, [used.id, historic.id].sort());
    assert.equal(await services.storage.get(`owner/${unused.id}.png`), null);
});

test('published notes advertise a preview image', async t => {
    const { services, request } = await fixture(t);
    await request('POST', '/api/notes', { id: 'pub', title: 'Hello', content: markdownToNoteContent('Hello', 'World') });
    const image = '/api/public/owner/notes/pub/og-image.png';
    assert.equal((await request('GET', image)).statusCode, 404);
    assert.equal((await request('POST', '/api/notes/pub/publish', { published: true })).statusCode, 200);
    const { username } = services.auth.getProfile('owner');
    const page = (await request('GET', `/u/${username}/pub`)).body;
    assert.ok(page.includes(`${image}"`));
    assert.ok(page.includes('summary_large_image'));
    const res = await request('GET', image);
    assert.equal(res.statusCode, 200);
    assert.equal((await sharp(res.rawPayload).metadata()).width, 1200);
});

test('trash is purged after the retention period', async t => {
    const { services, request } = await fixture(t);
    const store = services.store('owner');
    for (const id of ['old', 'recent', 'kept']) await request('POST', '/api/notes', { id, title: id, content: markdownToNoteContent(id, 'body') });
    await request('DELETE', '/api/notes/old');
    await request('DELETE', '/api/notes/recent');
    const now = Math.floor(Date.now() / 1000);
    store.sql.exec("UPDATE notes SET deleted_at = ? WHERE id = 'old'", now - 90 * 86400);
    assert.equal(await store.purgeExpiredTrash(now), 0);
    const since = store.sql.exec("SELECT value FROM store_meta WHERE key = 'trash_retention_since'").toArray()[0].value;
    const old = (await request('GET', '/api/notes-trash')).json().find(n => n.id === 'old');
    assert.equal(old.purge_at, Number(since) + 30 * 86400);
    store.sql.exec("UPDATE notes SET deleted_at = ? WHERE id = 'recent'", now + 10 * 86400);
    assert.equal(await store.purgeExpiredTrash(now + 31 * 86400), 1);
    assert.deepEqual((await request('GET', '/api/notes-trash')).json().map(n => n.id), ['recent']);
    assert.equal((await request('GET', '/api/notes/kept')).statusCode, 200);
});

test('storage usage, folder order and author previews', async t => {
    const { services, request, upload } = await fixture(t);
    const image = await upload();
    const usage = (await request('GET', '/api/media/usage')).json();
    assert.equal(usage.used, image.size);
    assert.ok(usage.quota > usage.used);

    for (const id of ['f1', 'f2', 'f3']) await request('POST', '/api/folders', { id, name: id });
    assert.equal((await request('PUT', '/api/folders/order', { ids: ['f3', 'f1', 'f2'] })).statusCode, 200);
    assert.deepEqual((await request('GET', '/api/folders')).json().map(f => f.id), ['f3', 'f1', 'f2']);
    assert.equal((await request('PUT', '/api/folders/order', { ids: [1] })).statusCode, 400);

    const og = '/api/public/owner/og-image.png';
    assert.equal((await request('GET', og)).statusCode, 404);
    services.auth.handle_.sql.exec(`UPDATE "user" SET name = '苏在' WHERE id = 'owner'`);
    const { username } = services.auth.ensureProfile('owner');
    assert.equal(username, 'su-zai');
    assert.ok((await request('GET', `/u/${username}`)).body.includes(`${og}"`));
    const res = await request('GET', og);
    assert.equal(res.statusCode, 200);
    assert.equal((await sharp(res.rawPayload).metadata()).width, 1200);
});

test('manual cleanup frees unused images at once and history images on request', async t => {
    const { services, request, upload } = await fixture(t);
    const store = services.store('owner');
    const used = await upload();
    const historic = await upload();
    const unused = await upload();
    await request('POST', '/api/notes', { id: 'a', title: 'A', content: withImage(used.id) });
    await request('POST', '/api/notes', { id: 'b', title: 'B', content: withImage(historic.id) });
    await store.createVersion('b', 'B', withImage(historic.id));
    await request('POST', '/api/notes', { id: 'b', title: 'B', content: markdownToNoteContent('B', 'plain') });

    assert.deepEqual((await request('GET', '/api/media/cleanup')).json(), { unused: 0, history: 0, versions: 0 });
    store.sql.exec('UPDATE media SET created_at = created_at - 120');
    const found = (await request('GET', '/api/media/cleanup')).json();
    assert.equal(found.unused, unused.size);
    assert.equal(found.history, historic.size);
    assert.ok(found.versions >= 1);

    const first = (await request('POST', '/api/media/cleanup', {})).json();
    assert.equal(first.freed, unused.size);
    assert.equal(first.used, used.size + historic.size);
    const second = (await request('POST', '/api/media/cleanup', { includeHistory: true })).json();
    assert.equal(second.freed, historic.size);
    assert.deepEqual((await request('GET', '/api/media')).json().map(item => item.id), [used.id]);
});

test('short searches return the matching excerpt', async t => {
    const { request } = await fixture(t);
    const body = `${'开头的一段很长的文字。'.repeat(20)}这里提到了水獭的习性。`;
    await request('POST', '/api/notes', { id: 's', title: 'S', content: markdownToNoteContent('S', body) });
    for (const q of ['獭', '水獭', '水獭的']) {
        const [hit] = (await request('GET', `/api/search?q=${encodeURIComponent(q)}`)).json();
        assert.ok(hit.preview.includes(q), hit.preview);
        assert.equal(hit.search_text, undefined);
    }
});
