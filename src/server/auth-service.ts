import { contactEmail, guestDomain, validAccountEmail, validDisplayName } from "../lib/account-profile";
import { AiConnections } from "./ai-connections";
import { Collaboration } from "./collaboration";
import { randomInt } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { pinyin } from "pinyin-pro";
import { betterAuth } from "better-auth";
import { anonymous } from "better-auth/plugins";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { consumeRegistrationCode, mailConfigured, sendAccountEmail, sendRegistrationCode } from "./registration-email";
import { detectLanguage, translate } from "../i18n/translate";
import { passkey } from "@better-auth/passkey";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import * as schema from "./auth-schema";
import { openSqlite, type SqliteHandle } from "./sqlite";
import { HttpError } from "./http-error";
import { authBaseUrl, betterAuthSecret, passkeyRpId, publicOrigin, trustedOrigins } from "./config";

export type AccessLevel = "view" | "comment" | "edit";
export type SharePermission = AccessLevel | "collab";

export function isAccessLevel(value: unknown): value is AccessLevel {
    return value === "view" || value === "comment" || value === "edit";
}

const ACCESS_RANK: Record<string, number> = { view: 1, comment: 2, edit: 3 };
export function higherAccess(a: string | null | undefined, b: string | null | undefined): AccessLevel {
    const best = (ACCESS_RANK[a ?? ""] ?? 0) >= (ACCESS_RANK[b ?? ""] ?? 0) ? a : b;
    return isAccessLevel(best) ? best : "view";
}

const ACCESS_ORDER = `CASE permission WHEN 'edit' THEN 0 WHEN 'comment' THEN 1 ELSE 2 END`;
const ACCESS_LEVELS = `('view', 'comment', 'edit')`;
export const folderShareKey = (folderId: string) => `folder:${folderId}`;

const PUBLIC_USERNAME_PATTERN = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;
const PUBLIC_USERNAME_MAX_LENGTH = 30;
const PUBLIC_USERNAME_RESERVED = new Set([
    "www", "api", "auth", "app", "admin", "mail", "smtp", "ftp", "ns1", "ns2", "cdn", "static",
]);

function publicUsernameSlug(value: string | null | undefined): string {
    const raw = value || "";
    const latin = /\p{Script=Han}/u.test(raw) ? pinyin(raw, { toneType: "none", type: "array", nonZh: "consecutive", v: true }).join("-") : raw;
    return latin
        .normalize("NFKD")
        .toLowerCase()
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, PUBLIC_USERNAME_MAX_LENGTH)
        .replace(/-+$/g, "");
}

export interface AuthServiceOptions {
    onAnonymousLink?: (anonymousUserId: string, targetUserId: string) => void | Promise<void>;
}

export function normalizeSharePermission(value: string | null | undefined): SharePermission {
    return isAccessLevel(value) || value === "collab" ? value : "view";
}

export interface ShareRow {
    id: string;
    note_id: string;
    owner_id: string;
    shared_with_id: string | null;
    shared_with_email: string | null;
    permission: string;
    token: string | null;
    source_token?: string | null;
    created_at: number;
    shared_with_name?: string | null;
    shared_with_image?: string | null;
    expires_at?: number | null;
    folder_id?: string | null;
    joined_via_link?: number;
}

export class AuthService {
    private readonly googleDefaults = new AsyncLocalStorage<{ name?: string; image?: string }>();
    private readonly handle_: SqliteHandle;
    readonly connections: AiConnections;
    readonly collaboration: Collaboration;
    private authInstance: { handler: (request: Request) => Promise<Response> } | null = null;
    private readonly onAnonymousLink?: AuthServiceOptions["onAnonymousLink"];

