import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import { buildApp } from '../src/server/app.ts';
import { Services } from '../src/server/services.ts';
import { compressImage, createThumbnail } from '../src/server/image-processing.ts';
import { MAX_IMAGE_BYTES, mediaThumbnailUrl } from '../src/lib/media-image.ts';

const photo = (width, height) => sharp({
    create: { width, height, channels: 3, background: '#789', noise: { type: 'gaussian', mean: 128, sigma: 20 } },
}).jpeg({ quality: 95 }).toBuffer();

async function fixture(t) {
    delete process.env.S3_BUCKET;
    process.env.LOG_LEVEL = 'error';
    const dir = mkdtempSync(join(tmpdir(), 'lutra-image-'));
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
    const upload = async (data, type = 'image/jpeg') => {
        const form = new FormData();
        form.set('file', new Blob([data], { type }), 'photo.jpg');
        const body = new Response(form);
        return request('POST', '/api/media', Buffer.from(await body.arrayBuffer()), { 'content-type': body.headers.get('content-type') });
    };
    return { dir, services, request, upload };
}

test('uploads are stored compressed and previewed through a thumbnail', async t => {
    const { dir, services, request, upload } = await fixture(t);
    const source = await photo(3000, 2000);
    const item = (await upload(source)).json();
    assert.equal(item.mime_type, 'image/webp');
    assert.equal(item.filename, 'photo.webp');
    assert.equal(item.width, 2560);
    assert.ok(item.size < source.length);

    const url = `/api/media/${item.id}/file`;
    const full = await request('GET', url);
    assert.equal(full.rawPayload.length, item.size);
    const thumb = await request('GET', mediaThumbnailUrl(url));
    assert.equal(thumb.headers['content-type'], 'image/webp');
    assert.equal((await sharp(thumb.rawPayload).metadata()).width, 1280);
    assert.ok(thumb.rawPayload.length < full.rawPayload.length);
    assert.equal((await request('GET', mediaThumbnailUrl(url), undefined, { 'if-none-match': thumb.headers.etag })).statusCode, 304);

    await request('POST', `/api/media/${item.id}/publish`, { published: true });
    const shared = await request('GET', `/api/public/owner/media/${item.id}/file?size=thumb`);
    assert.equal(shared.rawPayload.length, thumb.rawPayload.length);

    const thumbKey = `${item.r2_key}.thumb.webp`;
    await services.storage.delete(thumbKey);
    assert.equal((await request('GET', mediaThumbnailUrl(url))).rawPayload.length, thumb.rawPayload.length);
    assert.ok(existsSync(join(dir, 'uploads', thumbKey)));

    await request('DELETE', `/api/media/${item.id}`);
    assert.ok(!existsSync(join(dir, 'uploads', item.r2_key)));
    assert.ok(!existsSync(join(dir, 'uploads', thumbKey)));
});

test('oversized and unreadable images are rejected', async t => {
    const { upload } = await fixture(t);
    assert.equal((await upload(Buffer.alloc(MAX_IMAGE_BYTES + 1))).statusCode, 413);
    assert.equal((await upload(Buffer.from('not an image'))).statusCode, 415);
    assert.equal((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>'))).statusCode, 415);
});

test('compression keeps orientation and animation', async () => {
    const rotated = await sharp(await photo(400, 200)).withMetadata({ orientation: 6 }).jpeg({ quality: 100 }).toBuffer();
    const upright = await compressImage(rotated);
    assert.deepEqual([upright.width, upright.height], [200, 400]);

    const frames = await Promise.all(['#f00', '#0f0', '#00f'].map(background =>
        sharp({ create: { width: 1600, height: 200, channels: 3, background, noise: { type: 'gaussian', mean: 100, sigma: 30 } } }).png().toBuffer()));
    const gif = await sharp(frames, { join: { animated: true } }).gif().toBuffer();
    const stored = await compressImage(gif);
    assert.equal(stored.height, 200);
    assert.equal((await sharp(stored.data).metadata()).pages, 3);
    const thumb = await createThumbnail(stored.data);
    assert.ok(thumb);
    const meta = await sharp(thumb).metadata();
    assert.equal(meta.pages, 3);
    assert.equal(meta.width, 1280);
});

test('only uploaded media URLs are previewed as thumbnails', () => {
    assert.equal(mediaThumbnailUrl('/api/media/a/file'), '/api/media/a/file?size=thumb');
    assert.equal(mediaThumbnailUrl('https://api.example.com/api/media/a/file?share=x'), 'https://api.example.com/api/media/a/file?share=x&size=thumb');
    assert.equal(mediaThumbnailUrl('/api/media/a/file?size=thumb'), '/api/media/a/file?size=thumb');
    assert.equal(mediaThumbnailUrl('https://example.com/cat.png'), 'https://example.com/cat.png');
});

test('public notes show thumbnails', async () => {
    const { renderPublicNote } = await import('../src/server/public-page.ts');
    const content = JSON.stringify({ type: 'doc', content: [{ type: 'blockGroup', content: [{ type: 'blockContainer', content: [{ type: 'image', attrs: { url: '/api/media/abc/file' } }] }] }] });
    const html = renderPublicNote({ user_id: 'owner', username: 'me' }, { id: 'n', title: 't', content, published_at: 1 }, 'https://e.com/u/me', 'zh', 'https://api.e.com');
    assert.ok(html.includes('https://api.e.com/api/public/owner/media/abc/file?size=thumb'));
});
