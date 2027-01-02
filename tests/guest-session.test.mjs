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

test('Google sign-in fills missing profile fields and preserves personal choices', async t => {
    const env = process.env;
    t.after(() => { process.env = env; });
    process.env = { ...env, GOOGLE_CLIENT_ID: 'offline-client', GOOGLE_CLIENT_SECRET: 'offline-secret' };
    const { request } = await fixture(t);
    const profile = { sub: 'sample', email: 'sample@example.org', email_verified: true, name: 'Su Zai' };
    t.mock.method(globalThis, 'fetch', async url => {
        assert.equal(String(url), 'https://oauth2.googleapis.com/token');
        const payload = Buffer.from(JSON.stringify(profile)).toString('base64url');
        return Response.json({ access_token: 'offline', token_type: 'Bearer', id_token: `e30.${payload}.offline` });
    });
    const cookies = response => response.cookies.map(c => c.name + '=' + c.value).join('; ');
    async function login() {
        const start = await request('auth/sign-in/social', { provider: 'google', callbackURL: '/' });
        const state = new URL(start.json().url).searchParams.get('state');
        const result = await request('auth/callback/google?' + new URLSearchParams({ state, code: 'offline' }), undefined, cookies(start));
        const cookie = cookies(result);
        const { user } = (await request('auth/get-session', undefined, cookie)).json();
        return { user, cookie };
    }
    const first = await login();
    assert.equal(first.user.name, 'Su Zai');
    await request('auth/update-user', { name: 'My nickname' }, first.cookie);
    profile.picture = 'https://lh3.googleusercontent.com/a/example';
    const next = await login();
    assert.equal(next.user.image, profile.picture);
    assert.equal(next.user.name, 'My nickname');
    await request('auth/update-user', { image: '🦦' }, next.cookie);
    assert.equal((await login()).user.image, '🦦');
    profile.sub = 'another';
    profile.email = 'another@example.org';
    delete profile.name;
    const another = await login();
    assert.equal(another.user.image, profile.picture);
    profile.name = 'Lin Chen';
    assert.equal((await login()).user.name, profile.name);
});

test('guest notes work without issuing login credentials', async t => {
    const { guest, request } = await fixture(t);
    const { cookie, user } = await guest();
    assert.equal(user.isAnonymous, true);
    assert.doesNotMatch(user.email, /^lt-/i);
    await request('notes', { id: 'draft', title: 'Draft', content: '' }, cookie);
    assert.equal((await request('notes/draft/meta', undefined, cookie)).statusCode, 200);
    for (const path of ['lutra/prepare', 'lutra/claim', 'lutra/recover', 'sign-in/email-otp', 'set-password']) {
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
    let resetToken;
    let rejectDelivery = false;
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        assert.equal(url, 'https://api.resend.com/emails');
        if (rejectDelivery) return new Response(null, { status: 403 });
        const text = JSON.parse(init.body).text;
        if (text.includes('/reset-password#')) resetToken = text.match(/\/reset-password#(\S+)/)[1];
        else otp = text.match(/\b\d{6}\b/)[0];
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
    return { app, request, send, register, login, email, password, code: () => otp, token: () => resetToken, reject() { rejectDelivery = true; } };
}

test('password recovery requires configured mail and limits requests per address', async t => {
    const { request } = await registration(t);
    const forgot = email => request('auth/request-password-reset', { email });
    delete process.env.RESEND_API_KEY;
    assert.equal((await forgot('disabled@example.test')).statusCode, 503);
    process.env.RESEND_API_KEY = 'offline';
    for (let i = 0; i < 3; i++) assert.equal((await forgot('unknown@example.test')).statusCode, 200);
    assert.equal((await forgot('UNKNOWN@example.test')).statusCode, 429);
});

test('password changes require the old password and recovery invalidates sessions and the used link', async t => {
    const { request, send, register, email, password, login, code, token } = await registration(t);
    await send(email);
    const cookie = response => response.cookies.map(c => c.name + '=' + c.value).join('; ');
    const first = cookie(await register(code()));
    for (const name of ['   ', 'a'.repeat(49)]) {
        assert.equal((await request('auth/update-user', { name }, first)).statusCode, 400);
    }
    const change = currentPassword => request('auth/change-password', { currentPassword, newPassword: 'new-test-password', revokeOtherSessions: true }, first);
    assert.ok((await change('incorrect')).statusCode >= 400);
    assert.equal((await change(password)).statusCode, 200);
    const session = cookie(await login('new-test-password'));
    const forgot = email => request('auth/request-password-reset', { email });
    const unknown = await forgot('unknown@example.test');
    assert.equal(unknown.statusCode, 200);
    assert.equal(token(), undefined);
    assert.deepEqual((await forgot(email)).json(), unknown.json());
    assert.ok(token());
    const reset = () => request('auth/reset-password', { token: token(), newPassword: 'recovered-password' });
    assert.equal((await reset()).statusCode, 200);
    assert.ok((await reset()).statusCode >= 400);
    assert.equal((await request('auth/get-session', undefined, session)).json(), null);
    assert.equal((await login('new-test-password')).statusCode, 401);
    assert.equal((await login('recovered-password')).statusCode, 200);
});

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