    constructor(dbPath: string, options: AuthServiceOptions = {}) {
        this.handle_ = openSqlite(dbPath);
        this.onAnonymousLink = options.onAnonymousLink;
        const sql = this.handle_.sql;
        sql.exec(`
            CREATE TABLE IF NOT EXISTS "user" (
                "id" TEXT PRIMARY KEY NOT NULL,
                "name" TEXT NOT NULL,
                "email" TEXT NOT NULL UNIQUE,
                "email_verified" INTEGER NOT NULL DEFAULT 0,
                "image" TEXT,
                "created_at" INTEGER NOT NULL,
                "updated_at" INTEGER NOT NULL,
                "is_anonymous" INTEGER DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS "session" (
                "id" TEXT PRIMARY KEY NOT NULL,
                "expires_at" INTEGER NOT NULL,
                "token" TEXT NOT NULL UNIQUE,
                "ip_address" TEXT,
                "user_agent" TEXT,
                "user_id" TEXT NOT NULL REFERENCES "user"("id"),
                "created_at" INTEGER NOT NULL,
                "updated_at" INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS "account" (
                "id" TEXT PRIMARY KEY NOT NULL,
                "account_id" TEXT NOT NULL,
                "provider_id" TEXT NOT NULL,
                "user_id" TEXT NOT NULL REFERENCES "user"("id"),
                "access_token" TEXT,
                "refresh_token" TEXT,
                "id_token" TEXT,
                "access_token_expires_at" INTEGER,
                "refresh_token_expires_at" INTEGER,
                "scope" TEXT,
                "password" TEXT,
                "created_at" INTEGER NOT NULL,
                "updated_at" INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS "verification" (
                "id" TEXT PRIMARY KEY NOT NULL,
                "identifier" TEXT NOT NULL,
                "value" TEXT NOT NULL,
                "expires_at" INTEGER NOT NULL,
                "created_at" INTEGER,
                "updated_at" INTEGER
            );
            CREATE TABLE IF NOT EXISTS registration_code (
                email TEXT PRIMARY KEY, digest TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS registration_expiry ON registration_code(expires_at);
            CREATE TABLE IF NOT EXISTS "passkey" (
                "id" TEXT PRIMARY KEY NOT NULL,
                "name" TEXT,
                "public_key" TEXT NOT NULL,
                "user_id" TEXT NOT NULL REFERENCES "user"("id"),
                "credential_id" TEXT NOT NULL,
                "counter" INTEGER NOT NULL,
                "device_type" TEXT NOT NULL,
                "backed_up" INTEGER NOT NULL,
                "transports" TEXT,
                "created_at" INTEGER,
                "aaguid" TEXT
            );
            CREATE TABLE IF NOT EXISTS "share" (
                "id" TEXT PRIMARY KEY NOT NULL,
                "note_id" TEXT NOT NULL,
                "owner_id" TEXT NOT NULL REFERENCES "user"("id"),
                "shared_with_id" TEXT REFERENCES "user"("id"),
                "shared_with_email" TEXT,
                "permission" TEXT NOT NULL DEFAULT 'view',
                "token" TEXT UNIQUE,
                "source_token" TEXT,
                "created_at" INTEGER NOT NULL DEFAULT (unixepoch()),
                "expires_at" INTEGER
            );
            CREATE INDEX IF NOT EXISTS share_owner_note ON "share" (owner_id, note_id);
            CREATE TABLE IF NOT EXISTS "profile" (
                "user_id" TEXT PRIMARY KEY NOT NULL REFERENCES "user"("id"),
                "username" TEXT UNIQUE,
                "page_title" TEXT NOT NULL DEFAULT 'My Notes',
                "page_description" TEXT NOT NULL DEFAULT '',
                "font" TEXT NOT NULL DEFAULT 'serif',
                "color_mode" TEXT NOT NULL DEFAULT 'light',
                "updated_at" INTEGER NOT NULL DEFAULT (unixepoch())
            );
        `);
        const migrateSafe = (statement: string) => {
            try {
                sql.exec(statement);
            } catch (e: any) {
                if (!e?.message?.includes("duplicate column")) throw e;
            }
        };
        migrateSafe(`ALTER TABLE "profile" ADD COLUMN "font" TEXT NOT NULL DEFAULT 'serif'`);
        migrateSafe(`ALTER TABLE "profile" ADD COLUMN "color_mode" TEXT NOT NULL DEFAULT 'light'`);
        migrateSafe(`ALTER TABLE "share" ADD COLUMN "source_token" TEXT`);
        migrateSafe(`ALTER TABLE "share" ADD COLUMN opens INTEGER NOT NULL DEFAULT 0`);
        migrateSafe(`ALTER TABLE "share" ADD COLUMN "folder_id" TEXT`);
        migrateSafe(`ALTER TABLE "share" ADD COLUMN "unread" INTEGER NOT NULL DEFAULT 0`);
        this.connections = new AiConnections(this.handle_);
        this.collaboration = new Collaboration(this.handle_);
    }

    private v(key: string): string | undefined {
        return process.env[key];
    }

