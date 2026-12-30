import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function worker() {
    const handlers = {};
    const store = new Map();
    const key = (r) => new URL(typeof r === 'string' ? r : r.url, 'https://app.test').href;
    const cache = { put: async (r, res) => store.set(key(r), res), addAll: async () => {} };
    const state = { offline: false };
    const context = {
        URL, Response, Promise,
        self: { location: { origin: 'https://app.test' }, addEventListener: (type, fn) => { handlers[type] = fn; } },
        caches: { open: async () => cache, match: async (r) => store.get(key(r)) },
        fetch: async (r) => {
            if (state.offline) throw new TypeError('offline');
            return new Response(new URL(r.url).pathname, { headers: { 'content-type': 'text/html' } });
        },
    };
    vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), context);
    const navigate = async (path) => {
        let response;
        const pending = [];
        handlers.fetch({
            request: { url: `https://app.test${path}`, method: 'GET', mode: 'navigate', headers: new Headers() },
            respondWith: (p) => { response = p; },
            waitUntil: (p) => pending.push(p),
        });
        const res = await response;
        await Promise.all(pending);
        return res;
    };
    return { navigate, store, state };
}

test('only the app shell is kept for offline use', async () => {
    const { navigate, store, state } = worker();
    assert.equal(await navigate('/u/someone/note'), undefined);
    assert.equal(await navigate('/privacy'), undefined);
    await navigate('/shared/token');
    assert.equal(store.size, 0);
    state.offline = true;
    assert.equal((await navigate('/recent')).type, 'error');
    state.offline = false;
    await navigate('/recent');
    state.offline = true;
    assert.equal(await (await navigate('/trash')).text(), '/recent');
});
