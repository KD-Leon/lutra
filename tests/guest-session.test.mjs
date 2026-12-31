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
    const dir = mkdtempSync(join(tmpdir(), 'guest-session-'));
    const services = new Services(dir);
    const app = await buildApp(services);
    t.after(async () => {
        await app.close();
        services.close();
        rmSync(dir, { recursive: true, force: true });
    });
    const request = (path, payload, cookie = '', origin = process.env.BETTER_AUTH_URL, code) => app.inject({
        method: payload ? 'POST' : 'GET', url: '/api/' + path, payload,
        headers: { origin, cookie, host: 'localhost:5174', ...(code && { 'x-registration-code': code }) },
    });
    async function guest() {
        const response = await request('auth/sign-in/anonymous', {});
        assert.equal(response.statusCode, 200);
        const cookie = response.cookies.map(c => c.name + '=' + c.value).join('; ');
        const { user } = response.json();
        return { cookie, user };
    }
    return { request, guest, app };
}

test('guest notes work without issuing login credentials', async t => {
    const { guest, request } = await fixture(t);
    const { cookie, user } = await guest();
    assert.equal(user.isAnonymous, true);
    assert.doesNotMatch(user.email, /^lt-/i);
    await request('notes', { id: 'draft', title: 'Draft', content: '' }, cookie);
    assert.equal((await request('notes/draft/meta', undefined, cookie)).statusCode, 200);
    for (const path of ['lutra/prepare', 'lutra/claim', 'lutra/recover', 'sign-in/email-otp', 'change-password']) {
        assert.equal((await request('auth/' + path, {}, cookie)).statusCode, 404, path);
    }
});

test('a retired account number cannot create a share link', async t => {
    const { guest, request } = await fixture(t);
    const { cookie } = await guest();
    const response = await request('shares', { noteId: 'private', email: 'LT-1234-5678-9012' }, cookie);
    assert.equal(response.statusCode, 400);
});
async function registration(t) {
    process.env.AUTH_EMAIL_FROM = 'login@example.test';
    t.after(() => {
        delete process.env.RESEND_API_KEY;
        delete process.env.AUTH_EMAIL_FROM;
    });
    let otp;
    let rejectDelivery = false;
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        assert.equal(url, 'https://api.resend.com/emails');
        if (rejectDelivery) return new Response(null, { status: 403 });
        otp = JSON.parse(init.body).text.match(/\b\d{6}\b/)[0];
        return Response.json({ id: 'offline' });
    });
    const { guest, request, app } = await fixture(t);
    const { cookie } = await guest();
    await request('notes', { id: 'draft', title: 'Draft', content: '' }, cookie);
    const email = 'writer@example.test';
    const password = 'test-password-long';
    const send = address => request('auth/registration-code', { email: address });
    const register = (code, name = 'Writer') => request('auth/sign-up/email', { email, name, password }, cookie, process.env.BETTER_AUTH_URL, code);
    const login = value => request('auth/sign-in/email', { email, password: value });
    process.env.RESEND_API_KEY = 'offline';
    return { app, request, send, register, login, email, password, code: () => otp, reject() { rejectDelivery = true; } };
}

test('invalid display names leave the registration code usable', async t => {
    const { send, register, email, code } = await registration(t);
    await send(email);
    for (const name of ['   ', 'a'.repeat(49)]) {
        assert.equal((await register(code(), name)).statusCode, 400);
    }
    const result = await register(code(), '  小水獭  ');
    assert.equal(result.json().user.name, '小水獭');
});

test('registration supports cross-origin clients and reports unavailable delivery', async t => {
    const { app, send, email } = await registration(t);
    const options = await app.inject({ method: 'OPTIONS', url: '/api/auth/sign-up/email', headers: {
        origin: process.env.BETTER_AUTH_URL, 'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-registration-code',
    } });
    assert.match(options.headers['access-control-allow-headers'], /x-registration-code/i);
    delete process.env.RESEND_API_KEY;
    assert.equal((await send('unconfigured@example.test')).statusCode, 503);
    assert.equal((await send(email)).statusCode, 503);
});

test('registration limits delivery and invalidates the code after three errors', async t => {
    const { send, register, email, code, reject } = await registration(t);
    assert.equal((await send(email)).statusCode, 200);
    const otp = code();
    const wrong = otp === '000000' ? '111111' : '000000';
    for (let i = 0; i < 3; i++) assert.equal((await register(wrong)).statusCode, 400);
    assert.equal((await register(otp)).statusCode, 400);
    reject();
    assert.equal((await send(email)).statusCode, 502);
    assert.equal((await send(email)).statusCode, 502);
    assert.equal((await send(email)).statusCode, 429);
});

test('password login requires explicit verified registration, merges guest notes and rejects replay', async t => {
    const { send, register, login, request, email, password, code } = await registration(t);
    assert.equal((await login(password)).statusCode, 401);
    assert.equal((await register('123456')).statusCode, 400);
    assert.equal((await send(email)).statusCode, 200);
    const otp = code();
    const first = await register(otp);
    assert.equal(first.statusCode, 200);
    assert.equal(first.json().user.emailVerified, true);
    assert.equal((await register(otp)).statusCode, 400);
    delete process.env.RESEND_API_KEY;
    assert.equal((await login('incorrect-password')).statusCode, 401);
    const second = await login(password);
    assert.equal(second.statusCode, 200);
    assert.equal(second.json().user.id, first.json().user.id);
    const signedIn = second.cookies.map(c => c.name + '=' + c.value).join('; ');
    assert.equal((await request('notes/draft/meta', undefined, signedIn)).statusCode, 200);
    assert.equal((await send('temp@guests.lutra.invalid')).statusCode, 400);
    assert.equal((await request('auth/sign-in/email', {email: 'lt-1234-5678-9012@accounts.lutra.invalid', password})).statusCode, 400);
});