    private async getAuth() {
        if (this.authInstance) return this.authInstance;

        const socialProviders: Record<string, any> = {};
        if (this.v("GOOGLE_CLIENT_ID") && this.v("GOOGLE_CLIENT_SECRET")) {
            socialProviders.google = {
                clientId: this.v("GOOGLE_CLIENT_ID"),
                clientSecret: this.v("GOOGLE_CLIENT_SECRET"),
                mapProfileToUser: (profile: { name?: string; given_name?: string; picture?: string }) => {
                    const name = profile.name?.trim() || profile.given_name?.trim() || "";
                    const image = profile.picture?.startsWith("https://") ? profile.picture : undefined;
                    const defaults = this.googleDefaults.getStore();
                    if (defaults) Object.assign(defaults, { name, image });
                    return { name, image };
                },
            };
        }
        if (this.v("GITHUB_CLIENT_ID") && this.v("GITHUB_CLIENT_SECRET")) {
            socialProviders.github = {
                clientId: this.v("GITHUB_CLIENT_ID"),
                clientSecret: this.v("GITHUB_CLIENT_SECRET"),
            };
        }
        const linkHandler = this.onAnonymousLink;
        const anonymousPlugin = anonymous({
            emailDomainName: guestDomain,
            generateName: () => {
                const names = ["Otter", "Maple", "Cedar", "Willow", "Finch", "Sage", "Robin", "Pine"];
                return `${names[randomInt(names.length)]} ${randomInt(1000, 10000)}`;
            },
            disableDeleteAnonymousUser: Boolean(linkHandler),
            ...(linkHandler ? {
                onLinkAccount: async (ctx: any) => {
                    const anonymousUser = ctx?.anonymousUser?.user;
                    const targetUser = ctx?.newUser?.user;
                    if (!anonymousUser?.isAnonymous || !targetUser || targetUser.isAnonymous) return;
                    if (!anonymousUser.id || !targetUser.id || anonymousUser.id === targetUser.id) return;
                    await linkHandler(anonymousUser.id, targetUser.id);
                },
            } : {}),
        });
        this.authInstance = betterAuth({
            database: drizzleAdapter(this.handle_.orm, { provider: "sqlite", schema }),
            plugins: [
                anonymousPlugin,
                passkey({ rpName: "Lutra", rpID: passkeyRpId() }),
            ],
            socialProviders,
            logger: {
                log(level, message) {
                    if (level !== "error" || ["Invalid password", "User not found", "Credential account not found"].includes(message)) return;
                    console.error("[auth] request failed");
                },
            },
            emailAndPassword: {
                enabled: true, minPasswordLength: 8, maxPasswordLength: 128,
                resetPasswordTokenExpiresIn: 900,
                revokeSessionsOnPasswordReset: true,
                sendResetPassword: async ({ user, token }, request) => {
                    if (!user.emailVerified || !validAccountEmail(user.email)) return;
                    const language = detectLanguage(request?.headers.get("accept-language") ?? undefined);
                    const link = publicOrigin() + "/reset-password#" + encodeURIComponent(token);
                    void sendAccountEmail(user.email, translate(language, "auth.resetSubject"),
                        translate(language, "auth.resetBody", { link })).catch(() => console.error("[auth] reset email delivery failed"));
                },
            },
            hooks: {
                before: createAuthMiddleware(async ctx => {
                    if (ctx.path === "/request-password-reset") {
                        if (!mailConfigured()) throw new APIError("SERVICE_UNAVAILABLE", { code: "MAIL_UNAVAILABLE" });
                        if (!validAccountEmail(ctx.body.email)) throw new APIError("BAD_REQUEST", { code: "INVALID_EMAIL" });
                    }
                    if (ctx.path === "/sign-up/email" || (ctx.path === "/update-user" && ctx.body.name !== undefined)) {
                        if (typeof ctx.body.name !== "string" || !validDisplayName(ctx.body.name)) {
                            throw new APIError("BAD_REQUEST", { code: "INVALID_NAME" });
                        }
                        ctx.body.name = ctx.body.name.trim();
                    }
                    if (ctx.path !== "/sign-up/email" && ctx.path !== "/sign-in/email") return;
                    const email = ctx.body.email.toLowerCase();
                    if (!contactEmail(email) || email.length > 254) throw new APIError("BAD_REQUEST", { code: "INVALID_EMAIL" });
                    if (ctx.path !== "/sign-up/email") return;
                    const code = ctx.headers?.get("x-registration-code");
                    if (typeof code !== "string" || !/^[0-9]{6}$/.test(code) || !consumeRegistrationCode(this.handle_, email, code)) {
                        throw new APIError("BAD_REQUEST", { code: "INVALID_CODE" });
                    }
                }),
            },
            databaseHooks: {
                session: { create: { after: async session => {
                    const defaults = this.googleDefaults.getStore();
                    if (!defaults?.name && !defaults?.image) return;
                    this.handle_.db.prepare(
                        `UPDATE "user" SET
                            name = CASE WHEN trim(name) = '' THEN COALESCE(@name, name) ELSE name END,
                            image = CASE WHEN trim(COALESCE(image, '')) = '' THEN COALESCE(@image, image) ELSE image END,
                            updated_at = unixepoch()
                         WHERE id = @id AND is_anonymous = 0 AND
                            ((@name IS NOT NULL AND trim(name) = '') OR (@image IS NOT NULL AND trim(COALESCE(image, '')) = ''))`,
                    ).run({ name: defaults.name || null, image: defaults.image ?? null, id: session.userId });
                } } },
                user: { create: { before: async (user, ctx) => {
                    if (ctx?.path === "/sign-up/email") return { data: { ...user, emailVerified: true } };
                } } },
            },
            disabledPaths: ["/set-password", "/verify-password"],
            secret: betterAuthSecret(),
            baseURL: authBaseUrl(),
            trustedOrigins: trustedOrigins(),
            account: { storeStateStrategy: "cookie" },
            onAPIError: { errorURL: `${publicOrigin()}/` },
        });
        return this.authInstance;
    }

    async sendRegistrationCode(email: string, language?: string) {
        await sendRegistrationCode(this.handle_, email, language);
    }

    async handle(request: Request): Promise<Response> {
        const auth = await this.getAuth();
        if (new URL(request.url).pathname.endsWith("/callback/google")) {
            return this.googleDefaults.run({}, () => auth.handler(request));
        }
        return auth.handler(request);
    }

    // --- Session ---

    async getSession(request: Request): Promise<{ user: any; session?: any } | null> {
        const url = new URL(request.url);
        const headers = new Headers();
        const existingCookie = request.headers.get("Cookie");
        if (existingCookie) {
            headers.set("Cookie", existingCookie);
        }
        const auth = await this.getAuth();
        const res = await auth.handler(new Request(`${url.origin}/api/auth/get-session`, { headers }));
        if (!res.ok) return null;
        const data = await res.json() as any;
        return data?.user ? data : null;
    }

    // --- Shares ---

    createShare(input: {
        noteId: string;
        ownerId: string;
        email?: string | null;
        userId?: string | null;
        permission?: string;
        token?: string | null;
        sourceToken?: string | null;
        folderId?: string | null;
        expiresAt?: number | null;
    }): { id: string; token: string | null } {
        const id = crypto.randomUUID();
        const permission = normalizeSharePermission(input.permission);
        const invited = !input.sourceToken && Boolean(input.userId || input.email);
        this.handle_.sql.exec(
            `INSERT INTO "share" (id, note_id, owner_id, shared_with_id, shared_with_email, permission, token, source_token, created_at, folder_id, expires_at, unread)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, unixepoch(), ?, ?, ?)`,
            id, input.noteId, input.ownerId, input.userId || null, input.email || null,
            permission, input.token || null, input.sourceToken || null,
            input.folderId || null, input.expiresAt ?? null, invited ? 1 : 0
        );
        if (input.userId) {
            this.collaboration.remember(input.ownerId, input.userId);
            this.collaboration.remember(input.userId, input.ownerId);
        }
        return { id, token: input.token ?? null };
    }

