import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildApp } from '../src/server/app.ts';
import { Services } from '../src/server/services.ts';

async function fixture(t) {
    delete process.env.S3_BUCKET;
    process.env.LOG_LEVEL = 'error';
    process.env.BETTER_AUTH_URL = 'http://localhost:5174';
    const dir = mkdtempSync(join(tmpdir(), 'lutra-account-'));
    const services = new Services(dir);
    const app = await buildApp(services);
    t.after(async () => {
        await app.close();
        services.close();
        rmSync(dir, { recursive: true, force: true });
    });
    const request = (path, payload, cookie = '', origin = process.env.BETTER_AUTH_URL, method) => app.inject({
        method: method ?? (payload ? 'POST' : 'GET'), url: '/api/' + path, payload,
        headers: { origin, cookie, host: 'localhost:5174' },
    });
    async function guest() {
        const response = await request('auth/sign-in/anonymous', {});
        assert.equal(response.statusCode, 200);
        const cookie = response.cookies.map(c => c.name + '=' + c.value).join('; ');
        const { user } = response.json();
        const prepare = await request('auth/lutra/prepare', {}, cookie);
        assert.equal(prepare.statusCode, 200);
        return { cookie, user, credentials: prepare.json() };
    }
    return { request, guest, services };
}

test('claim keeps the note owner, excludes cleanup and cannot be replayed', async t => {
    const { guest, request, services } = await fixture(t);
    const { user, cookie, credentials } = await guest();
    await request('notes', { id: 'original', title: 'Draft', content: '' }, cookie);
    const claim = 'auth/lutra/claim';
    assert.equal((await request(claim, credentials)).statusCode, 401);
    assert.equal((await request(claim, credentials, cookie, 'https://other.invalid')).statusCode, 403);
    const attempts = await Promise.all([request(claim, credentials, cookie), request(claim, credentials, cookie)]);
    assert.deepEqual(attempts.map(r => r.statusCode).sort(), [200, 409]);
    const session = (await request('auth/get-session', undefined, cookie)).json();
    assert.equal(session.user.id, user.id);
    assert.equal(session.user.isAnonymous, false);
    assert.deepEqual(services.auth.purgeableAnonymousUsers(4e9, 4e9), []);
    const login = await request('auth/sign-in/email', { email: user.email, password: credentials.password });
    assert.equal(login.statusCode, 200);
    assert.equal(login.json().user.id, user.id);
    const fresh = login.cookies.map(c => c.name + '=' + c.value).join('; ');
    assert.equal((await request('notes/original/meta', undefined, fresh)).statusCode, 200);
});

test('recovery burns the code, invalidates sessions and replaces the password', async t => {
    const { guest, request } = await fixture(t);
    const { user, cookie, credentials } = await guest();
    await request('auth/lutra/claim', credentials, cookie);
    const reset = { ...credentials, password: 'new-test-password-long', nextCode: crypto.randomUUID() };
    const path = 'auth/lutra/recover';
    assert.equal((await request(path, { ...reset, code: crypto.randomUUID() })).statusCode, 401);
    assert.equal((await request(path, reset)).statusCode, 200);
    assert.equal((await request(path, reset)).statusCode, 401);
    assert.equal((await request('auth/get-session', undefined, cookie)).json(), null);
    const login = password => request('auth/sign-in/email', { email: user.email, password });
    assert.equal((await login(credentials.password)).statusCode, 401);
    assert.equal((await login(reset.password)).json().user.id, user.id);
});

test('an invitation by Lutra number is private and an unknown number never creates a link', async t => {
    const { guest, request } = await fixture(t);
    const owner = await guest();
    const reader = await guest();
    const stranger = await guest();
    const invite = () => request('shares', { noteId: 'private', email: reader.credentials.number }, owner.cookie);
    assert.equal((await invite()).statusCode, 404);
    await request('auth/lutra/claim', reader.credentials, reader.cookie);
    const result = await invite();
    assert.equal(result.statusCode, 200);
    const url = 'notes/private/meta?share=' + result.json().shareToken;
    assert.equal((await request(url, undefined, reader.cookie)).statusCode, 200);
    assert.equal((await request(url, undefined, stranger.cookie)).statusCode, 404);
    await request('shared/' + result.json().shareToken, undefined, reader.cookie);
    const deleted = await request('shares/' + result.json().id, undefined, owner.cookie, process.env.BETTER_AUTH_URL, 'DELETE');
    assert.equal(deleted.statusCode, 200);
    assert.equal((await request('notes/private/meta', undefined, reader.cookie)).statusCode, 404);
});

test('sign-in merges temporary notes without changing the destination account', async t => {
    const { guest, request } = await fixture(t);
    const owner = await guest();
    await request('auth/lutra/claim', owner.credentials, owner.cookie);
    const temp = await guest();
    await request('notes', { id: 'temporary', content: '', title: 'Draft' }, temp.cookie);
    const login = await request('auth/sign-in/email', {
        email: owner.user.email, password: owner.credentials.password,
    }, temp.cookie);
    assert.equal(login.statusCode, 200);
    assert.equal(login.json().user.id, owner.user.id);
    assert.equal((await request('notes/temporary/meta', undefined, owner.cookie)).statusCode, 200);
    assert.equal((await request('auth/get-session', undefined, temp.cookie)).json(), null);
});
