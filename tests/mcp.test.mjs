import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BlockNoteEditor } from '@blocknote/core';
import Database from 'better-sqlite3';
import * as Y from 'yjs';
import { markdownToNoteContent } from '../src/lib/markdown-note.ts';
import { noteContentToMarkdown } from '../src/lib/note-export.ts';
import { buildApp } from '../src/server/app.ts';
import { seedDocument } from '../src/server/note-document.ts';
import { Services } from '../src/server/services.ts';

const origin = 'http://localhost:5174';
const redirect_uri = 'http://localhost:4321/callback';

async function fixture(t) {
    delete process.env.S3_BUCKET;
    process.env.LOG_LEVEL = 'error';
    process.env.BETTER_AUTH_URL = origin;
    const dir = mkdtempSync(join(tmpdir(), 'lutra-mcp-'));
    const services = new Services(dir);
    const app = await buildApp(services);
    t.after(async () => {
        await app.close();
        services.close();
        rmSync(dir, { recursive: true, force: true });
    });
    const send = (method, url, { payload, cookie = '', headers = {} } = {}) =>
        app.inject({ method, url, payload, headers: { host: 'localhost:5174', origin, cookie, ...headers } });
    async function guest() {
        const response = await send('POST', '/api/auth/sign-in/anonymous', { payload: {} });
        return { cookie: response.cookies.map(c => `${c.name}=${c.value}`).join('; '), id: response.json().user.id };
    }
    const token = body => send('POST', '/oauth/token', {
        payload: new URLSearchParams(body).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    async function request(redirect = redirect_uri, name = 'Claude Code') {
        const client = (await send('POST', '/oauth/register', { payload: { client_name: name, redirect_uris: [redirect] } })).json();
        const verifier = randomBytes(32).toString('base64url');
        const query = {
            response_type: 'code', client_id: client.client_id, redirect_uri: redirect, state: 's1',
            code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
        };
        return { client, verifier, query };
    }
    const page = (method, query, cookie, payload, headers) => send(method, `/api/ai/authorize?${new URLSearchParams(query)}`, { cookie, payload, headers });
    async function approve(user, flow) {
        const { redirect } = (await page('POST', flow.query, user.cookie, { approve: true })).json();
        return { grant_type: 'authorization_code', code: new URL(redirect).searchParams.get('code'), client_id: flow.client.client_id, redirect_uri: flow.query.redirect_uri, code_verifier: flow.verifier };
    }
    async function connect(user) {
        const flow = await request();
        return { ...(await token(await approve(user, flow))).json(), client_id: flow.client.client_id };
    }
    const mcp = (access, method, params) => send('POST', '/mcp', {
        payload: { jsonrpc: '2.0', id: method.startsWith('notifications/') ? undefined : 1, method, params }, headers: { authorization: `Bearer ${access}` },
    });
    async function tool(access, name, args) {
        const { result } = (await mcp(access, 'tools/call', { name, arguments: args })).json();
        return result.isError ? { error: result.content[0].text } : JSON.parse(result.content[0].text);
    }
    return { dir, services, send, guest, token, request, page, approve, connect, mcp, tool };
}

test('an AI tool can discover, connect, then search, read and create notes', async t => {
    const { send, guest, connect, mcp, tool } = await fixture(t);
    const denied = await send('POST', '/mcp', { payload: {} });
    assert.equal(denied.statusCode, 401);
    const metadataUrl = /resource_metadata="([^"]+)"/.exec(denied.headers['www-authenticate'])[1];
    const resource = (await send('GET', new URL(metadataUrl).pathname)).json();
    assert.equal(resource.resource, `${origin}/mcp`);
    const server = (await send('GET', '/.well-known/oauth-authorization-server')).json();
    assert.equal(server.issuer, resource.authorization_servers[0]);

    const owner = await guest();
    const { access_token } = await connect(owner);
    assert.equal((await mcp(access_token, 'initialize', { protocolVersion: '2025-06-18' })).json().result.protocolVersion, '2025-06-18');
    assert.equal((await mcp(access_token, 'notifications/initialized')).statusCode, 202);
    assert.deepEqual((await mcp(access_token, 'tools/list')).json().result.tools.map(item => item.name), ['search_notes', 'read_note', 'create_note']);

    const created = await tool(access_token, 'create_note', { title: '周报', markdown: '本周完成 **登录** 功能。' });
    assert.equal(created.url, `${origin}/note/${created.id}`);
    assert.equal((await send('GET', `/api/notes/${created.id}`, { cookie: owner.cookie })).json().title, '周报');
    assert.equal((await tool(access_token, 'search_notes', { query: '登录' })).notes[0].id, created.id);
    assert.equal((await tool(access_token, 'search_notes', {})).notes.length, 1);
    assert.equal((await tool(access_token, 'search_notes', { updated_after: '2999-01-01' })).notes.length, 0);
    assert.match((await tool(access_token, 'search_notes', { updated_after: '上周' })).error, /ISO 8601/);
    assert.equal((await tool(access_token, 'read_note', { id: created.id })).markdown, '# 周报\n\n本周完成 **登录** 功能。\n');
    assert.match((await tool(access_token, 'read_note', { id: '../media' })).error, /not found/);
    assert.equal((await mcp(access_token, 'tools/call', { name: 'delete_note', arguments: {} })).json().error.code, -32602);

    const long = await tool(access_token, 'create_note', { title: 'Long', markdown: 'x'.repeat(40_000) });
    const first = await tool(access_token, 'read_note', { id: long.id });
    const rest = await tool(access_token, 'read_note', { id: long.id, offset: first.next_offset });
    assert.equal((first.markdown + rest.markdown).trim(), `# Long\n\n${'x'.repeat(40_000)}`);
    assert.equal(rest.next_offset, undefined);

    const other = await connect(await guest());
    assert.deepEqual((await tool(other.access_token, 'search_notes', {})).notes, []);
    assert.match((await tool(other.access_token, 'read_note', { id: created.id })).error, /not found/);
});

