import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { SqliteHandle } from "./sqlite";

const CODE_TTL = 5 * 60;
const ACCESS_TTL = 60 * 60;
const CONNECTION_TTL = 90 * 86_400;
// Several sessions of one tool share a login. A session still holding the
// previous refresh token may use it for this long after another one renewed it.
const REFRESH_REUSE_WINDOW = 86_400;
const UNUSED_CLIENT_TTL = 30 * 86_400;
const MAX_CONNECTIONS_PER_USER = 20;

export class OAuthError extends Error {
    constructor(readonly code: string, message: string, readonly status = 400) {
        super(message);
    }
}

export type AiClient = { id: string; name: string; redirectUris: string[] };
export type AiConnection = { id: string; userId: string; canEdit: boolean; canCreate: boolean; canCreateFolder: boolean; canUpload: boolean; canShare: boolean; folderId: string | null };
export type AuthorizationRequest = { client: AiClient; redirectUri: string; state?: string; challenge: string };

const REMOTE_REDIRECT_HOSTS = new Set([
    "claude.ai", "claude.com", "chatgpt.com", "vscode.dev", "insiders.vscode.dev", "cursor.com", "www.cursor.com",
]);
const UNSAFE_SCHEMES = new Set([
    "about:", "blob:", "data:", "file:", "filesystem:", "ftp:", "intent:", "javascript:", "vbscript:", "view-source:", "ws:", "wss:",
]);

function hash(secret: string) {
    return createHash("sha256").update(secret).digest("hex");
}

function newSecret() {
    return randomBytes(32).toString("base64url");
}

function now() {
    return Math.floor(Date.now() / 1000);
}

function isLoopback(url: URL) {
    return (url.protocol === "http:" || url.protocol === "https:") &&
        (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]");
}

/** Codes may only go to this computer, to an app on it, or to a known AI service. */
function parseRedirect(value: unknown): URL | null {
    if (typeof value !== "string" || value.length > 2000 || !URL.canParse(value)) return null;
    const url = new URL(value);
    if (url.hash || url.username || url.password) return null;
    if (isLoopback(url)) return url;
    if (url.protocol === "https:") return REMOTE_REDIRECT_HOSTS.has(url.hostname) && !url.port ? url : null;
    return url.protocol === "http:" || UNSAFE_SCHEMES.has(url.protocol) ? null : url;
}

function sameRedirect(registered: string, requested: URL) {
    const url = new URL(registered);
    // Local tools listen on a free port chosen at login time (RFC 8252).
    if (isLoopback(url) && isLoopback(requested)) {
        return url.protocol === requested.protocol && url.hostname === requested.hostname &&
            url.pathname === requested.pathname && url.search === requested.search;
    }
    return url.href === requested.href;
}

/** Where the answer goes: null for this computer, otherwise the service's host name. */
export function redirectHost(redirectUri: string) {
    const url = new URL(redirectUri);
    return url.protocol === "https:" && !isLoopback(url) ? url.hostname : null;
}

function cleanName(value: unknown) {
    const name = typeof value === "string" ? value.replace(/[\p{C}\p{Z}]+/gu, " ").trim() : "";
    return [...name].slice(0, 60).join("") || "AI";
}