    /** Record a link visitor as a collaborator so the note shows up in their
     * "shared with me" list and in the owner's collaborator list. */
    ensureUserShare(input: { noteId: string; ownerId: string; userId: string; email?: string | null; permission: string; sourceToken?: string | null }): void {
        if (!input.userId || input.userId === input.ownerId) return;
        if (!isAccessLevel(input.permission)) return;
        const existing = this.handle_.sql.exec(
            `SELECT id FROM "share" WHERE note_id = ? AND owner_id = ? AND shared_with_id = ? AND source_token IS ?`,
            input.noteId, input.ownerId, input.userId, input.sourceToken ?? null
        ).toArray();
        if (existing.length) return;
        const link = input.sourceToken ? this.shareByToken(input.sourceToken) : null;
        this.createShare({
            folderId: link?.folderId ?? null,
            expiresAt: link?.expiresAt ?? null,
            noteId: input.noteId,
            ownerId: input.ownerId,
            userId: input.userId,
            email: input.email || null,
            permission: input.permission,
            token: null,
            sourceToken: input.sourceToken || null,
        });
    }

    changeLinkPermission(id: string, ownerId: string, permission: SharePermission) {
        const { sql, db } = this.handle_;
        return db.transaction(() => {
            const link = sql.exec(`SELECT note_id, token FROM "share" WHERE id = ? AND owner_id = ?
                AND shared_with_id IS NULL AND shared_with_email IS NULL AND token IS NOT NULL`, id, ownerId).toArray()[0];
            if (!link) return null;
            sql.exec(`UPDATE "share" SET permission = ? WHERE id = ?`, permission, id);
            if (permission === "collab") {
                this.deleteLinkJoinedShares(link.note_id, ownerId, link.token);
            } else {
                sql.exec(`UPDATE "share" SET permission = ? WHERE note_id = ? AND owner_id = ? AND source_token = ?`,
                    permission, link.note_id, ownerId, link.token);
            }
            return { noteId: link.note_id as string, token: link.token as string };
        })();
    }

    changeLinkExpiry(id: string, ownerId: string, expiresAt: number | null) {
        const { sql, db } = this.handle_;
        return db.transaction(() => {
            const link = sql.exec(`SELECT note_id, token FROM "share" WHERE id = ? AND owner_id = ?
                AND shared_with_id IS NULL AND shared_with_email IS NULL AND token IS NOT NULL`, id, ownerId).toArray()[0];
            if (!link) return null;
            sql.exec(`UPDATE "share" SET expires_at = ? WHERE id = ?`, expiresAt, id);
            sql.exec(`UPDATE "share" SET expires_at = ? WHERE note_id = ? AND owner_id = ? AND source_token = ?`,
                expiresAt, link.note_id, ownerId, link.token);
            return { noteId: link.note_id as string, token: link.token as string };
        })();
    }

    shareKey(id: string, ownerId: string): string | null {
        return (this.handle_.sql.exec(`SELECT note_id FROM "share" WHERE id = ? AND owner_id = ?`, id, ownerId).toArray()[0]?.note_id as string | undefined) ?? null;
    }

    shareRecipients(ownerId: string, key: string): string[] {
        return this.handle_.sql.exec(
            `SELECT DISTINCT COALESCE(s.shared_with_id, u.id) AS id FROM "share" s
             LEFT JOIN "user" u ON s.shared_with_id IS NULL AND s.shared_with_email IS NOT NULL AND LOWER(u.email) = LOWER(s.shared_with_email)
             WHERE s.owner_id = ? AND s.note_id = ?`, ownerId, key
        ).toArray().map((row: any) => row.id as string | null).filter((id): id is string => Boolean(id));
    }

    folderShares(userId: string, userEmail?: string | null): { ownerId: string; folderId: string; permission: AccessLevel; expiresAt: number | null }[] {
        return this.handle_.sql.exec(
            `SELECT owner_id, folder_id, permission, expires_at FROM "share"
             WHERE folder_id IS NOT NULL AND permission IN ${ACCESS_LEVELS}
               AND (shared_with_id = ? OR (shared_with_email IS NOT NULL AND LOWER(shared_with_email) = ?))
               AND (expires_at IS NULL OR expires_at > unixepoch())`,
            userId, (userEmail ?? "").trim().toLowerCase()
        ).toArray().map((row: any) => ({ ownerId: row.owner_id, folderId: row.folder_id, permission: row.permission, expiresAt: row.expires_at }));
    }

    sharedSpaceIds(ownerId: string) {
        return this.handle_.sql.exec('SELECT DISTINCT folder_id FROM "share" WHERE owner_id = ? AND folder_id IS NOT NULL', ownerId).toArray().map(row => String(row.folder_id));
    }

    hasFolderShares(ownerId: string): boolean {
        return this.handle_.sql.exec(`SELECT 1 FROM "share" WHERE owner_id = ? AND folder_id IS NOT NULL LIMIT 1`, ownerId).toArray().length > 0;
    }

    /** The best direct grant on one note or folder key. */
    grantFor(key: string, ownerId: string, userId: string, userEmail?: string | null): { permission: AccessLevel; expiresAt: number | null } | null {
        const rows = this.handle_.sql.exec(
            `SELECT permission, expires_at FROM "share"
             WHERE note_id = ? AND owner_id = ? AND permission IN ${ACCESS_LEVELS}
               AND (shared_with_id = ? OR (shared_with_email IS NOT NULL AND LOWER(shared_with_email) = ?))
               AND (expires_at IS NULL OR expires_at > unixepoch())
             ORDER BY ${ACCESS_ORDER}, expires_at IS NOT NULL, expires_at DESC LIMIT 1`,
            key, ownerId, userId, (userEmail ?? "").trim().toLowerCase()
        ).toArray() as { permission: AccessLevel; expires_at: number | null }[];
        return rows[0] ? { permission: rows[0].permission, expiresAt: rows[0].expires_at } : null;
    }