test('nothing is granted without the user choosing Allow on the Lutra page', async t => {
    const { guest, request, page, token, approve, send } = await fixture(t);
    const owner = await guest();
    const flow = await request();
    const details = (await page('GET', flow.query, owner.cookie)).json();
    assert.equal(details.client, 'Claude Code');
    assert.equal(details.host, null);
    assert.equal(details.redirect, undefined);
    assert.equal((await page('POST', flow.query, '', { approve: true })).statusCode, 401);
    assert.equal((await page('POST', flow.query, owner.cookie, { approve: true }, { origin: 'https://other.invalid' })).statusCode, 403);
    const refused = new URL((await page('POST', flow.query, owner.cookie, {})).json().redirect).searchParams;
    assert.deepEqual([refused.get('error'), refused.get('code'), refused.get('state')], ['access_denied', null, 's1']);

    assert.equal((await page('GET', { ...flow.query, redirect_uri: 'http://localhost:9999/callback' }, owner.cookie)).statusCode, 200);
    for (const change of [
        { redirect_uri: 'http://localhost:4321/other' }, { redirect_uri: 'https://other.invalid/callback' },
        { code_challenge_method: 'plain' }, { code_challenge: '' }, { client_id: 'missing' },
    ]) assert.equal((await page('POST', { ...flow.query, ...change }, owner.cookie, { approve: true })).statusCode, 400);

    for (const uri of ['https://other.invalid/cb', 'http://other.invalid/cb', 'javascript:alert(1)', 'data:text/html,x', 'http://localhost@other.invalid/cb', 'https://claude.ai.other.invalid/cb']) {
        assert.equal((await send('POST', '/oauth/register', { payload: { redirect_uris: [uri] } })).statusCode, 400, uri);
    }
    const remote = await request('https://claude.ai/api/mcp/auth_callback');
    assert.equal((await page('GET', remote.query, owner.cookie)).json().host, 'claude.ai');
    assert.equal((await page('GET', (await request('cursor://anysphere.cursor-mcp/oauth/callback')).query, owner.cookie)).statusCode, 200);

    const grant = await approve(owner, flow);
    assert.equal((await token({ ...grant, code_verifier: 'wrong' })).json().error, 'invalid_grant');
    assert.equal((await token(grant)).json().error, 'invalid_grant', 'a code works once, even after a failed try');
    const second = await approve(owner, flow);
    assert.equal((await token(second)).statusCode, 200);
    assert.equal((await token(second)).json().error, 'invalid_grant');
});

test('the page CSP lets the AI assistant reach local Bridge and HTTPS model APIs', async t => {
    const { send } = await fixture(t);
    const csp = (await send('GET', '/')).headers['content-security-policy'];
    assert.ok(csp, 'expected a Content-Security-Policy header');
    const connectSrc = csp.split(';').map(part => part.trim()).find(part => part.startsWith('connect-src '));
    assert.ok(connectSrc, 'expected a connect-src directive');
    for (const allowed of ['https:', 'http://127.0.0.1:*', 'http://localhost:*']) {
        assert.ok(connectSrc.split(/\s+/).includes(allowed), `connect-src is missing ${allowed}: ${connectSrc}`);
    }
    assert.ok(!connectSrc.split(/\s+/).includes('http:'), 'plain HTTP to remote hosts must stay blocked');
});