export class AiConnections {
    constructor(private readonly storage: SqliteHandle) {
        storage.db.exec(`
            CREATE TABLE IF NOT EXISTS ai_client (
                id TEXT PRIMARY KEY NOT NULL,
                name TEXT NOT NULL,
                redirect_uris TEXT NOT NULL,
                last_used_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS ai_code (
                hash TEXT PRIMARY KEY NOT NULL,
                client_id TEXT NOT NULL REFERENCES ai_client(id) ON DELETE CASCADE,
                user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
                redirect_uri TEXT NOT NULL,
                challenge TEXT NOT NULL,
                expires_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS ai_connection (
                id TEXT PRIMARY KEY NOT NULL,
                client_id TEXT NOT NULL REFERENCES ai_client(id) ON DELETE CASCADE,
                user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
                created_at INTEGER NOT NULL,
                last_used_at INTEGER NOT NULL,
                expires_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS ai_activity (
                id INTEGER PRIMARY KEY,
                connection_id TEXT NOT NULL REFERENCES ai_connection(id) ON DELETE CASCADE,
                tool TEXT NOT NULL, ok INTEGER NOT NULL, created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS ai_activity_recent ON ai_activity(connection_id, id DESC);
            CREATE INDEX IF NOT EXISTS ai_connection_user ON ai_connection (user_id);
            CREATE TABLE IF NOT EXISTS ai_token (
                hash TEXT PRIMARY KEY NOT NULL,
                connection_id TEXT NOT NULL REFERENCES ai_connection(id) ON DELETE CASCADE,
                kind TEXT NOT NULL,
                expires_at INTEGER NOT NULL,
                replaced_at INTEGER
            );
            CREATE INDEX IF NOT EXISTS ai_token_connection ON ai_token (connection_id);
        `);
        // Connections approved before editing existed stay without it.
        if (!storage.db.prepare("PRAGMA table_info(ai_activity)").all().some(row => (row as { name: string }).name === "note_id")) {
            storage.db.exec("ALTER TABLE ai_activity ADD COLUMN note_id TEXT");
        }
        for (const table of ["ai_code", "ai_connection"]) {
            const columns = storage.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
            if (!columns.some(c => c.name === "folder_id")) storage.db.exec(`ALTER TABLE ${table} ADD COLUMN folder_id TEXT`);
            for (const column of ["can_edit", "can_create", "can_create_folder", "can_upload", "can_share"]) {
                if (!columns.some(c => c.name === column)) {
                    storage.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} INTEGER NOT NULL DEFAULT ${column === "can_create" ? 1 : 0}`);
                }
            }
        }
    }

    register(input: Record<string, unknown>): AiClient {
        const requested = Array.isArray(input.redirect_uris) ? input.redirect_uris.slice(0, 10) : [];
        const redirectUris = requested.filter((uri): uri is string => parseRedirect(uri) !== null);
        if (!redirectUris.length) throw new OAuthError("invalid_redirect_uri", "No supported redirect_uris");
        const client = { id: randomUUID(), name: cleanName(input.client_name), redirectUris };
        this.storage.db.prepare("INSERT INTO ai_client (id, name, redirect_uris, last_used_at) VALUES (?, ?, ?, ?)")
            .run(client.id, client.name, JSON.stringify(redirectUris), now());
        return client;
    }

    private client(id: unknown): AiClient | null {
        if (typeof id !== "string") return null;
        const row = this.storage.db.prepare("SELECT id, name, redirect_uris FROM ai_client WHERE id = ?")
            .get(id) as { id: string; name: string; redirect_uris: string } | undefined;
        return row ? { id: row.id, name: row.name, redirectUris: JSON.parse(row.redirect_uris) } : null;
    }

    /** Check an authorization request before showing it, and again before approving it. */
    checkRequest(query: Record<string, unknown>): AuthorizationRequest {
        const client = this.client(query.client_id);
        if (!client) throw new OAuthError("invalid_client", "Unknown client");
        const redirect = parseRedirect(query.redirect_uri);
        if (!redirect || !client.redirectUris.some(uri => sameRedirect(uri, redirect))) {
            throw new OAuthError("invalid_request", "Redirect address is not registered");
        }
        if (query.response_type !== "code") throw new OAuthError("unsupported_response_type", "Only code is supported");
        const challenge = query.code_challenge;
        if (query.code_challenge_method !== "S256" || typeof challenge !== "string" || !/^[\w-]{43}$/.test(challenge)) {
            throw new OAuthError("invalid_request", "S256 code_challenge is required");
        }
        return {
            client, challenge, redirectUri: query.redirect_uri as string,
            state: typeof query.state === "string" ? query.state : undefined,
        };
    }

    createCode(request: AuthorizationRequest, userId: string, canEdit: boolean, canCreate: boolean, canCreateFolder: boolean, canUpload: boolean, canShare: boolean, folderId: string | null) {
        const code = newSecret();
        this.storage.db.prepare(`INSERT INTO ai_code (hash, client_id, user_id, redirect_uri, challenge, expires_at, can_edit, can_create, can_create_folder, can_upload, can_share, folder_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
            .run(hash(code), request.client.id, userId, request.redirectUri, request.challenge, now() + CODE_TTL, Number(canEdit), Number(canCreate), Number(canCreateFolder), Number(canUpload), Number(canShare), folderId);
        return code;
    }

    exchangeCode(input: Record<string, unknown>) {
        const { code, client_id, redirect_uri, code_verifier } = input;
        if (!this.client(client_id)) throw new OAuthError("invalid_client", "Unknown client", 401);
        const { db } = this.storage;
        const row = typeof code === "string" ? db.prepare("DELETE FROM ai_code WHERE hash = ? RETURNING *").get(hash(code)) as
            { client_id: string; user_id: string; redirect_uri: string; challenge: string; expires_at: number; can_edit: number; can_create: number; can_create_folder: number; can_upload: number; can_share: number; folder_id: string | null } | undefined : undefined;
        if (!row || row.expires_at <= now() || row.client_id !== client_id || row.redirect_uri !== redirect_uri ||
            typeof code_verifier !== "string" || createHash("sha256").update(code_verifier).digest("base64url") !== row.challenge) {
            throw new OAuthError("invalid_grant", "Authorization code is invalid or expired");
        }
        return db.transaction(() => {
            const id = randomUUID();
            const time = now();
            db.prepare(`INSERT INTO ai_connection (id, client_id, user_id, created_at, last_used_at, expires_at, can_edit, can_create, can_create_folder, can_upload, can_share, folder_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, row.client_id, row.user_id, time, time, time + CONNECTION_TTL, row.can_edit, row.can_create, row.can_create_folder, row.can_upload, row.can_share, row.folder_id);
            db.prepare(`DELETE FROM ai_connection WHERE id IN (SELECT id FROM ai_connection WHERE user_id = ?
                ORDER BY last_used_at DESC, rowid DESC LIMIT -1 OFFSET ?)`).run(row.user_id, MAX_CONNECTIONS_PER_USER);
            return this.issueTokens(id, row.client_id);
        })();
    }

    refresh(input: Record<string, unknown>) {
        const { refresh_token, client_id } = input;
        if (!this.client(client_id)) throw new OAuthError("invalid_client", "Unknown client", 401);
        const { db } = this.storage;
        const tokenHash = hash(typeof refresh_token === "string" ? refresh_token : "");
        const tokens = db.transaction(() => {
            const row = db.prepare(`SELECT t.connection_id, t.replaced_at FROM ai_token t JOIN ai_connection c ON c.id = t.connection_id
                WHERE t.hash = ? AND t.kind = 'refresh' AND t.expires_at > ? AND c.client_id = ?`)
                .get(tokenHash, now(), client_id) as { connection_id: string; replaced_at: number | null } | undefined;
            if (!row) return null;
            if (row.replaced_at !== null && row.replaced_at + REFRESH_REUSE_WINDOW < now()) {
                // A long-replaced token coming back suggests it was stolen.
                db.prepare("DELETE FROM ai_connection WHERE id = ?").run(row.connection_id);
                return null;
            }
            db.prepare("UPDATE ai_token SET replaced_at = COALESCE(replaced_at, ?) WHERE hash = ?").run(now(), tokenHash);
            db.prepare("UPDATE ai_connection SET expires_at = ? WHERE id = ?").run(now() + CONNECTION_TTL, row.connection_id);
            return this.issueTokens(row.connection_id, client_id as string);
        })();
        if (!tokens) throw new OAuthError("invalid_grant", "Refresh token is invalid or expired");
        return tokens;
    }

    private issueTokens(connectionId: string, clientId: string) {
        const access = newSecret();
        const refresh = newSecret();
        const insert = this.storage.db.prepare("INSERT INTO ai_token (hash, connection_id, kind, expires_at) VALUES (?, ?, ?, ?)");
        insert.run(hash(access), connectionId, "access", now() + ACCESS_TTL);
        insert.run(hash(refresh), connectionId, "refresh", now() + CONNECTION_TTL);
        this.storage.db.prepare("UPDATE ai_client SET last_used_at = ? WHERE id = ?").run(now(), clientId);
        return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL, refresh_token: refresh, scope: "notes" };
    }

    authenticate(accessToken: string): AiConnection | null {
        const { db } = this.storage;
        const row = db.prepare(`SELECT c.id, c.user_id AS userId, c.last_used_at AS lastUsedAt, c.can_edit AS canEdit, c.can_create AS canCreate, c.can_create_folder AS canCreateFolder, c.can_upload AS canUpload, c.can_share AS canShare, c.folder_id AS folderId
            FROM ai_token t JOIN ai_connection c ON c.id = t.connection_id
            WHERE t.hash = ? AND t.kind = 'access' AND t.expires_at > ?`)
            .get(hash(accessToken), now()) as { id: string; userId: string; lastUsedAt: number; canEdit: number; canCreate: number; canCreateFolder: number; canUpload: number; canShare: number; folderId: string | null } | undefined;
        if (!row) return null;
        if (row.lastUsedAt < now() - 60) db.prepare("UPDATE ai_connection SET last_used_at = ? WHERE id = ?").run(now(), row.id);
        return { id: row.id, userId: row.userId, canEdit: row.canEdit === 1, canCreate: row.canCreate === 1, canCreateFolder: row.canCreateFolder === 1, canUpload: row.canUpload === 1, canShare: row.canShare === 1, folderId: row.folderId };
    }

    revokeToken(token: string) {
        this.storage.db.prepare("DELETE FROM ai_connection WHERE id = (SELECT connection_id FROM ai_token WHERE hash = ?)").run(hash(token));
    }

    recordActivity(id: string, tool: string, ok: boolean, noteId?: string) {
        const { db } = this.storage;
        db.transaction(() => {
            db.prepare("INSERT INTO ai_activity(connection_id, tool, ok, created_at, note_id) SELECT id, ?, ?, ?, ? FROM ai_connection WHERE id = ?")
                .run(tool, Number(ok), now(), noteId ?? null, id);
            db.prepare(`DELETE FROM ai_activity WHERE connection_id = ? AND id <= (
                SELECT id FROM ai_activity WHERE connection_id = ? ORDER BY id DESC LIMIT 1 OFFSET 10)`).run(id, id);
        })();
    }

    list(userId: string) {
        const rows = this.storage.db.prepare(`SELECT c.id, a.name, c.created_at AS createdAt, c.last_used_at AS lastUsedAt, c.can_edit AS canEdit, c.can_create AS canCreate, c.can_create_folder AS canCreateFolder, c.can_upload AS canUpload, c.can_share AS canShare, c.folder_id AS folderId
            FROM ai_connection c JOIN ai_client a ON a.id = c.client_id
            WHERE c.user_id = ? AND c.expires_at > ? ORDER BY c.created_at DESC, c.rowid DESC`).all(userId, now()) as
            { id: string; name: string; createdAt: number; lastUsedAt: number; canEdit: number; canCreate: number; canCreateFolder: number; canUpload: number; canShare: number; folderId: string | null }[];
        const recent = this.storage.db.prepare("SELECT tool, ok, note_id AS noteId, created_at AS at FROM ai_activity WHERE connection_id = ? ORDER BY id DESC LIMIT 10");
        return rows.map(row => {
            const activity = recent.all(row.id) as { tool: string; ok: number; at: number }[];
            return {
                ...row, canEdit: row.canEdit === 1, canCreate: row.canCreate === 1, canCreateFolder: row.canCreateFolder === 1, canUpload: row.canUpload === 1, canShare: row.canShare === 1,
                activity: activity.map(entry => ({ ...entry, ok: entry.ok === 1 })),
            };
        });
    }

    setPermissions(userId: string, id: string, flags: { canEdit?: boolean; canCreate?: boolean; canCreateFolder?: boolean; canUpload?: boolean; canShare?: boolean }) {
        const flag = (value?: boolean) => value === undefined ? null : Number(value);
        return this.storage.db.prepare(`UPDATE ai_connection SET can_edit = COALESCE(?, can_edit), can_create = COALESCE(?, can_create),
            can_create_folder = CASE WHEN folder_id IS NULL THEN COALESCE(?, can_create_folder) ELSE 0 END, can_upload = COALESCE(?, can_upload), can_share = COALESCE(?, can_share) WHERE id = ? AND user_id = ? AND expires_at > ?`)
            .run(flag(flags.canEdit), flag(flags.canCreate), flag(flags.canCreateFolder), flag(flags.canUpload), flag(flags.canShare), id, userId, now()).changes > 0;
    }

    disconnect(userId: string, id: string) {
        return this.storage.db.prepare("DELETE FROM ai_connection WHERE id = ? AND user_id = ?").run(id, userId).changes > 0;
    }

    disconnectAll(userId: string) {
        this.storage.db.prepare("DELETE FROM ai_code WHERE user_id = ?").run(userId);
        this.storage.db.prepare("DELETE FROM ai_connection WHERE user_id = ?").run(userId);
    }

    cleanup() {
        const { db } = this.storage;
        const time = now();
        db.prepare("DELETE FROM ai_code WHERE expires_at <= ?").run(time);
        db.prepare("DELETE FROM ai_token WHERE expires_at <= ?").run(time);
        db.prepare("DELETE FROM ai_connection WHERE expires_at <= ?").run(time);
        db.prepare(`DELETE FROM ai_client WHERE last_used_at <= ?
            AND NOT EXISTS (SELECT 1 FROM ai_connection WHERE client_id = ai_client.id)`).run(time - UNUSED_CLIENT_TTL);
    }
}