    invitedPermission(key: string, ownerId: string, userId: string, userEmail?: string | null): AccessLevel | null {
        const row = this.handle_.sql.exec(
            `SELECT permission FROM "share"
             WHERE note_id = ? AND owner_id = ? AND source_token IS NULL AND permission IN ${ACCESS_LEVELS}
               AND (shared_with_id = ? OR (shared_with_email IS NOT NULL AND LOWER(shared_with_email) = ?))
               AND (expires_at IS NULL OR expires_at > unixepoch())
             ORDER BY ${ACCESS_ORDER} LIMIT 1`,
            key, ownerId, userId, (userEmail ?? "").trim().toLowerCase()
        ).toArray()[0] as { permission: AccessLevel } | undefined;
        return row?.permission ?? null;
    }

    participants(ownerId: string, noteId: string, folderId: string | null): { id: string; permission: AccessLevel }[] {
        const best = new Map<string, AccessLevel>();
        const rows = this.handle_.sql.exec(
            `SELECT COALESCE(s.shared_with_id, u.id) AS id, s.permission FROM "share" s
             LEFT JOIN "user" u ON s.shared_with_id IS NULL AND s.shared_with_email IS NOT NULL AND LOWER(u.email) = LOWER(s.shared_with_email)
             WHERE s.owner_id = ? AND s.note_id IN (?, ?) AND s.permission IN ${ACCESS_LEVELS}
               AND (s.expires_at IS NULL OR s.expires_at > unixepoch())`,
            ownerId, noteId, folderId ? folderShareKey(folderId) : noteId
        ).toArray() as { id: string | null; permission: AccessLevel }[];
        for (const row of rows) if (row.id) best.set(row.id, higherAccess(best.get(row.id), row.permission));
        return [...best].map(([id, permission]) => ({ id, permission }));
    }

    markShareSeen(userId: string, userEmail: string | null | undefined, ownerId: string, keys: string[]): boolean {
        const stmt = this.handle_.db.prepare(`UPDATE "share" SET unread = 0 WHERE owner_id = ? AND note_id = ? AND unread = 1
            AND (shared_with_id = ? OR (shared_with_email IS NOT NULL AND LOWER(shared_with_email) = ?))`);
        let changed = 0;
        for (const key of keys) changed += stmt.run(ownerId, key, userId, (userEmail ?? "").trim().toLowerCase()).changes;
        return changed > 0;
    }

    ownerOfSharedNote(noteId: string): string | null {
        const row = this.handle_.sql.exec(`SELECT owner_id FROM "share" WHERE note_id = ? AND folder_id IS NULL LIMIT 1`, noteId).toArray()[0] as { owner_id: string } | undefined;
        return row?.owner_id ?? null;
    }

    changeUserPermission(id: string, ownerId: string, permission: AccessLevel) {
        const { sql } = this.handle_;
        const row = sql.exec(`SELECT note_id, shared_with_id, shared_with_email, token FROM "share" WHERE id = ? AND owner_id = ?
            AND (shared_with_id IS NOT NULL OR shared_with_email IS NOT NULL)`, id, ownerId).toArray()[0] as
            { note_id: string; shared_with_id: string | null; shared_with_email: string | null; token: string | null } | undefined;
        if (!row) return null;
        sql.exec(`UPDATE "share" SET permission = ? WHERE id = ? AND owner_id = ?`, permission, id, ownerId);
        const userId = row.shared_with_id ?? (row.shared_with_email ? this.userByEmail(row.shared_with_email)?.id ?? null : null);
        return { noteId: row.note_id, userId, token: row.token };
    }

    /** The permission a link visitor holds through their own collaborator row. */
    linkJoinedPermission(noteId: string, ownerId: string, userId: string, sourceToken: string): AccessLevel | null {
        const row = this.handle_.sql.exec(
            `SELECT permission FROM "share" WHERE note_id = ? AND owner_id = ? AND shared_with_id = ? AND source_token = ? LIMIT 1`,
            noteId, ownerId, userId, sourceToken
        ).toArray()[0] as { permission: string } | undefined;
        return isAccessLevel(row?.permission) ? row.permission : null;
    }

    /** Drops every share a recipient holds on a note. Returns the owners involved. */
    leaveSharedNote(noteId: string, userId: string, userEmail?: string | null, ownerId?: string): string[] {
        const where = `note_id = ? AND (shared_with_id = ? OR (shared_with_email IS NOT NULL AND LOWER(shared_with_email) = ?))${ownerId ? " AND owner_id = ?" : ""}`;
        const args = [noteId, userId, (userEmail ?? "").trim().toLowerCase(), ...(ownerId ? [ownerId] : [])];
        const rows = this.handle_.sql.exec(`SELECT DISTINCT owner_id FROM "share" WHERE ${where}`, ...args).toArray() as { owner_id: string }[];
        if (rows.length) this.handle_.sql.exec(`DELETE FROM "share" WHERE ${where}`, ...args);
        return rows.map((row) => row.owner_id);
    }

    /** Bind an emailed invite (no account yet) to the signed-in user whose email matches it. */
    claimPendingShare(token: string, userId: string, userEmail?: string | null): void {
        const email = (userEmail ?? "").trim().toLowerCase();
        if (!email) return;
        this.handle_.sql.exec(
            `UPDATE "share" SET shared_with_id = ?
             WHERE token = ? AND shared_with_id IS NULL AND shared_with_email IS NOT NULL
               AND LOWER(shared_with_email) = ?`,
            userId, token, email
        );
    }

