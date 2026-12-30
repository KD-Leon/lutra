import assert from 'node:assert/strict';
import test from 'node:test';
import * as media from '../src/lib/media-image.ts';

test('one stored image survives split and same origin deployments', () => {
    const path = media.mediaFilePath('abc');
    assert.equal(path, '/api/media/abc/file');
    for (const origin of ['', 'https://api.example.org']) {
        for (const previous of ['', 'https://api.notes.tanumo.com', 'https://api.lutra.stream']) {
            const url = media.resolveMediaUrl(previous + path, origin);
            assert.equal(url, origin + path);
            assert.equal(media.mediaThumbnailUrl(url), origin + path + '?size=thumb');
        }
    }
});

test('preserves query parameters and leaves unrelated URLs alone', () => {
    const path = '/api/media/abc/file?size=thumb&share=x';
    assert.equal(media.resolveMediaUrl('https://api.notes.tanumo.com' + path, ''), path);
    for (const url of ['https://other.example' + path, '/api/public/user/media/abc/file', '/api/media/../file', 'blob:abc']) {
        assert.equal(media.resolveMediaUrl(url, 'https://api.example.org'), url);
    }
});
