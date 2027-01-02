import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BlockNoteEditor } from '@blocknote/core';
import Database from 'better-sqlite3';
import sharp from 'sharp';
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
    async function approve(user, flow, canEdit = false, permissions = {}) {
        const { redirect } = (await page('POST', flow.query, user.cookie, { approve: true, canEdit, ...permissions })).json();
        return { grant_type: 'authorization_code', code: new URL(redirect).searchParams.get('code'), client_id: flow.client.client_id, redirect_uri: flow.query.redirect_uri, code_verifier: flow.verifier };
    }
    async function connect(user, canEdit = false) {
        const flow = await request();
        return { ...(await token(await approve(user, flow, canEdit))).json(), client_id: flow.client.client_id };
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
    assert.deepEqual((await mcp(access_token, 'tools/list')).json().result.tools.map(item => item.name), ['list_folders', 'list_notes', 'search_notes', 'read_note', 'create_note', 'list_artifacts', 'get_artifact', 'create_artifact']);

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

test('an AI tool allowed to edit changes only the passages it touches', async t => {
    const { dir, send, guest, connect, mcp, tool } = await fixture(t);
    const owner = await guest();
    const limited = await connect(owner);
    const { access_token } = await connect(owner, true);
    assert.deepEqual((await mcp(access_token, 'tools/list')).json().result.tools.map(item => item.name), ['list_folders', 'list_notes', 'search_notes', 'read_note', 'create_note', 'list_artifacts', 'get_artifact', 'create_artifact', 'update_artifact', 'update_note']);
    assert.equal((await mcp(limited.access_token, 'tools/call', { name: 'update_note', arguments: {} })).json().error.code, -32602);

    const block = (id, inner) => ({ type: 'blockContainer', attrs: { id }, content: [inner] });
    const content = JSON.stringify({ type: 'doc', content: [{ type: 'blockGroup', content: [
        block('a', { type: 'paragraph', attrs: { textColor: 'red' }, content: [{ type: 'text', text: 'Keep me' }] }),
        block('b', { type: 'image', attrs: { url: '/api/media/abc/file', caption: 'River' } }),
        block('c', { type: 'paragraph', content: [{ type: 'text', text: 'Meeting on Monday' }] }),
        block('d', { type: 'checkListItem', attrs: { checked: false }, content: [{ type: 'text', text: 'Book room' }] }),
        block('e', { type: 'checkListItem', attrs: { checked: false }, content: [{ type: 'text', text: 'Send notes' }] }),
    ] }] });
    await send('POST', '/api/notes', { cookie: owner.cookie, payload: { id: 'n1', title: 'Minutes', content } });
    const stored = async () => JSON.parse((await send('GET', '/api/notes/n1', { cookie: owner.cookie })).json().content).content[0].content;

    const first = await tool(access_token, 'read_note', { id: `${origin}/note/n1` });
    const updated = await tool(access_token, 'update_note', { id: 'n1', revision: first.revision, title: 'Team minutes', edits: [
        { old_text: 'Monday', new_text: 'Tuesday' },
        { old_text: '- [ ] Book room', new_text: '- [x] Book room' },
    ] });
    assert.equal(updated.changed, true);
    const history = (await send('GET', '/api/ai/connections', { cookie: owner.cookie })).json();
    assert.equal(history.find(connection => connection.canEdit).activity[0].noteId, 'n1');
    const blocks = await stored();
    assert.deepEqual(blocks.map(b => b.attrs.id).filter(id => ['a', 'b', 'e'].includes(id)), ['a', 'b', 'e']);
    assert.equal(blocks[0].content[0].attrs.textColor, 'red');
    assert.equal(blocks[3].content[0].attrs.checked, true);

    const second = await tool(access_token, 'read_note', { id: 'n1' });
    assert.equal(second.revision, updated.revision);
    assert.match(second.markdown, /^# Team minutes\n\nKeep me\n\n!\[River\]\(\/api\/media\/abc\/file\)\n\n\*River\*\n\nMeeting on Tuesday\n\n- \[x\] Book room\n- \[ \] Send notes\n$/);
    assert.match((await tool(access_token, 'update_note', { id: 'n1', revision: first.revision, append: 'x' })).error, /changed/);
    assert.match((await tool(access_token, 'update_note', { id: 'n1', revision: second.revision, edits: [{ old_text: 'nope', new_text: '' }] })).error, /not found/);

    const appended = await tool(access_token, 'update_note', { id: 'n1', revision: second.revision, append: '## Next\n\nDone.' });
    const third = await tool(access_token, 'read_note', { id: 'n1' });
    assert.match(third.markdown, /Send notes\n\n## Next\n\nDone\.\n$/);
    assert.equal(third.revision, appended.revision);

    await tool(access_token, 'update_note', { id: 'n1', revision: third.revision, markdown: '# Team minutes\n\n![River](/api/media/abc/file)\n\n*River*\n\nRewritten ![x](https://example.com/x.png)' });
    const rewritten = await stored();
    assert.deepEqual(rewritten.map(b => b.content[0].type), ['image', 'paragraph']);
    assert.equal(rewritten[0].content[0].attrs.caption, 'River');

    const db = new Database(join(dir, 'users', `${owner.id}.db`));
    t.after(() => db.close());
    assert.ok(db.prepare("SELECT count(*) AS n FROM note_versions WHERE note_id = 'n1' AND kind = 'backup'").get().n >= 1);

    const stranger = await guest();
    const other = await connect(stranger, true);
    assert.match((await tool(other.access_token, 'update_note', { id: 'n1', revision: 'x', append: 'y' })).error, /not found/);

    await send('POST', '/api/notes', { cookie: owner.cookie, payload: { id: 'n2', title: 'Empty', content: '' } });
    const empty = await tool(access_token, 'read_note', { id: 'n2' });
    const filled = await tool(access_token, 'update_note', { id: 'n2', revision: empty.revision, append: '1. one\n2. two\n3. three' });
    const listed = await tool(access_token, 'update_note', { id: 'n2', revision: filled.revision, edits: [{ old_text: '# Empty\n\n1. one\n', new_text: '# Steps\n\n' }] });
    const steps = await tool(access_token, 'read_note', { id: 'n2' });
    assert.equal(steps.markdown, '# Steps\n\n1. two\n2. three\n');
    const cleared = await tool(access_token, 'update_note', { id: 'n2', revision: listed.revision, markdown: '' });
    assert.equal((await tool(access_token, 'read_note', { id: 'n2' })).markdown, '# Steps\n');
    assert.equal((await tool(access_token, 'update_note', { id: 'n2', revision: cleared.revision, prepend: 'Again' })).changed, true);

    const list = (await send('GET', '/api/ai/connections', { cookie: owner.cookie })).json();
    const target = list.find(item => !item.canEdit);
    const patch = (cookie, canEdit) => send('PATCH', `/api/ai/connections/${target.id}`, { cookie, payload: { canEdit } });
    assert.equal((await patch(stranger.cookie, true)).statusCode, 404);
    assert.equal((await patch(owner.cookie, true)).statusCode, 200);
    assert.equal((await mcp(limited.access_token, 'tools/list')).json().result.tools.at(-1).name, 'update_note');
    assert.equal((await send('GET', '/api/ai/endpoint', { cookie: owner.cookie })).json().url, `${origin}/mcp`);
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

test('AI tools can find and file notes by folder', async t => {
    const { send, guest, connect, tool } = await fixture(t);
    const owner = await guest();
    await send('POST', '/api/folders', { cookie: owner.cookie, payload: { id: 'f1', name: 'Work' } });
    const { access_token } = await connect(owner, true);
    const filed = await tool(access_token, 'create_note', { title: 'Plan', markdown: 'Ship it', folder: 'work' });
    assert.equal(filed.folder, 'Work');
    await tool(access_token, 'create_note', { title: 'Loose', markdown: 'Ship later' });
    const list = await tool(access_token, 'list_folders', {});
    assert.deepEqual(list.folders.map(f => [f.name, f.notes]), [['Work', 1]]);
    assert.equal(list.uncategorized_notes, 1);
    assert.deepEqual((await tool(access_token, 'search_notes', { query: 'Ship', folder: 'f1' })).notes.map(n => n.title), ['Plan']);
    assert.deepEqual((await tool(access_token, 'search_notes', { folder: 'none' })).notes.map(n => n.title), ['Loose']);
    assert.match((await tool(access_token, 'search_notes', { folder: 'Missing' })).error, /Folder not found/);
    const read = await tool(access_token, 'read_note', { id: filed.id });
    assert.equal(read.folder, 'Work');
    assert.match((await tool(access_token, 'update_note', { id: filed.id, revision: 'stale', folder: 'none' })).error, /changed/);
    const moved = await tool(access_token, 'update_note', { id: filed.id, revision: read.revision, folder: 'none' });
    assert.equal(moved.folder, null);
    assert.equal(moved.changed, true);
    const both = await tool(access_token, 'update_note', { id: filed.id, revision: moved.revision, folder: 'Work', append: 'Done' });
    assert.equal(both.folder, 'Work');
});

test('connection permissions and folder pagination apply on every MCP request', async t => {
    const { send, guest, connect, mcp, tool } = await fixture(t);
    const owner = await guest();
    const { access_token: access } = await connect(owner);
    const [{ id }] = (await send('GET', '/api/ai/connections', { cookie: owner.cookie })).json();
    const change = async payload => assert.equal((await send('PATCH', '/api/ai/connections/' + id, { cookie: owner.cookie, payload })).statusCode, 200);
    const denied = async name => assert.equal((await mcp(access, 'tools/call', { name, arguments: {} })).json().error.code, -32602);
    await denied('create_folder');
    await change({ canCreateFolder: true });
    const folder = (await tool(access, 'create_folder', { name: '资料' })).id;
    assert.ok(folder);
    const ids = [];
    for (const title of ['甲', '乙', '丙']) ids.push((await tool(access, 'create_note', { folder, title, markdown: '正文' })).id);
    const first = await tool(access, 'list_notes', { folder, limit: 2 });
    assert.ok(first.next_cursor);
    const last = await tool(access, 'list_notes', { folder, limit: 2, cursor: first.next_cursor });
    assert.equal(last.next_cursor, null);
    assert.deepEqual([...first.notes, ...last.notes].map(n => n.id).sort(), ids.sort());
    await change({ canCreate: false, canCreateFolder: false });
    await denied('create_note');
    await denied('create_folder');
    assert.ok(!(await mcp(access, 'tools/list')).json().result.tools.some(item => item.name.startsWith('create_')));
});

test('OAuth can start read-only or allow folder creation independently', async t => {
    const { guest, request, approve, token, mcp } = await fixture(t);
    const user = await guest();
    for (const canCreateFolder of [false, true]) {
        const grant = await approve(user, await request(), false, { canCreate: false, canCreateFolder });
        const { access_token } = (await token(grant)).json();
        const { tools } = (await mcp(access_token, 'tools/list')).json().result;
        assert.equal(tools.some(tool => tool.name === 'create_note'), false);
        assert.equal(tools.some(tool => tool.name === 'create_folder'), canCreateFolder);
    }
});

test('recent MCP activity is bounded and excludes note data', async t => {
    const { guest, send, connect, tool } = await fixture(t);
    const user = await guest();
    const { access_token } = await connect(user);
    for (let i = 0; i < 11; i++) await tool(access_token, 'search_notes', { query: 'private phrase' });
    await tool(access_token, 'read_note', { id: 'missing' });
    const [connection] = (await send('GET', '/api/ai/connections', { cookie: user.cookie })).json();
    assert.equal(connection.activity.length, 10);
    assert.equal(connection.activity[0].tool, 'read_note');
    assert.equal(connection.activity[0].ok, false);
    assert.equal(connection.activity[1].ok, true);
    assert.doesNotMatch(JSON.stringify(connection.activity), /private phrase|missing/);
});

test('HTML notes preserve source and require a fresh revision on replacement', async t => {
    const { guest, connect, tool } = await fixture(t);
    const { access_token } = await connect(await guest(), true);
    const html = '<h1>例子</h1>\n<pre>```</pre>';
    const { id } = await tool(access_token, 'create_note', { title: 'HTML', html });
    const note = await tool(access_token, 'read_note', { id });
    assert.ok(note.markdown.includes(html));
    const change = { id, revision: note.revision, html: '<p>新版本</p>' };
    assert.equal((await tool(access_token, 'update_note', change)).changed, true);
    assert.match((await tool(access_token, 'read_note', { id })).markdown, /<p>新版本<\/p>/);
    assert.match((await tool(access_token, 'update_note', change)).error, /changed/);
    assert.ok((await tool(access_token, 'create_note', { title: 'HTML', markdown: 'a', html })).error);
});

test('image uploads require consent and embed private media in new notes', async t => {
    const { guest, request, approve, token, mcp, tool, send } = await fixture(t);
    const user = await guest();
    const grant = await approve(user, await request(), true, { canUpload: true });
    const { access_token } = (await token(grant)).json();
    const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: 'teal' } }).png().toBuffer();
    const image = await tool(access_token, 'upload_image', { base64: png.toString('base64') });
    assert.equal((await send('GET', image.url, { cookie: user.cookie })).statusCode, 200);
    const note = await tool(access_token, 'create_note', { title: 'Photo', markdown: '![Photo](' + image.url + ')' });
    const first = await tool(access_token, 'read_note', { id: note.id });
    assert.ok(first.markdown.includes(image.url));
    const example = await tool(access_token, 'create_note', { title: 'Example', html: '<code>/api/media/00000000-0000-0000-0000-000000000000/file</code>' });
    assert.ok(example.id);
    const target = await tool(access_token, 'create_note', { title: 'Append', markdown: 'Text' });
    const { revision } = await tool(access_token, 'read_note', { id: target.id });
    await tool(access_token, 'update_note', { id: target.id, revision, append: image.markdown });
    assert.ok((await tool(access_token, 'read_note', { id: target.id })).markdown.includes(image.url));
    const [connection] = (await send('GET', '/api/ai/connections', { cookie: user.cookie })).json();
    await send('PATCH', '/api/ai/connections/' + connection.id, { cookie: user.cookie, payload: { canUpload: false } });
    assert.equal((await mcp(access_token, 'tools/call', { name: 'upload_image', arguments: {} })).json().error.code, -32602);
});

test('folder-only consent limits discovery, reads, edits, moves and new notes', async t => {
    const { guest, request, approve, token, send, connect, tool, mcp } = await fixture(t);
    const user = await guest();
    const owner = (await connect(user)).access_token;
    await send('POST', '/api/folders', { cookie: user.cookie, payload: { id: 'selected', name: 'Selected' } });
    const outside = await tool(owner, 'create_note', { title: 'outside', markdown: 'secret' });
    const { revision } = await tool(owner, 'read_note', outside);
    const grant = await approve(user, await request(), true, { folderId: 'selected', canCreateFolder: true, canShare: true });
    const access = (await token(grant)).json().access_token;
    assert.ok((await tool(access, 'read_note', outside)).error);
    assert.ok((await tool(access, 'create_share_link', { id: outside.id })).error);
    const work = await tool(owner, 'create_artifact', { title: 'private', html: '<p>test</p>' });
    assert.ok((await tool(access, 'get_artifact', { id: work.id })).error);
    assert.deepEqual((await tool(access, 'list_artifacts', {})).artifacts, []);
    assert.ok((await tool(access, 'update_note', { id: outside.id, revision, append: 'no' })).error);
    assert.equal((await tool(access, 'list_folders', {})).uncategorized_notes, 0);
    assert.equal((await tool(access, 'search_notes', { query: 'secret' })).notes.length, 0);
    const inside = await tool(access, 'create_note', { title: 'inside', markdown: 'ok' });
    assert.equal(inside.folder, 'Selected');
    assert.deepEqual((await tool(access, 'list_notes', {})).notes.map(n => n.id), [inside.id]);
    const note = await tool(access, 'read_note', inside);
    assert.ok((await tool(access, 'update_note', { id: inside.id, revision: note.revision, folder: 'none' })).error);
    assert.ok(!(await mcp(access, 'tools/list')).json().result.tools.some(item => item.name === 'create_folder'));
    await send('DELETE', '/api/folders/selected', { cookie: user.cookie });
    assert.ok((await tool(access, 'list_notes', {})).error);
});

test('folder search applies its scope before the result limit', async t => {
    const { dir, guest, connect, send, tool } = await fixture(t);
    const user = await guest();
    await send('POST', '/api/folders', { cookie: user.cookie, payload: { id: 'research', name: 'Research' } });
    const { access_token } = await connect(user);
    const db = new Database(join(dir, 'users', user.id + '.db'));
    try {
        const insert = db.prepare('INSERT INTO notes(id, title, folder_id, updated_at) VALUES (?, ?, ?, ?)');
        for (let i = 0; i < 101; i++) insert.run('outside' + i, '资料', null, 100 + i);
        insert.run('inside', '资料', 'research', 1);
    } finally {
        db.close();
    }
    const result = await tool(access_token, 'search_notes', { query: '资料', folder: 'research' });
    assert.deepEqual(result.notes.map(note => note.id), ['inside']);
});

test('Markdown artifacts preserve nested fences and can be replaced with a React component', async t => {
    const { guest, connect, tool, send } = await fixture(t);
    const user = await guest();
    const { access_token: access } = await connect(user, true);
    const source = '# Demo\n\n```mermaid\ngraph LR\nA-->B\n```';
    const work = await tool(access, 'create_artifact', { title: 'Demo', source, format: 'md' });
    const first = await tool(access, 'get_artifact', { id: work.id });
    assert.equal(first.source, source);
    assert.equal(first.format, 'md');
    const listed = async () => (await send('GET', '/api/notes/list', { cookie: user.cookie })).json().find(n => n.id === work.id);
    assert.equal((await listed()).artifact_format, 'md');
    const jsx = 'export default function Demo() { return <h1>Hello</h1> }';
    await tool(access, 'update_artifact', { id: work.id, revision: first.revision, format: 'jsx', source: jsx });
    const second = await tool(access, 'get_artifact', { id: work.id });
    assert.equal(second.source, jsx);
    assert.equal(second.format, 'jsx');
    assert.equal((await listed()).artifact_format, 'jsx');
    assert.equal((await listed()).content, undefined);
});

test('artifact URLs, listing, revisions and history', async t => {
    const { guest, connect, tool, send } = await fixture(t);
    const user = await guest();
    const { access_token: access } = await connect(user, true);
    const ordinary = await tool(access, 'create_note', { title: 'Plan', markdown: 'keep' });
    const html = '<h1>Spring</h1>';
    const work = await tool(access, 'create_artifact', { title: 'Gallery', html });
    assert.equal(work.url, origin + '/artifact/' + work.id);
    const first = await tool(access, 'get_artifact', { id: work.url });
    assert.equal(first.html, html);
    assert.ok((await tool(access, 'get_artifact', { id: ordinary.id })).error);
    const update = { id: work.id, revision: first.revision, html: '<h1>Summer</h1>' };
    assert.equal((await tool(access, 'update_artifact', update)).url, work.url);
    assert.match((await tool(access, 'update_artifact', update)).error, /changed/);
    assert.deepEqual((await tool(access, 'list_artifacts', {})).artifacts.map(x => x.id), [work.id]);
    const search = await tool(access, 'search_notes', { query: 'Gallery' });
    assert.equal(search.notes[0].url, work.url);
    assert.equal(search.notes[0].preview, '');
    const path = '/api/notes/' + work.id + '/history';
    const backup = (await send('GET', path, { cookie: user.cookie })).json().find(x => x.kind === 'backup');
    assert.equal((await send('POST', path + '/restore', { cookie: user.cookie, payload: { version_id: backup.id } })).statusCode, 200);
    assert.equal((await tool(access, 'get_artifact', { id: work.id })).html, html);
});

test('sharing requires consent and only manages links on the selected document', async t => {
    const { guest, request, approve, token, send, tool, mcp, connect } = await fixture(t);
    const user = await guest();
    const { access_token: basic } = await connect(user);
    const work = await tool(basic, 'create_artifact', { title: 'Page', html: '<p>Hello</p>' });
    const other = await tool(basic, 'create_note', { title: 'Other', markdown: 'Body' });
    const args = { id: work.id };
    const call = { name: 'create_share_link', arguments: args };
    assert.ok((await mcp(basic, 'tools/call', call)).json().error);
    const { access_token: access } = (await token(await approve(user, await request(), false, { canShare: true }))).json();
    const link = await tool(access, call.name, args);
    assert.equal(link.permission, 'view');
    assert.ok(link.expires_at);
    assert.equal((await tool(access, 'list_share_links', args)).links[0].url, link.url);
    const change = { ...args, link_id: link.link_id, permission: 'comment', expires_in: 3600 };
    assert.ok((await tool(access, 'update_share_link', { ...change, id: other.id })).error);
    assert.equal((await tool(access, 'update_share_link', change)).permission, 'comment');
    assert.ok((await tool(access, 'revoke_share_link', { ...args, link_id: link.link_id })).revoked);
    assert.deepEqual((await tool(access, 'list_share_links', args)).links, []);
    const list = (await send('GET', '/api/ai/connections', { cookie: user.cookie })).json();
    await send('PATCH', '/api/ai/connections/' + list.find(c => c.canShare).id, { cookie: user.cookie, payload: { canShare: false } });
    assert.ok((await mcp(access, 'tools/call', call)).json().error);
});