    emailOf(userId: string): string | null {
        return (this.handle_.sql.exec(`SELECT email FROM "user" WHERE id = ?`, userId).toArray()[0]?.email as string | undefined) ?? null;
    }

    userExists(userId: string): boolean {
        const rows = this.handle_.sql.exec(`SELECT 1 AS ok FROM "user" WHERE id = ?`, userId).toArray();
        return rows.length > 0;
    }

    userByEmail(email: string): { id: string; name: string; email: string } | null {
        const rows = this.handle_.sql.exec(
            `SELECT id, name, email FROM "user" WHERE LOWER(email) = LOWER(?) LIMIT 1`, email.trim()
        ).toArray() as any[];
        return rows[0] ?? null;
    }

    usersByIds(ids: string[]): { id: string; name: string; image: string | null }[] {
        const unique = [...new Set(ids)].filter(Boolean).slice(0, 50);
        if (unique.length === 0) return [];
        const placeholders = unique.map(() => "?").join(", ");
        return this.handle_.sql.exec(
            `SELECT id, name, image FROM "user" WHERE id IN (${placeholders})`, ...unique
        ).toArray() as { id: string; name: string; image: string | null }[];
    }

    resolveShareForUser(noteId: string, userId: string, userEmail?: string | null): { ownerId: string; permission: string } | null {
        const now = Math.floor(Date.now() / 1000);
        const rows = this.handle_.sql.exec(
            `SELECT owner_id, permission FROM "share"
             WHERE note_id = ?
               AND permission IN ${ACCESS_LEVELS}
               AND (shared_with_id = ? OR (shared_with_email IS NOT NULL AND LOWER(shared_with_email) = ?))
               AND (expires_at IS NULL OR expires_at > ?)
             ORDER BY ${ACCESS_ORDER}
             LIMIT 1`,
            noteId, userId, (userEmail ?? "").trim().toLowerCase(), now
        ).toArray() as any[];
        if (!rows[0]) return null;
        return { ownerId: rows[0].owner_id, permission: rows[0].permission };
    }

    shareByToken(token: string): { noteId: string; ownerId: string; permission: string; sharedWithId: string | null; sharedWithEmail: string | null; folderId: string | null; expiresAt: number | null } | null {
        const now = Math.floor(Date.now() / 1000);
        const rows = this.handle_.sql.exec(
            `SELECT note_id, owner_id, permission, shared_with_id, shared_with_email, folder_id, expires_at FROM "share"
             WHERE token = ? AND (expires_at IS NULL OR expires_at > ?)`,
            token, now
        ).toArray() as any[];
        if (!rows[0]) return null;
        return {
            noteId: rows[0].note_id,
            ownerId: rows[0].owner_id,
            permission: rows[0].permission,
            sharedWithId: rows[0].shared_with_id ?? null,
            sharedWithEmail: rows[0].shared_with_email ?? null,
            folderId: rows[0].folder_id ?? null,
            expiresAt: rows[0].expires_at ?? null,
        };
    }

    countLinkOpen(token: string) {
        this.handle_.sql.exec('UPDATE "share" SET opens = opens + 1 WHERE token = ? AND shared_with_id IS NULL AND shared_with_email IS NULL', token);
    }

    sharesForNote(noteId: string, ownerId: string): ShareRow[] {
        return this.handle_.sql.exec(
            `SELECT s.id, s.shared_with_id, s.shared_with_email, s.permission, s.token, s.created_at, s.expires_at, s.folder_id, s.opens,
                    (s.source_token IS NOT NULL) AS joined_via_link,
                    u.name as shared_with_name, u.image AS shared_with_image
             FROM "share" s LEFT JOIN "user" u ON s.shared_with_id = u.id
             WHERE s.note_id = ? AND s.owner_id = ? AND (s.expires_at IS NULL OR s.expires_at > unixepoch()
                OR (s.shared_with_id IS NULL AND s.shared_with_email IS NULL))`,
            noteId, ownerId
        ).toArray() as ShareRow[];
    }

    sharedByMe(ownerId: string) {
        return this.handle_.sql.exec(
            `SELECT note_id AS id, max(folder_id) AS folder_id, max(created_at) AS shared_at,
                    count(DISTINCT coalesce(shared_with_id, lower(shared_with_email))) AS recipients,
                    CASE max(CASE WHEN shared_with_id IS NULL AND shared_with_email IS NULL AND token IS NOT NULL
                        THEN CASE permission WHEN 'edit' THEN 4 WHEN 'comment' THEN 3 WHEN 'view' THEN 2 ELSE 1 END END)
                        WHEN 4 THEN 'edit' WHEN 3 THEN 'comment' WHEN 2 THEN 'view' WHEN 1 THEN 'collab' END AS link_access
             FROM "share" WHERE owner_id = ? AND (expires_at IS NULL OR expires_at > unixepoch())
             GROUP BY note_id ORDER BY shared_at DESC, note_id`, ownerId
        ).toArray();
    }