test('tokens are stored as hashes, renew in parallel and stop when disconnected', async t => {
    const { dir, services, guest, connect, token, mcp, send } = await fixture(t);
    const owner = await guest();
    const first = await connect(owner);
    const db = new Database(join(dir, 'auth.db'));
    t.after(() => db.close());
    assert.ok(!JSON.stringify(db.prepare('SELECT * FROM ai_token').all()).includes(first.access_token));
    const renew = () => token({ grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: first.client_id });
    const [one, two] = await Promise.all([renew(), renew()]);
    for (const renewed of [one, two]) assert.equal((await mcp(renewed.json().access_token, 'ping')).statusCode, 200);
    assert.equal((await mcp(first.refresh_token, 'ping')).statusCode, 401);

    db.prepare("UPDATE ai_token SET expires_at = 1 WHERE kind = 'access'").run();
    assert.equal((await mcp(first.access_token, 'ping')).statusCode, 401);
    db.prepare('UPDATE ai_token SET replaced_at = 1 WHERE replaced_at IS NOT NULL').run();
    assert.equal((await renew()).json().error, 'invalid_grant');
    assert.equal(services.auth.connections.list(owner.id).length, 0, 'an old token coming back ends the connection');

    const next = await connect(owner);
    const stranger = await guest();
    const [{ id, name }] = (await send('GET', '/api/ai/connections', { cookie: owner.cookie })).json();
    assert.equal(name, 'Claude Code');
    assert.equal((await send('DELETE', `/api/ai/connections/${id}`, { cookie: stranger.cookie })).statusCode, 404);
    assert.equal((await send('DELETE', `/api/ai/connections/${id}`, { cookie: owner.cookie })).statusCode, 200);
    assert.equal((await mcp(next.access_token, 'ping')).statusCode, 401);
});

test('connections keep a temporary account, and end with account deletion', async t => {
    const { dir, services, guest, connect, mcp } = await fixture(t);
    const owner = await guest();
    const { access_token } = await connect(owner);
    const db = new Database(join(dir, 'auth.db'));
    t.after(() => db.close());
    db.prepare('DELETE FROM session').run();
    const now = Math.floor(Date.now() / 1000);
    assert.deepEqual(services.auth.purgeableAnonymousUsers(now + 1, now), []);
    services.auth.connections.cleanup();
    assert.equal((await mcp(access_token, 'ping')).statusCode, 200);
    await services.deleteUserAccount(owner.id);
    assert.equal((await mcp(access_token, 'ping')).statusCode, 401);
    assert.equal(db.prepare('SELECT count(*) AS n FROM ai_token').get().n, 0);
});

test('Markdown from an AI becomes a valid note and reads back as Markdown', () => {
    const markdown = [
        '## Plan', 'See [docs](https://example.com/a_b) at 1.5 - done, `x*y` and **bold _both_**.',
        '- one\n  - nested\n- two', '1. first\n2. second', '- [x] done\n- [ ] todo', '> quoted',
        '```js\nconst a = "\\\\.";\n```', '---', '| A | B |\n| --- | --- |\n| 1 | 2 |',
    ].join('\n\n');
    const content = markdownToNoteContent('Title', `# Title\n\n${markdown}\n\n![pic](https://example.com/p.png) [bad](javascript:alert(1)) <b>raw</b>`);
    const { schema } = BlockNoteEditor.create()._tiptapEditor;
    schema.nodeFromJSON(JSON.parse(content)).check();
    assert.ok(!content.includes('javascript:') && !content.includes('"image"'));
    const text = noteContentToMarkdown(content);
    assert.equal(text.match(/Title/g), null);
    for (const part of ['## Plan', '[docs](https://example.com/a_b) at 1.5 - done, `x*y`', '- [x] done', '> quoted', '"\\\\."', '| 1 | 2 |', '[pic](https://example.com/p.png)']) {
        assert.ok(text.includes(part), `${part}\n---\n${text}`);
    }
    const doc = new Y.Doc();
    assert.ok(seedDocument(doc, content));
    assert.match(doc.getXmlFragment('default').toString(), /tableparagraph/);
});