    sharedWithMe(userId: string, userEmail?: string | null): any[] {
        const now = Math.floor(Date.now() / 1000);
        const rows = this.handle_.sql.exec(
            `SELECT s.note_id, s.owner_id, s.permission, s.created_at, s.folder_id, s.unread,
                    u.name as owner_name, u.image AS owner_image
             FROM "share" s JOIN "user" u ON s.owner_id = u.id
             WHERE (s.shared_with_id = ? OR (s.shared_with_email IS NOT NULL AND LOWER(s.shared_with_email) = ?))
               AND (s.expires_at IS NULL OR s.expires_at > ?)
             ORDER BY CASE s.permission WHEN 'edit' THEN 0 WHEN 'comment' THEN 1 ELSE 2 END`,
            userId, (userEmail ?? "").trim().toLowerCase(), now
        ).toArray() as any[];
        const seen = new Set<string>();
        return rows.filter((row) => {
            const key = row.folder_id ? `${row.owner_id}/${row.note_id}` : row.note_id;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }

    deleteNoteShares(ownerId: string, noteId: string) {
        this.handle_.sql.exec(`DELETE FROM "share" WHERE owner_id = ? AND note_id = ?`, ownerId, noteId);
        this.collaboration.forgetNote(ownerId, noteId);
    }

    /** Remove a share and return it, so callers can revoke live access to the same note. */
    deleteShare(id: string, ownerId: string): { noteId: string; sharedWithId: string | null; sharedWithEmail: string | null; token: string | null } | null {
        const rows = this.handle_.sql.exec(
            `SELECT note_id, shared_with_id, shared_with_email, token FROM "share" WHERE id = ? AND owner_id = ?`, id, ownerId
        ).toArray() as { note_id: string; shared_with_id: string | null; shared_with_email: string | null; token: string | null }[];
        if (!rows[0]) return null;
        this.handle_.sql.exec(`DELETE FROM "share" WHERE id = ? AND owner_id = ?`, id, ownerId);
        return { noteId: rows[0].note_id, sharedWithId: rows[0].shared_with_id, sharedWithEmail: rows[0].shared_with_email, token: rows[0].token };
    }

    /**
     * Link-joined collaborators are recorded as shares with no token of their
     * own (ensureUserShare). Their access derives from the link, so removing
     * the link removes them too. Returns the affected user ids.
     */
    deleteLinkJoinedShares(noteId: string, ownerId: string, sourceToken: string): string[] {
        const rows = this.handle_.sql.exec(
            `SELECT shared_with_id FROM "share"
             WHERE note_id = ? AND owner_id = ? AND token IS NULL AND shared_with_id IS NOT NULL AND source_token = ?`,
            noteId, ownerId, sourceToken
        ).toArray() as { shared_with_id: string }[];
        this.handle_.sql.exec(
            `DELETE FROM "share" WHERE note_id = ? AND owner_id = ? AND token IS NULL AND shared_with_id IS NOT NULL AND source_token = ?`,
            noteId, ownerId, sourceToken
        );
        return rows.map((r) => r.shared_with_id);
    }

    /** Whether a user still holds any access to a note (owner or an unexpired share). */
    sharesWithNoteAccess(noteId: string, ownerId: string, userId: string): boolean {
        const now = Math.floor(Date.now() / 1000);
        const rows = this.handle_.sql.exec(
            `SELECT 1 FROM "share" s
             WHERE s.note_id = ? AND s.owner_id = ?
               AND (s.shared_with_id = ?
                    OR (s.shared_with_email IS NOT NULL
                        AND LOWER(s.shared_with_email) = LOWER(COALESCE((SELECT email FROM "user" WHERE id = ?), ''))))
               AND (s.expires_at IS NULL OR s.expires_at > ?)`,
            noteId, ownerId, userId, userId, now
        ).toArray();
        return rows.length > 0;
    }

    // --- Profile ---

    /**
     * Give every signed-in account a stable public-page address. The name is
     * only used as a starting point, so users can still choose a different
     * address later from Public page settings.
     */
    ensureProfile(userId: string): any | null {
        const existing = this.getProfile(userId);
        if (existing?.username) return existing;

        const row = this.handle_.sql.exec(`SELECT name FROM "user" WHERE id = ?`, userId).toArray()[0] as { name?: string } | undefined;
        if (!row) return existing;

        return this.handle_.db.transaction(() => {
            const current = this.getProfile(userId);
            if (current?.username) return current;

            const fromName = publicUsernameSlug(row.name);
            const compactId = userId.toLowerCase().replace(/[^a-z0-9]/g, "");
            const fallback = `user-${compactId.slice(0, 8) || "page"}`;
            const seed = fromName.length >= 3 && PUBLIC_USERNAME_PATTERN.test(fromName) && !PUBLIC_USERNAME_RESERVED.has(fromName)
                ? fromName
                : fallback;

            let username = seed;
            let suffix = 2;
            while (PUBLIC_USERNAME_RESERVED.has(username) || this.handle_.sql.exec(
                `SELECT 1 FROM "profile" WHERE username = ? AND user_id != ?`, username, userId
            ).toArray().length > 0) {
                const suffixText = `-${suffix++}`;
                username = `${seed.slice(0, PUBLIC_USERNAME_MAX_LENGTH - suffixText.length)}${suffixText}`;
            }

            this.handle_.sql.exec(
                `INSERT INTO "profile" (user_id, username, updated_at)
                 VALUES (?, ?, unixepoch())
                 ON CONFLICT(user_id) DO UPDATE SET
                    username = COALESCE(profile.username, excluded.username),
                    updated_at = unixepoch()`,
                userId, username,
            );
            return this.getProfile(userId);
        })();
    }

    updateProfile(input: {
        userId: string;
        username?: string | null;
        pageTitle?: string;
        pageDescription?: string;
        font?: string;
        colorMode?: string;
    }): void {
        const { userId, username, pageTitle, pageDescription, font, colorMode } = input;
        const cleanFont = ["serif", "sans", "mono"].includes(font || "") ? font! : "serif";
        const cleanColorMode = ["light", "dark", "system"].includes(colorMode || "") ? colorMode! : "light";
        let cleanUsername: string | null = null;
        if (username) {
            const clean = username.trim().toLowerCase();
            if (!PUBLIC_USERNAME_PATTERN.test(clean) || PUBLIC_USERNAME_RESERVED.has(clean)) {
                throw new HttpError(400, "Invalid username");
            }
            cleanUsername = clean;
            const existing = this.handle_.sql.exec(
                `SELECT user_id FROM "profile" WHERE username = ? AND user_id != ?`, clean, userId
            ).toArray();
            if (existing.length > 0) throw new HttpError(409, "Username taken");
        }
        this.handle_.sql.exec(
            `INSERT INTO "profile" (user_id, username, page_title, page_description, font, color_mode, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, unixepoch())
             ON CONFLICT(user_id) DO UPDATE SET
                username = COALESCE(excluded.username, profile.username),
                page_title = excluded.page_title,
                page_description = excluded.page_description,
                font = excluded.font,
                color_mode = excluded.color_mode,
                updated_at = unixepoch()`,
            userId, cleanUsername, pageTitle || "My Notes", pageDescription || "",
            cleanFont, cleanColorMode
        );
    }

    getProfile(userId: string): any | null {
        const rows = this.handle_.sql.exec(
            `SELECT user_id, username, page_title, page_description, font, color_mode FROM "profile" WHERE user_id = ?`, userId
        ).toArray() as any[];
        return rows[0] ?? null;
    }

    profileByUsername(username: string): any | null {
        const rows = this.handle_.sql.exec(
            `SELECT p.user_id, p.username, p.page_title, p.page_description, p.font, p.color_mode, u.name, u.image
             FROM "profile" p JOIN "user" u ON p.user_id = u.id
             WHERE p.username = ?`, username.toLowerCase()
        ).toArray() as any[];
        return rows[0] ?? null;
    }

    /** Move shares and profile from an anonymous user to the signed-in account, then remove the anonymous user. */
    linkAnonymousAccount(anonymousUserId: string, targetUserId: string): void {
        if (!anonymousUserId || !targetUserId || anonymousUserId === targetUserId) return;
        const sql = this.handle_.sql;
        const users = sql.exec(
            `SELECT id, is_anonymous FROM "user" WHERE id IN (?, ?)`, anonymousUserId, targetUserId
        ).toArray() as { id: string; is_anonymous: number | null }[];
        const anonymous = users.find((user) => user.id === anonymousUserId);
        const target = users.find((user) => user.id === targetUserId);
        if (!anonymous) return;
        if (!target) throw new Error("Target account not found");
        if (!anonymous.is_anonymous) throw new Error("Source account is not anonymous");
        if (target.is_anonymous) throw new Error("Target account is anonymous");
        const targetProfile = sql.exec(`SELECT 1 FROM "profile" WHERE user_id = ?`, targetUserId).toArray();
        sql.exec("BEGIN IMMEDIATE");
        try {
            sql.exec(`UPDATE "share" SET owner_id = ? WHERE owner_id = ?`, targetUserId, anonymousUserId);
            sql.exec(`UPDATE "share" SET shared_with_id = ? WHERE shared_with_id = ?`, targetUserId, anonymousUserId);
            sql.exec(`UPDATE notification SET user_id = ? WHERE user_id = ?`, targetUserId, anonymousUserId);
            sql.exec(`UPDATE notification SET owner_id = ? WHERE owner_id = ?`, targetUserId, anonymousUserId);
            sql.exec(`UPDATE notification SET actor_id = ? WHERE actor_id = ?`, targetUserId, anonymousUserId);
            if (targetProfile.length === 0) {
                sql.exec(`UPDATE "profile" SET user_id = ? WHERE user_id = ?`, targetUserId, anonymousUserId);
            }
            this.deleteUser(anonymousUserId);
            sql.exec("COMMIT");
        } catch (e) {
            try { sql.exec("ROLLBACK"); } catch {}
            throw e;
        }
    }

    // --- Account deletion ---

    deleteUser(userId: string): void {
        const sql = this.handle_.sql;
        const userName = sql.exec(`SELECT email FROM "user" WHERE id = ?`, userId).toArray()[0] as { email?: string } | undefined;
        sql.exec(`DELETE FROM "session" WHERE user_id = ?`, userId);
        sql.exec(`DELETE FROM "account" WHERE user_id = ?`, userId);
        sql.exec(`DELETE FROM "passkey" WHERE user_id = ?`, userId);
        this.connections.disconnectAll(userId);
        this.collaboration.forgetUser(userId);
        sql.exec(`DELETE FROM "share" WHERE owner_id = ? OR shared_with_id = ?`, userId, userId);
        if (userName?.email) {
            // Email-only invites would otherwise keep granting access if another
            // account later signs up with the same address.
            sql.exec(`DELETE FROM "share" WHERE shared_with_id IS NULL AND LOWER(shared_with_email) = LOWER(?)`, userName.email);
        }
        sql.exec(`DELETE FROM "profile" WHERE user_id = ?`, userId);
        sql.exec(`DELETE FROM "user" WHERE id = ?`, userId);
    }

    /** Anonymous accounts whose last session expired before the cutoff and that no AI tool is connected to. */
    purgeableAnonymousUsers(cutoffSeconds: number, nowSeconds: number): string[] {
        return this.handle_.sql.exec(
            `SELECT u.id FROM "user" u
             WHERE u.is_anonymous = 1
               AND u.updated_at < ?
               AND NOT EXISTS (
                   SELECT 1 FROM "session" s WHERE s.user_id = u.id AND s.expires_at > ?
               )
               AND NOT EXISTS (
                   SELECT 1 FROM ai_connection c WHERE c.user_id = u.id AND c.expires_at > ?
               )`,
            cutoffSeconds, nowSeconds, nowSeconds
        ).toArray().map((row: any) => row.id as string);
    }

    ping(): void {
        this.handle_.sql.exec("SELECT 1 AS ok").toArray();
    }

    close() {
        this.handle_.close();
    }
}
