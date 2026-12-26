import Fastify, { LogController, type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { WebSocketServer } from "ws";
import { Services } from "./services";
import { HttpError } from "./http-error";
import { UserNotesService } from "./notes-service";
import { RateLimiter } from "./rate-limit";
import { detectLanguage, languageLocales, translate, type Language, type TranslationKey, type TranslationParams } from "../i18n/translate";
import { renderPublicPage, renderPublicNote, publicNoteTitle, publicDisplayTitle } from "./public-page";
import { renderRSS } from "./rss";
import { generateOgImage } from "./og-image";
import { DEFAULT_NOTE_TITLE } from "../lib/note-preview";
import { normalizeSharePermission } from "./auth-service";
import { authBaseUrl, publicOrigin, sessionCookieName, supportEmail, trustProxySetting, trustedOrigins } from "./config";

type AuthUser = { id: string; name?: string; email?: string };

declare module "fastify" {
    interface FastifyRequest {
        authUser?: AuthUser;
        rawBody?: string;
    }
}

function requestOrigin(req: FastifyRequest): string {
    return `${req.protocol}://${req.headers.host}`;
}

function toWebRequest(req: FastifyRequest): Request {
    const url = requestOrigin(req) + (req.raw.url || "/");
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        if (key === "connection" || key === "content-length" || key === "transfer-encoding") continue;
        if (Array.isArray(value)) {
            for (const item of value) headers.append(key, item);
        } else {
            headers.set(key, value);
        }
    }
    let body: BodyInit | undefined;
    if (req.method !== "GET" && req.method !== "HEAD") {
        if (req.rawBody !== undefined) body = req.rawBody;
        else if (req.body !== undefined) body = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
    }
    return new Request(url, { method: req.method, headers, body });
}

async function sendWebResponse(reply: FastifyReply, res: Response) {
    reply.code(res.status);
    for (const [key, value] of res.headers.entries()) {
        if (key.toLowerCase() === "set-cookie") continue;
        reply.header(key, value);
    }
    const cookies = (res.headers as any).getSetCookie?.() as string[] | undefined;
    if (cookies && cookies.length > 0) reply.header("set-cookie", cookies);
    if (res.status === 204 || res.status === 304 || !res.body) {
        return reply.send();
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return reply.send(buf);
}

function escapeAttr(s: string): string {
    return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

function isValidId(value: unknown): value is string {
    return typeof value === "string" && ID_PATTERN.test(value);
}

function isValidShareToken(value: unknown): value is string {
    return typeof value === "string" && SHARE_TOKEN_PATTERN.test(value);
}

function canPreviewShare(share: { permission: string; sharedWithId: string | null; sharedWithEmail: string | null }) {
    return !share.sharedWithId && !share.sharedWithEmail && (share.permission === "view" || share.permission === "edit");
}

function escapeJsonForHtml(value: string): string {
    return JSON.stringify(value).replace(/</g, "\\u003c");
}

function sanitizeUrlForLog(raw: string): string {
    try {
        const url = new URL(raw, "http://local");
        for (const key of ["token", "share", "st", "sourceToken"]) {
            if (url.searchParams.has(key)) url.searchParams.set(key, "redacted");
        }
        const parts = url.pathname.split("/");
        if (parts[1] === "shared" && parts[2]) parts[2] = "[redacted]";
        else if (parts[1] === "api" && parts[2] === "shared" && parts[3]) parts[3] = "[redacted]";
        return parts.join("/") + url.search;
    } catch {
        return raw.split("?")[0]!;
    }
}

function buildAppCsp(): string {
    let apiOrigin = "";
    try {
        apiOrigin = new URL(authBaseUrl()).origin;
    } catch {}
    const extra = apiOrigin ? ` ${apiOrigin}` : "";
    return [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        `img-src 'self' data: blob: https:${extra}`,
        `media-src 'self' blob:${extra}`,
        `connect-src 'self'${extra} ws: wss:`,
        "worker-src 'self' blob:",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'",
    ].join("; ");
}

const MEDIA_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

const ALLOWED_UPLOAD_TYPES: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/avif": "avif",
    "image/heic": "heic",
    "image/heif": "heif",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
    "application/pdf": "pdf",
};

const DEFAULT_USER_STORAGE_MB = 512;

function userStorageQuotaBytes(): number {
    const mb = Number(process.env.MAX_USER_STORAGE_MB ?? DEFAULT_USER_STORAGE_MB);
    const effective = Number.isFinite(mb) && mb > 0 ? mb : DEFAULT_USER_STORAGE_MB;
    return Math.floor(effective * 1024 * 1024);
}

function renderPrivacyPage(language: Language): string {
    const tr = (key: TranslationKey, params?: TranslationParams) => translate(language, key, params);
    const settingsPath = `<strong>${escapeAttr(tr("public.privacy.settingsPath"))}</strong>`;
    const emailAddress = supportEmail();
    const email = `<a href="mailto:${escapeAttr(emailAddress)}">${escapeAttr(emailAddress)}</a>`;
    const deletionBody = escapeAttr(tr("public.privacy.deletionBody")).replace("{settingsPath}", settingsPath);
    const contactBody = escapeAttr(tr("public.privacy.contactBody")).replace("{email}", email);
    return `<!doctype html><html lang="${languageLocales[language]}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${tr("common.appName")} — ${escapeAttr(tr("public.privacy.title"))}</title>
<style>
  :root{color-scheme:light dark}
  body{max-width:44rem;margin:0 auto;padding:3rem 1.25rem;font:16px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#24262A;background:#F0F2F3}
  @media (prefers-color-scheme:dark){body{color:#e8e4dc;background:#181715}}
  h1{font-size:1.9rem;margin-bottom:.25rem}h2{margin-top:2rem;font-size:1.2rem}
  .muted{opacity:.6;font-size:.9rem}a{color:#52565E}
</style></head><body>
<h1>${escapeAttr(tr("public.privacy.title"))}</h1>
<p class="muted">${escapeAttr(tr("public.privacy.updated"))}</p>
<p>${escapeAttr(tr("public.privacy.intro"))}</p>
<h2>${escapeAttr(tr("public.privacy.collectTitle"))}</h2>
<ul>
  <li><strong>${escapeAttr(tr("public.privacy.accountTitle"))}</strong> — ${escapeAttr(tr("public.privacy.accountBody"))}</li>
  <li><strong>${escapeAttr(tr("public.privacy.contentTitle"))}</strong> — ${escapeAttr(tr("public.privacy.contentBody"))}</li>
</ul>
<h2>${escapeAttr(tr("public.privacy.usageTitle"))}</h2>
<p>${escapeAttr(tr("public.privacy.usageBody"))}</p>
<h2>${escapeAttr(tr("public.privacy.storageTitle"))}</h2>
<p>${escapeAttr(tr("public.privacy.storageBody"))}</p>
<h2>${escapeAttr(tr("public.privacy.deletionTitle"))}</h2>
<p>${deletionBody}</p>
<h2>${escapeAttr(tr("public.privacy.contactTitle"))}</h2>
<p>${contactBody}</p>
</body></html>`;
}

function getSessionCookie(request: Request): string | null {
    const cookie = request.headers.get("Cookie") || "";
    const match = cookie.match(/(?:__Secure-)?better-auth\.session_token=([^;]+)/);
    if (match) return match[1]!;
    return request.headers.get("X-Session-Token");
}

export async function buildApp(services: Services) {
    const appCsp = buildAppCsp();
    const app = Fastify({
        logger: { level: process.env.LOG_LEVEL || "info" },
        logController: new LogController({ disableRequestLogging: true }),
        trustProxy: trustProxySetting(),
        bodyLimit: 10 * 1024 * 1024,
    });

    app.addHook("onResponse", async (req, reply) => {
        req.log.info({
            method: req.method,
            url: sanitizeUrlForLog(req.raw.url || "/"),
            statusCode: reply.statusCode,
            responseTime: reply.elapsedTime,
        }, "request");
    });

    app.addHook("onSend", async (req, reply, payload) => {
        reply.header("X-Content-Type-Options", "nosniff");
        reply.header("X-Frame-Options", "DENY");
        reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
        reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
        if (req.protocol === "https") {
            reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
        }
        if (!reply.hasHeader("Content-Security-Policy")) {
            reply.header("Content-Security-Policy", appCsp);
        }
        return payload;
    });

    app.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
        const raw = typeof body === "string" ? body : body.toString("utf8");
        req.rawBody = raw;
        if (!raw) { done(null, undefined); return; }
        try {
            done(null, JSON.parse(raw));
        } catch {
            const err: any = new Error("Invalid JSON body");
            err.statusCode = 400;
            done(err, undefined);
        }
    });

    const allowedOrigins = new Set(trustedOrigins());
    await app.register(cors, {
        origin: (origin, cb) => {
            if (!origin) return cb(null, true);
            cb(null, allowedOrigins.has(origin));
        },
        credentials: true,
        methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization", "X-Lock-Token", "X-Session-Token"],
    });
    await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024 } });

    // On split-origin deployments the API hostname must not serve the web app.
    const splitPublicHost = new URL(publicOrigin()).host.toLowerCase();
    const splitApiHost = new URL(authBaseUrl()).host.toLowerCase();
    if (splitPublicHost !== splitApiHost) {
        app.addHook("onRequest", async (req, reply) => {
            const host = (req.headers.host || "").toLowerCase();
            if (host !== splitApiHost) return;
            const rawUrl = req.raw.url || "/";
            const path = rawUrl.split("?")[0]!;
            if (path === "/api" || path.startsWith("/api/")) return;
            if (req.method !== "GET" && req.method !== "HEAD") {
                return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
            }
            const target = `${new URL(publicOrigin()).origin}${rawUrl.startsWith("/") ? rawUrl : `/${rawUrl}`}`;
            return reply.redirect(target, 302);
        });
    }

    const limiter = new RateLimiter();
    app.addHook("onClose", async () => limiter.close());
    const uploadQueues = new Map<string, Promise<void>>();
    async function withUploadLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
        const previous = uploadQueues.get(userId) || Promise.resolve();
        let release!: () => void;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        const tail = previous.catch(() => {}).then(() => gate);
        uploadQueues.set(userId, tail);
        await previous.catch(() => {});
        try {
            return await task();
        } finally {
            release();
            if (uploadQueues.get(userId) === tail) uploadQueues.delete(userId);
        }
    }
    app.addHook("onRequest", async (req, reply) => {
        const path = (req.raw.url || "").split("?")[0]!;
        if (path === "/api/health" || !path.startsWith("/api/")) return;
        const ip = req.ip || "unknown";
        const rules: [string, number, number][] = [[`api:${ip}`, 1200, 60_000]];
        if (path.startsWith("/api/auth/") && path !== "/api/auth/get-session") {
            rules.push([`auth:${ip}`, 60, 60_000]);
        }
        if (path.startsWith("/api/shared/")) rules.push([`share:${ip}`, 60, 60_000]);
        if (path === "/api/media" && req.method === "POST") rules.push([`upload:${ip}`, 60, 600_000]);
        if (path === "/api/shares" && req.method === "POST") rules.push([`share-create:${ip}`, 60, 60_000]);
        for (const [key, limit, windowMs] of rules) {
            const result = limiter.consume(key, limit, windowMs);
            if (!result.allowed) {
                reply.header("Retry-After", String(result.retryAfterSeconds));
                return reply.code(429).type("text/plain; charset=utf-8").send("Too many requests");
            }
        }
    });

    const distDir = resolve(process.cwd(), "dist/client");
    await app.register(fastifyStatic, {
        root: distDir,
        prefix: "/",
        serve: false,
        decorateReply: true,
    });

    let indexHtmlCache: { mtimeMs: number; html: string } | null = null;
    function readIndexHtml(): string | null {
        const indexPath = join(distDir, "index.html");
        if (!existsSync(indexPath)) return null;
        const mtimeMs = statSync(indexPath).mtimeMs;
        if (!indexHtmlCache || indexHtmlCache.mtimeMs !== mtimeMs) {
            indexHtmlCache = { mtimeMs, html: readFileSync(indexPath, "utf8") };
        }
        return indexHtmlCache.html;
    }

    const publicRenderCache = new Map<string, { etag: string; body: string }>();
    function cachePublicRender(key: string, entry: { etag: string; body: string }) {
        publicRenderCache.delete(key);
        publicRenderCache.set(key, entry);
        while (publicRenderCache.size > 64) {
            const oldest = publicRenderCache.keys().next().value;
            if (!oldest) break;
            publicRenderCache.delete(oldest);
        }
    }
    async function renderPublicCached(
        req: FastifyRequest,
        reply: FastifyReply,
        cacheKey: string,
        contentType: string,
        render: () => Promise<string>,
    ) {
        let entry = publicRenderCache.get(cacheKey);
        if (entry) {
            publicRenderCache.delete(cacheKey);
            publicRenderCache.set(cacheKey, entry);
        } else {
            const etag = `"${createHash("sha1").update(cacheKey).digest("hex")}"`;
            entry = { etag, body: await render() };
            cachePublicRender(cacheKey, entry);
        }
        if (req.headers["if-none-match"] === entry.etag) {
            return reply.code(304).header("ETag", entry.etag).header("Cache-Control", "public, no-cache").send();
        }
        return reply
            .type(contentType)
            .header("ETag", entry.etag)
            .header("Cache-Control", "public, no-cache")
            .send(entry.body);
    }

    // --- Helpers ---

    const requireUser = (req: FastifyRequest): AuthUser => {
        if (!req.authUser) throw new HttpError(401, "Unauthorized");
        return req.authUser;
    };

    const storeOf = (req: FastifyRequest) => services.store(requireUser(req).id);

    async function forward(req: FastifyRequest, reply: FastifyReply, store: UserNotesService, path: string, init: RequestInit = {}) {
        const res = await store.fetch(new Request(`${requestOrigin(req)}${path}`, init));
        return sendWebResponse(reply, res);
    }

    async function resolveNoteAccess(userId: string, userEmail: string | undefined, noteId: string, shareToken?: string) {
        const ownStore = services.store(userId);
        const check = await ownStore.fetch(new Request(`https://local/notes/${noteId}`, { method: "HEAD" }));
        if (!shareToken && check.status === 200) {
            return { store: ownStore, ownerId: userId, permission: "owner" as "owner" | "edit" | "view" };
        }
        if (shareToken && isValidShareToken(shareToken)) {
            const share = services.auth.shareByToken(shareToken);
            if (share && share.noteId === noteId) {
                if (!services.store(share.ownerId).getNoteMeta(noteId)) return null;
                if (share.ownerId === userId && check.ok) return { store: ownStore, ownerId: userId, permission: "owner" as const };
                if (share.sharedWithId ? share.sharedWithId !== userId :
                    share.sharedWithEmail && share.sharedWithEmail.toLowerCase() !== userEmail?.toLowerCase()) return null;
                if (share.permission === "collab") {
                    // A collaborator-only link grants no new access: it only lets
                    // someone who already has a share open the note in another
                    // browser, at the permission their share already carries.
                    const resolved = services.auth.resolveShareForUser(noteId, userId, userEmail);
                    if (resolved && resolved.ownerId === share.ownerId) {
                        const permission = resolved.permission === "view" ? "view" as const : "edit" as const;
                        return { store: services.store(resolved.ownerId), ownerId: resolved.ownerId, permission };
                    }
                    return null;
                }
                if (share.permission !== "view" && share.permission !== "edit") return null;
                recordShareVisit(share, shareToken, userId, userEmail);
                return { store: services.store(share.ownerId), ownerId: share.ownerId, permission: share.permission };
            }
        }
        if (shareToken) return null;
        const resolved = services.auth.resolveShareForUser(noteId, userId, userEmail);
        if (resolved && services.store(resolved.ownerId).getNoteMeta(noteId)) {
            return { store: services.store(resolved.ownerId), ownerId: resolved.ownerId, permission: resolved.permission as "owner" | "edit" | "view" };
        }
        return null;
    }

    function recordShareVisit(
        share: { noteId: string; ownerId: string; permission: string; sharedWithId: string | null; sharedWithEmail: string | null },
        token: string,
        userId: string,
        userEmail?: string | null,
    ) {
        if (!userId || (share.permission !== "view" && share.permission !== "edit")) return;
        if (share.sharedWithId === null && share.sharedWithEmail) {
            // An emailed invite that had no account yet binds to the
            // signed-in visitor whose email matches it, instead of
            // leaving a duplicate row.
            services.auth.claimPendingShare(token, userId, userEmail);
        } else if (!share.sharedWithEmail) {
            // A pure link share records the visitor as a collaborator.
            // An email-bound invite must not be duplicated as a second
            // token-less row for whoever opens it — access comes from
            // the matched email on the share itself.
            services.auth.ensureUserShare({
                noteId: share.noteId,
                ownerId: share.ownerId,
                userId,
                email: userEmail,
                permission: share.permission,
                sourceToken: token,
            });
        }
    }

    // Auth guard for the authenticated API surface (mirrors the Worker middleware).
    app.addHook("preHandler", async (req, reply) => {
        const path = (req.raw.url || "").split("?")[0];
        const guarded =
            path === "/api/search" ||
            path === "/api/folders" || path.startsWith("/api/folders/") ||
            path === "/api/notes" || path.startsWith("/api/notes/") ||
            path.startsWith("/api/notes-trash") ||
            path === "/api/media" || path.startsWith("/api/media/");
        if (!guarded) return;
        for (const value of Object.values((req.params as Record<string, unknown>) || {})) {
            if (typeof value === "string" && value.length > 0 && !isValidId(value)) {
                return reply.code(400).type("text/plain; charset=utf-8").send("Invalid id");
            }
        }
        const allowStreamToken = path === "/api/media" || path.startsWith("/api/media/");
        const session = await services.auth.getSession(toWebRequest(req), { allowStreamToken });
        if (!session) {
            return reply.code(401).send("Unauthorized");
        }
        req.authUser = { id: session.user.id, name: session.user.name, email: session.user.email };
    });

    app.setErrorHandler((err, _req, reply) => {
        if (err instanceof HttpError) {
            return reply.code(err.status).send(err.message);
        }
        const status = (err as any).statusCode || 500;
        if (status >= 500) console.error("[server] unhandled error:", err);
        return reply.code(status).send(status >= 500 ? "Internal Server Error" : (err as any).message);
    });

    // --- Public / SEO routes ---

    app.get("/api/health", async (req, reply) => {
        try {
            services.auth.ping();
            return reply.send({ status: "ok" });
        } catch (e) {
            req.log.error({ err: e }, "health check failed");
            return reply.code(503).send({ status: "unavailable" });
        }
    });

    app.get("/privacy", (req, reply) => {
        reply.type("text/html; charset=utf-8").send(renderPrivacyPage(detectLanguage(req.headers["accept-language"] as string)));
    });

    app.get("/.well-known/apple-app-site-association", (_req, reply) => {
        const teamId = process.env.APPLE_TEAM_ID;
        const bundleId = process.env.APPLE_APP_BUNDLE_IDENTIFIER;
        const appId = teamId && bundleId ? `${teamId}.${bundleId}` : null;
        reply.send({
            applinks: {
                apps: [],
                details: appId ? [{ appID: appId, paths: ["/auth/*", "/shared/*"] }] : [],
            },
            webcredentials: { apps: appId ? [appId] : [] },
        });
    });

    async function resolvePublicPage(username: string) {
        const profile = services.auth.profileByUsername(username);
        if (!profile) return null;
        return { profile, store: services.store(profile.user_id) };
    }

    const publicBaseUrl = (username: string) => `${publicOrigin()}/u/${username}`;

    app.get("/u/:username/rss", async (req, reply) => {
        const { username } = req.params as { username: string };
        const language = detectLanguage(req.headers["accept-language"] as string);
        const page = await resolvePublicPage(username);
        if (!page) return reply.code(404).type("text/plain; charset=utf-8").send(translate(language, "errors.notFound"));
        const key = `rss:${page.profile.user_id}:${language}:${page.store.publicRevision()}:${JSON.stringify(page.profile)}:${publicBaseUrl(username)}:${authBaseUrl()}`;
        return renderPublicCached(req, reply, key, "application/rss+xml; charset=utf-8", async () => {
            const notesRes = await page.store.fetch(new Request("https://local/public-notes"));
            const notes = await notesRes.json() as any[];
            return renderRSS(page.profile, notes, publicBaseUrl(username), language, authBaseUrl());
        });
    });

    app.get("/u/:username", async (req, reply) => {
        const { username } = req.params as { username: string };
        const language = detectLanguage(req.headers["accept-language"] as string);
        const page = await resolvePublicPage(username);
        if (!page) return reply.code(404).type("text/plain; charset=utf-8").send(translate(language, "errors.notFound"));
        const key = `page:${page.profile.user_id}:${language}:${page.store.publicRevision()}:${JSON.stringify(page.profile)}:${publicBaseUrl(username)}:${authBaseUrl()}`;
        return renderPublicCached(req, reply, key, "text/html; charset=utf-8", async () => {
            const notesRes = await page.store.fetch(new Request("https://local/public-notes"));
            const notes = await notesRes.json() as any[];
            return renderPublicPage(page.profile, notes, publicBaseUrl(username), language, authBaseUrl());
        });
    });

    app.get("/u/:username/:noteId", async (req, reply) => {
        const { username, noteId } = req.params as { username: string; noteId: string };
        const language = detectLanguage(req.headers["accept-language"] as string);
        const page = await resolvePublicPage(username);
        if (!page) return reply.code(404).type("text/plain; charset=utf-8").send(translate(language, "errors.notFound"));
        if (!isValidId(noteId)) return reply.code(404).type("text/plain; charset=utf-8").send(translate(language, "errors.notFound"));
        const noteRes = await page.store.fetch(new Request(`https://local/public-notes/${noteId}`));
        if (!noteRes.ok) return reply.code(404).type("text/plain; charset=utf-8").send(translate(language, "errors.notFound"));
        const note = await noteRes.json() as any;
        reply.header("Cache-Control", "public, no-cache").type("text/html; charset=utf-8").send(
            renderPublicNote(page.profile, note, publicBaseUrl(username), language, authBaseUrl())
        );
    });

    app.all("/u/*", (req, reply) => {
        const language = detectLanguage(req.headers["accept-language"] as string);
        reply.code(404).type("text/plain; charset=utf-8").send(translate(language, "errors.notFound"));
    });

    // --- Auth routes ---

    app.all("/api/auth/*", async (req, reply) => {
        const pathname = (req.raw.url || "").split("?")[0];

        if (pathname === "/api/auth/create-token" && req.method === "POST") {
            const webReq = toWebRequest(req);
            const session = await services.auth.getSession(webReq);
            if (!session) return reply.code(401).type("text/plain; charset=utf-8").send("Unauthorized");
            const sessionToken = getSessionCookie(webReq);
            if (!sessionToken) return reply.code(400).type("text/plain; charset=utf-8").send("No session");
            const token = crypto.randomUUID();
            services.auth.createPendingToken(token, sessionToken);
            return reply.send({ token });
        }

        if (pathname === "/api/auth/stream-token" && req.method === "POST") {
            const webReq = toWebRequest(req);
            const session = await services.auth.getSession(webReq);
            if (!session) return reply.code(401).type("text/plain; charset=utf-8").send("Unauthorized");
            const sessionToken = getSessionCookie(webReq);
            if (!sessionToken) return reply.code(400).type("text/plain; charset=utf-8").send("No session");
            return reply.send(services.auth.createStreamToken(sessionToken));
        }

        if (pathname === "/api/auth/exchange-token" && req.method === "POST") {
            const origin = req.headers.origin as string | undefined;
            if (origin && !allowedOrigins.has(origin)) {
                return reply.code(403).type("text/plain; charset=utf-8").send("Forbidden origin");
            }
            const body = (req.body ?? {}) as { token?: string };
            const token = typeof body.token === "string" ? body.token : undefined;
            if (!token) return reply.code(400).type("text/plain; charset=utf-8").send("Missing token");
            const sessionToken = services.auth.takePendingToken(token);
            if (!sessionToken) return reply.code(401).type("text/plain; charset=utf-8").send("Invalid or expired token");
            const cookieName = sessionCookieName();
            const secure = cookieName.startsWith("__Secure-") ? "Secure; " : "";
            return reply
                .header("Set-Cookie", `${cookieName}=${sessionToken}; Path=/; HttpOnly; ${secure}SameSite=Lax; Max-Age=604800`)
                .send({ ok: true, sessionToken });
        }

        if (pathname === "/api/auth/delete-account" && req.method === "DELETE") {
            const session = await services.auth.getSession(toWebRequest(req));
            if (!session) return reply.code(401).type("text/plain; charset=utf-8").send("Unauthorized");
            await services.deleteUserAccount(session.user.id as string);
            return reply.send({ ok: true });
        }

        const webReq = toWebRequest(req);
        const headerToken = req.headers["x-session-token"] as string | undefined;
        const cookie = webReq.headers.get("Cookie") || "";
        if (headerToken && !cookie.includes("session_token")) {
            const headers = new Headers(webReq.headers);
            headers.set("Cookie", `${sessionCookieName()}=${headerToken}`);
            const res = await services.auth.handle(new Request(webReq.url, { method: webReq.method, headers, body: req.rawBody ?? undefined }));
            return sendWebResponse(reply, res);
        }
        const res = await services.auth.handle(webReq);
        return sendWebResponse(reply, res);
    });

    // --- Notes API ---

    app.get("/api/notes/list", (req, reply) => forward(req, reply, storeOf(req), "/notes/list"));

    app.get("/api/search", async (req, reply) => {
        const query = req.query as { q?: string; limit?: string };
        const q = query.q || "";
        const limit = query.limit || "50";
        if (!q.trim()) return reply.send([]);
        const params = new URLSearchParams({ q, limit });
        return forward(req, reply, storeOf(req), `/notes/search?${params}`);
    });

    app.get("/api/notes", (req, reply) => forward(req, reply, storeOf(req), "/notes"));

    app.post("/api/notes", async (req, reply) => {
        const user = requireUser(req);
        const body = (req.body || {}) as any;
        const shareToken = (req.query as any).share as string | undefined;
        if (body.id !== undefined && !isValidId(body.id)) {
            return reply.code(400).type("text/plain; charset=utf-8").send("Invalid id");
        }

        if (shareToken && body.id) {
            const access = await resolveNoteAccess(user.id, user.email, body.id, shareToken);
            if (!access) return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
            if (access.permission === "view") return reply.code(403).type("text/plain; charset=utf-8").send("Read only");
            return forward(req, reply, access.store, "/notes", {
                method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
            });
        }

        return forward(req, reply, services.store(user.id), "/notes", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
    });

    app.get("/api/notes/:id", async (req, reply) => {
        const user = requireUser(req);
        const { id } = req.params as { id: string };
        const shareToken = (req.query as any).share as string | undefined;
        const access = await resolveNoteAccess(user.id, user.email, id, shareToken);
        if (!access) return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
        return forward(req, reply, access.store, `/notes/${id}`);
    });

    app.put("/api/notes/:id", async (req, reply) => {
        const user = requireUser(req);
        const { id } = req.params as { id: string };
        const shareToken = (req.query as any).share as string | undefined;
        const access = await resolveNoteAccess(user.id, user.email, id, shareToken);
        if (!access) return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
        if (access.permission === "view") return reply.code(403).type("text/plain; charset=utf-8").send("Read only");
        const parsed = (req.body ?? {}) as any;
        parsed.id = id;
        return forward(req, reply, access.store, "/notes", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed),
        });
    });

    app.delete("/api/notes/:id", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/notes/${id}`, { method: "DELETE" });
    });

    // Trash
    app.get("/api/notes-trash", (req, reply) => forward(req, reply, storeOf(req), "/notes/trash"));
    app.post("/api/notes/:id/restore", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/restore`, { method: "POST" });
    });
    app.delete("/api/notes/:id/permanent", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/permanent`, { method: "DELETE" });
    });

    app.post("/api/notes/:id/sessions", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/sessions`, { method: "POST" });
    });
    app.post("/api/notes/:id/sessions/:sessionId/finalize", (req, reply) => {
        const { id, sessionId } = req.params as { id: string; sessionId: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/sessions/${sessionId}/finalize`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req.body ?? {}),
        });
    });

    // Branches
    app.get("/api/notes/:id/branches", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/branches`);
    });
    app.post("/api/notes/:id/branches", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/branches`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req.body ?? {}),
        });
    });
    app.post("/api/notes/:id/branches/checkout", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/branches/checkout`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req.body ?? {}),
        });
    });
    app.delete("/api/notes/:id/branches/:branchId", (req, reply) => {
        const { id, branchId } = req.params as { id: string; branchId: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/branches/${branchId}`, { method: "DELETE" });
    });
    app.post("/api/notes/:id/branches/merge", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/branches/merge`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req.body ?? {}),
        });
    });

    // Tree
    app.get("/api/notes/:id/tree", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/tree`);
    });

    // History
    app.get("/api/notes/:id/history", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/history`);
    });
    app.get("/api/notes/:id/history/:versionId", (req, reply) => {
        const { id, versionId } = req.params as { id: string; versionId: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/history/${versionId}`);
    });
    app.post("/api/notes/:id/history/restore", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/history/restore`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req.body ?? {}),
        });
    });

    // Meta
    app.get("/api/notes/:id/meta", async (req, reply) => {
        const user = requireUser(req);
        const { id } = req.params as { id: string };
        const shareToken = (req.query as any).share as string | undefined;
        const access = await resolveNoteAccess(user.id, user.email, id, shareToken);
        if (!access) return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
        const res = await access.store.fetch(new Request(`https://local/notes/${id}/meta`));
        if (!res.ok) return sendWebResponse(reply, res);
        const meta = await res.json() as any;
        return reply.send({ ...meta, permission: access.permission });
    });

    // PATCH endpoints
    app.put("/api/notes/:id/folder", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/folder`, {
            method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req.body ?? {}),
        });
    });
    app.put("/api/notes/:id/sync-mode", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/sync-mode`, {
            method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req.body ?? {}),
        });
    });
    app.put("/api/notes/:id/favorite", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/notes/${id}/favorite`, {
            method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req.body ?? {}),
        });
    });

    // Publish / unpublish
    app.post("/api/notes/:id/publish", async (req, reply) => {
        const user = requireUser(req);
        const { id: noteId } = req.params as { id: string };
        const session = await services.auth.getSession(toWebRequest(req));
        if (!session || session.user.isAnonymous) return reply.code(403).type("text/plain; charset=utf-8").send("Sign in to publish notes");
        const { published } = (req.body ?? {}) as { published: boolean };
        if (typeof published !== "boolean") return reply.code(400).type("text/plain; charset=utf-8").send("Invalid published flag");
        // The notes store syncs media publication flags atomically after the
        // note state change succeeds; pre-marking media here leaked media when
        // publishing failed (e.g. blank note rejected with 409).
        return forward(req, reply, services.store(user.id), `/notes/${noteId}/published`, {
            method: "PATCH", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ published }),
        });
    });

    // --- Users API ---

    app.get("/api/users", async (req, reply) => {
        const session = await services.auth.getSession(toWebRequest(req));
        if (!session) return reply.code(401).type("text/plain; charset=utf-8").send("Unauthorized");
        const raw = ((req.query as any).ids as string | undefined) || "";
        const ids = raw.split(",").map((id) => id.trim()).filter(Boolean).slice(0, 50);
        if (ids.length === 0) return reply.send([]);
        return reply.send(services.auth.usersByIds(ids));
    });

    // --- Shares API ---

    app.post("/api/shares", async (req, reply) => {
        const webReq = toWebRequest(req);
        const session = await services.auth.getSession(webReq);
        if (!session) return reply.code(401).type("text/plain; charset=utf-8").send("Unauthorized");
        const { noteId, email, permission } = (req.body ?? {}) as { noteId: string; email?: string; permission?: string };
        if (!isValidId(noteId)) return reply.code(400).type("text/plain; charset=utf-8").send("Invalid noteId");
        if (email !== undefined && email !== null && (typeof email !== "string" || email.length > 254)) {
            return reply.code(400).type("text/plain; charset=utf-8").send("Invalid email");
        }
        const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
        const normalizedPermission = normalizeSharePermission(permission);

        const store = services.store(session.user.id);
        const check = await store.fetch(new Request(`https://local/notes/${noteId}`, { method: "HEAD" }));
        if (check.status !== 200) {
            const created = await store.fetch(new Request("https://local/notes", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: noteId, title: DEFAULT_NOTE_TITLE, content: "" }),
            }));
            if (!created.ok) return reply.code(500).type("text/plain; charset=utf-8").send("Failed to create note");
        }

        if (!store.getNoteMeta(noteId)) return reply.code(404).send();
        const shareToken = crypto.randomUUID();
        let sharedWithId: string | null = null;
        if (normalizedEmail) {
            const user = services.auth.userByEmail(normalizedEmail);
            if (user) sharedWithId = user.id;
        }

        const data = services.auth.createShare({
            noteId,
            ownerId: session.user.id,
            email: normalizedEmail || null,
            userId: sharedWithId,
            permission: normalizedPermission,
            token: shareToken,
        });
        return reply.send({ ...data, shareToken });
    });

    app.get("/api/shares", async (req, reply) => {
        const session = await services.auth.getSession(toWebRequest(req));
        if (!session) return reply.code(401).type("text/plain; charset=utf-8").send("Unauthorized");
        const noteId = (req.query as any).noteId as string | undefined;
        if (!noteId) return reply.code(400).type("text/plain; charset=utf-8").send("Missing noteId");
        if (!isValidId(noteId)) return reply.code(400).type("text/plain; charset=utf-8").send("Invalid noteId");
        return reply.send(services.auth.sharesForNote(noteId, session.user.id));
    });

    app.patch("/api/shares/:id", async (req, reply) => {
        const session = await services.auth.getSession(toWebRequest(req));
        if (!session) return reply.code(401).send();
        const { id } = req.params as { id: string };
        const { permission } = (req.body ?? {}) as { permission?: string };
        if (!isValidId(id) || (permission !== "view" && permission !== "edit" && permission !== "collab")) return reply.code(400).send();
        const ownerId = session.user.id;
        const link = services.auth.changeLinkPermission(id, ownerId, permission);
        if (!link) return reply.code(404).send();
        for (const ws of services.hub.byNote(ownerId, link.noteId)) {
            const meta = services.hub.meta(ws);
            if (!meta || meta.userId === ownerId) continue;
            if (meta.shareToken && meta.shareToken !== link.token && services.auth.shareByToken(meta.shareToken)?.permission !== "collab") continue;
            meta.permission = "revoked";
            ws.close(4000, "permission-changed");
        }
        return reply.send({ ok: true });
    });

    app.delete("/api/shares/:id", async (req, reply) => {
        const session = await services.auth.getSession(toWebRequest(req));
        if (!session) return reply.code(401).type("text/plain; charset=utf-8").send("Unauthorized");
        const { id } = req.params as { id: string };
        if (!isValidId(id)) return reply.code(400).type("text/plain; charset=utf-8").send("Invalid share id");
        const ownerId = session.user.id;
        const removed = services.auth.deleteShare(id, ownerId);
        if (removed) {
            const recipients = new Set<string>();
            if (removed.sharedWithId) recipients.add(removed.sharedWithId);
            if (removed.token) {
                // Email invites also carry a token, so only a pure link share
                // cascades to the collaborator rows that joined through it.
                if (!removed.sharedWithId && !removed.sharedWithEmail) {
                    for (const userId of services.auth.deleteLinkJoinedShares(removed.noteId, ownerId, removed.token)) {
                        recipients.add(userId);
                    }
                }
                services.hub.revokeShareToken(ownerId, removed.noteId, removed.token, 4403, "share-revoked");
            }
            for (const userId of recipients) {
                if (userId === ownerId) continue;
                if (services.auth.sharesWithNoteAccess(removed.noteId, ownerId, userId)) continue;
                services.hub.revokeUserNote(ownerId, removed.noteId, userId, 4403, "share-revoked");
            }
        }
        return reply.send({ ok: true });
    });

    app.get("/api/shared-by-me", async (req, reply) => {
        const session = await services.auth.getSession(toWebRequest(req));
        if (!session) return reply.code(401).send();
        const owner = session.user.id;
        const shares = services.auth.sharedByMe(owner);
        if (!shares.length) return reply.send([]);
        const active = services.store(owner).activeNoteIds();
        return reply.send(shares.filter(row => active.has(row.id)));
    });

    app.get("/api/shared-with-me", async (req, reply) => {
        const session = await services.auth.getSession(toWebRequest(req));
        if (!session) return reply.code(401).type("text/plain; charset=utf-8").send("Unauthorized");
        const shares = services.auth.sharedWithMe(session.user.id, session.user.email);
        const notes = shares.map((s: any) => {
            if (!isValidId(s.note_id) || !isValidId(s.owner_id)) return null;
            const meta = services.store(s.owner_id).getNoteMeta(s.note_id);
            if (!meta) return null;
            return { ...meta, owner_name: s.owner_name, permission: s.permission, shared_at: s.created_at };
        });
        return reply.send(notes.filter(Boolean));
    });

    const ogImageCache = new Map<string, Buffer>();
    const ogImageInFlight = new Map<string, Promise<Buffer>>();
    function rememberOgImage(key: string, png: Buffer) {
        ogImageCache.delete(key);
        ogImageCache.set(key, png);
        while (ogImageCache.size > 64) {
            const oldest = ogImageCache.keys().next().value;
            if (!oldest) break;
            ogImageCache.delete(oldest);
        }
    }

    app.get("/api/shared/:token/og-image.png", async (req, reply) => {
        const { token } = req.params as { token: string };
        const language = detectLanguage(req.headers["accept-language"] as string);
        if (!isValidShareToken(token)) return reply.code(404).type("text/plain; charset=utf-8").send(translate(language, "errors.notFound"));
        const share = services.auth.shareByToken(token);
        if (!share || !canPreviewShare(share)) return reply.code(404).type("text/plain; charset=utf-8").send(translate(language, "errors.notFound"));

        const noteRes = await services.store(share.ownerId).fetch(new Request(`https://local/notes/${share.noteId}`));
        if (!noteRes.ok) return reply.code(404).type("text/plain; charset=utf-8").send(translate(language, "errors.notFound"));
        const note = await noteRes.json() as any;
        const cacheKey = `${share.ownerId}:${share.noteId}:${note.updated_at ?? ""}:${language}:${publicOrigin()}:${authBaseUrl()}`;
        let png = ogImageCache.get(cacheKey);
        if (png) {
            ogImageCache.delete(cacheKey);
            ogImageCache.set(cacheKey, png);
        } else {
            let pending = ogImageInFlight.get(cacheKey);
            if (!pending) {
                pending = generateOgImage(publicNoteTitle(note), note.content || "", `${publicOrigin()}/logo.png`, language)
                    .then((rendered) => {
                        const buffer = Buffer.from(rendered);
                        rememberOgImage(cacheKey, buffer);
                        return buffer;
                    })
                    .finally(() => { ogImageInFlight.delete(cacheKey); });
                ogImageInFlight.set(cacheKey, pending);
            }
            png = await pending;
        }
        return reply.type("image/png").header("Cache-Control", "public, no-cache").send(png);
    });

    app.get("/api/shared/:token", async (req, reply) => {
        const { token } = req.params as { token: string };
        const language = detectLanguage(req.headers["accept-language"] as string);
        if (!isValidShareToken(token)) return reply.code(404).type("text/plain; charset=utf-8").send(translate(language, "errors.invalidShareLink"));
        const accept = (req.headers.accept as string) || "";
        const session = accept.includes("application/json") ? await services.auth.getSession(toWebRequest(req)) : null;
        const share = services.auth.shareByToken(token);
        if (!share || !services.store(share.ownerId).getNoteMeta(share.noteId)) {
            return reply.code(404).type("text/plain; charset=utf-8").send(translate(language, "errors.invalidShareLink"));
        }
        if (accept.includes("application/json")) {
            // A signed-in visitor opening an invite link becomes a collaborator
            // so the note appears in both sides' share lists.
            if (session?.user?.id) {
                recordShareVisit(share, token, session.user.id, session.user.email);
            }
            return reply.send({ noteId: share.noteId, token });
        }

        const preview = canPreviewShare(share);
        const noteRes = preview ? await services.store(share.ownerId).fetch(new Request(`https://local/notes/${share.noteId}`)) : null;
        let title = translate(language, "public.sharedNote");
        if (noteRes?.ok) {
            const note = await noteRes.json() as any;
            title = publicDisplayTitle(publicNoteTitle(note), language);
        }

        const ogImageUrl = `${authBaseUrl()}/api/shared/${token}/og-image.png`;
        const redirectUrl = `${publicOrigin()}/note/${share.noteId}?share=${token}`;
        const safeOgImageUrl = escapeAttr(ogImageUrl);

        reply.type("text/html; charset=utf-8").send(`<!DOCTYPE html>
<html lang="${languageLocales[language]}"><head>
<meta charset="utf-8">
<meta property="og:title" content="${escapeAttr(title)}">
<meta property="og:description" content="${escapeAttr(translate(language, "public.sharedViaApp"))}">
${!preview ? "" : `<meta property="og:image" content="${safeOgImageUrl}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeAttr(title)}">
<meta name="twitter:image" content="${safeOgImageUrl}">`}
<meta http-equiv="refresh" content="0;url=${escapeAttr(redirectUrl)}">
<title>${escapeAttr(title)} — ${translate(language, "common.appName")}</title>
</head><body>
<p>${escapeAttr(translate(language, "public.redirecting"))}</p>
<script>location.replace(${escapeJsonForHtml(redirectUrl)})</script>
</body></html>`);
    });

    // --- Profile API ---

    app.post("/api/profile", async (req, reply) => {
        const session = await services.auth.getSession(toWebRequest(req));
        if (!session) return reply.code(401).type("text/plain; charset=utf-8").send("Unauthorized");
        if (session.user.isAnonymous) return reply.code(403).type("text/plain; charset=utf-8").send("Sign in to set up a public page");
        const body = (req.body ?? {}) as any;
        services.auth.updateProfile({
            userId: session.user.id,
            username: body.username,
            pageTitle: body.pageTitle,
            pageDescription: body.pageDescription,
            font: body.font,
            colorMode: body.colorMode,
        });
        return reply.send({ ok: true });
    });

    app.get("/api/profile", async (req, reply) => {
        const session = await services.auth.getSession(toWebRequest(req));
        if (!session) return reply.code(401).type("text/plain; charset=utf-8").send("Unauthorized");
        const data = services.auth.getProfile(session.user.id);
        if (!data) {
            return reply.send({
                userId: session.user.id, username: null, pageTitle: "My Notes",
                pageDescription: "", font: "serif", colorMode: "light",
            });
        }
        return reply.send({
            userId: data.user_id || session.user.id,
            username: data.username,
            pageTitle: data.page_title || "My Notes",
            pageDescription: data.page_description || "",
            font: data.font || "serif",
            colorMode: data.color_mode || "light",
        });
    });

    // --- Media API ---

    type MediaItem = { id: string; mime_type: string; r2_key: string; size?: number };

    async function findMediaItem(store: UserNotesService, id: string): Promise<MediaItem | null> {
        const res = await store.fetch(new Request(`https://local/media/${id}`));
        if (!res.ok) return null;
        return await res.json() as MediaItem;
    }

    function parseSingleRange(header: string, total: number): { start: number; end: number } | "invalid" | null {
        const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
        if (!match) return "invalid";
        const [, startRaw, endRaw] = match;
        if (!startRaw && !endRaw) return "invalid";
        if (!startRaw) {
            const suffix = Number(endRaw);
            if (!Number.isFinite(suffix) || suffix <= 0) return "invalid";
            return { start: Math.max(0, total - suffix), end: total - 1 };
        }
        const start = Number(startRaw);
        const end = endRaw === "" ? total - 1 : Math.min(Number(endRaw), total - 1);
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end || start >= total) return "invalid";
        return { start, end };
    }

    async function sendMediaFile(
        req: FastifyRequest,
        reply: FastifyReply,
        item: MediaItem,
        cacheControl: string,
    ) {
        const etag = `"${item.id}"`;
        if (req.headers["if-none-match"] === etag) {
            return reply.code(304).header("ETag", etag).header("Cache-Control", cacheControl).send();
        }
        const total = Number(item.size) || 0;
        let range: { start: number; end: number } | null = null;
        if (total > 0 && req.headers.range) {
            const parsed = parseSingleRange(req.headers.range, total);
            if (parsed === "invalid") {
                return reply.code(416).header("Content-Range", `bytes */${total}`).send();
            }
            range = parsed;
        }

        if (services.storage.open) {
            const stream = await services.storage.open(item.r2_key, range || undefined);
            if (!stream) return reply.code(404).type("text/plain; charset=utf-8").send("File not found");
            const headers = {
                "Cache-Control": cacheControl,
                "Content-Security-Policy": MEDIA_CSP,
                "Accept-Ranges": "bytes",
                "ETag": etag,
            };
            if (range) {
                return reply.code(206).type(item.mime_type)
                    .headers(headers)
                    .header("Content-Length", String(stream.contentLength))
                    .header("Content-Range", `bytes ${range.start}-${range.end}/${total}`)
                    .send(stream.stream);
            }
            return reply.code(200).type(item.mime_type)
                .headers(headers)
                .header("Content-Length", String(total || stream.contentLength))
                .send(stream.stream);
        }

        const obj = await services.storage.get(item.r2_key);
        if (!obj) return reply.code(404).type("text/plain; charset=utf-8").send("File not found");
        const bytes = obj.bytes();
        const headers = {
            "Cache-Control": cacheControl,
            "Content-Security-Policy": MEDIA_CSP,
            "Accept-Ranges": "bytes",
            "ETag": etag,
        };
        if (range) {
            const slice = bytes.subarray(range.start, range.end + 1);
            return reply.code(206).type(item.mime_type)
                .headers(headers)
                .header("Content-Length", String(slice.length))
                .header("Content-Range", `bytes ${range.start}-${range.end}/${total || bytes.length}`)
                .send(slice);
        }
        return reply.code(200).type(item.mime_type)
            .headers(headers)
            .header("Content-Length", String(bytes.length))
            .send(bytes);
    }

    const mediaNotFound = (reply: FastifyReply) =>
        reply.code(404).type("text/plain; charset=utf-8").send("Not found");
    const PRIVATE_MEDIA_CACHE = "private, no-cache";
    const PUBLIC_MEDIA_CACHE = "public, no-cache";

    app.get("/api/media", (req, reply) => forward(req, reply, storeOf(req), "/media"));

    app.post("/api/media", async (req, reply) => {
        const user = requireUser(req);
        let fileBuf: Buffer | null = null;
        let filename = "file";
        let mime = "application/octet-stream";
        let width: number | undefined;
        let height: number | undefined;
        let noteId: string | undefined;
        let shareToken: string | undefined;
        try {
            for await (const part of req.parts()) {
                if (part.type === "file") {
                    fileBuf = await part.toBuffer();
                    filename = part.filename;
                    mime = (part.mimetype || "application/octet-stream").split(";")[0]!.trim().toLowerCase();
                } else if (part.fieldname === "noteId") {
                    noteId = String(part.value);
                } else if (part.fieldname === "share") {
                    shareToken = String(part.value);
                } else if (part.fieldname === "width") {
                    width = parseInt(String(part.value), 10) || undefined;
                } else if (part.fieldname === "height") {
                    height = parseInt(String(part.value), 10) || undefined;
                }
            }
        } catch (e: any) {
            if (e?.code === "FST_REQ_FILE_TOO_LARGE") return reply.code(413).type("text/plain; charset=utf-8").send("File too large (max 50MB)");
            throw e;
        }
        if (!fileBuf) return reply.code(400).type("text/plain; charset=utf-8").send("No file provided");
        if (fileBuf.length > 50 * 1024 * 1024) return reply.code(413).type("text/plain; charset=utf-8").send("File too large (max 50MB)");

        const ext = ALLOWED_UPLOAD_TYPES[mime];
        if (!ext) {
            return reply.code(415).type("text/plain; charset=utf-8").send("Unsupported file type");
        }
        const uploaded = fileBuf;

        if ((noteId !== undefined && !isValidId(noteId)) || (shareToken !== undefined && (!noteId || !isValidShareToken(shareToken)))) {
            return reply.code(400).send();
        }
        const access = noteId ? await resolveNoteAccess(user.id, user.email, noteId, shareToken) : null;
        if (shareToken && !access) return reply.code(404).send();
        if (access?.permission === "view") return reply.code(403).send();
        const ownerId = access?.ownerId ?? user.id;
        return withUploadLock(ownerId, async () => {
            const store = services.store(ownerId);
            if (ownerId !== user.id && noteId) {
                const current = await resolveNoteAccess(user.id, user.email, noteId, shareToken);
                if (current?.permission !== "edit" || current.ownerId !== ownerId || !store.getNoteMeta(noteId)) return reply.code(403).send();
            }
            const listRes = await store.fetch(new Request("https://local/media"));
            const items = await listRes.json() as { size?: number }[];
            const used = items.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
            if (used + uploaded.length > userStorageQuotaBytes()) {
                return reply.code(413).type("text/plain; charset=utf-8").send("Storage quota exceeded");
            }

            const id = crypto.randomUUID();
            const r2Key = `${ownerId}/${id}.${ext}`;
            const type = mime.startsWith("video/") ? "video" : mime === "application/pdf" ? "pdf" : "image";
            await services.storage.put(r2Key, uploaded, { httpMetadata: { contentType: mime } });
            try {
                const res = await store.fetch(new Request("https://local/media", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ id, type, filename, r2_key: r2Key, mime_type: mime, size: uploaded.length, width, height }),
                }));
                if (!res.ok) {
                    await services.storage.delete(r2Key).catch((e) => console.error("Failed to clean up media object:", e));
                }
                return sendWebResponse(reply, res);
            } catch (e) {
                await services.storage.delete(r2Key).catch((cleanupError) => console.error("Failed to clean up media object:", cleanupError));
                throw e;
            }
        });
    });

    app.delete("/api/media/:id", async (req, reply) => {
        const { id } = req.params as { id: string };
        const store = storeOf(req);
        const res = await store.fetch(new Request(`https://local/media/${id}`, { method: "DELETE" }));
        const data = await res.json().catch(() => null) as any;
        if (data?.r2_key) {
            await services.storage.delete(data.r2_key);
        }
        return reply.send({ ok: true });
    });

    app.post("/api/media/:id/publish", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/media/${id}/published`, {
            method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req.body ?? {}),
        });
    });

    app.patch("/api/media/:id/caption", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/media/${id}/caption`, {
            method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req.body ?? {}),
        });
    });

    app.get("/api/media/:id/file", async (req, reply) => {
        const user = requireUser(req);
        const { id } = req.params as { id: string };
        const shareToken = (req.query as any).share as string | undefined;

        const ownItem = await findMediaItem(services.store(user.id), id);
        if (ownItem) return sendMediaFile(req, reply, ownItem, PRIVATE_MEDIA_CACHE);
        if (shareToken && isValidShareToken(shareToken)) {
            const share = services.auth.shareByToken(shareToken);
            if (share) {
                const access = await resolveNoteAccess(user.id, user.email, share.noteId, shareToken);
                if (!access) return mediaNotFound(reply);
                const ownerStore = access.store;
                const item = await findMediaItem(ownerStore, id);
                if (item && ownerStore.noteReferencesMedia(share.noteId, id)) {
                    return sendMediaFile(req, reply, item, PRIVATE_MEDIA_CACHE);
                }
            }
        }

        // Media referenced by a note shared with this user (collaborators / link
        // visitors recorded through /api/shared/:token or resolveNoteAccess).
        const shared = services.auth.sharedWithMe(user.id, user.email);
        const sharedNotesByOwner = new Map<string, string[]>();
        for (const row of shared as { owner_id: string; note_id: string }[]) {
            if (row.owner_id === user.id) continue;
            const noteIds = sharedNotesByOwner.get(row.owner_id) || [];
            noteIds.push(row.note_id);
            sharedNotesByOwner.set(row.owner_id, noteIds);
        }
        for (const [ownerId, noteIds] of sharedNotesByOwner) {
            const ownerStore = services.store(ownerId);
            const item = await findMediaItem(ownerStore, id);
            if (!item) continue;
            if (!noteIds.some((noteId) => ownerStore.noteReferencesMedia(noteId, id))) continue;
            return sendMediaFile(req, reply, item, PRIVATE_MEDIA_CACHE);
        }
        return mediaNotFound(reply);
    });

    // Public media file serving (no auth)
    app.get("/api/public/:userId/media/:id/file", async (req, reply) => {
        const { userId, id } = req.params as { userId: string; id: string };
        if (!isValidId(userId) || !isValidId(id) || !services.auth.userExists(userId)) return mediaNotFound(reply);
        const store = services.store(userId);
        const res = await store.fetch(new Request(`https://local/public-media/${id}`));
        if (!res.ok) return mediaNotFound(reply);
        const item = await res.json() as MediaItem;
        return sendMediaFile(req, reply, item, PUBLIC_MEDIA_CACHE);
    });

    // --- Folders API ---

    app.get("/api/folders", (req, reply) => forward(req, reply, storeOf(req), "/folders"));
    app.post("/api/folders", (req, reply) => forward(req, reply, storeOf(req), "/folders", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req.body ?? {}),
    }));
    app.delete("/api/folders/:id", (req, reply) => {
        const { id } = req.params as { id: string };
        return forward(req, reply, storeOf(req), `/folders/${id}`, { method: "DELETE" });
    });

    // --- Public API (no auth) ---

    app.get("/api/public/:userId/notes", async (req, reply) => {
        const { userId } = req.params as { userId: string };
        if (!isValidId(userId) || !services.auth.userExists(userId)) {
            return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
        }
        const res = await services.store(userId).fetch(new Request("https://local/public-notes"));
        return sendWebResponse(reply, res);
    });

    app.get("/api/public/:userId/profile", async (req, reply) => {
        const { userId } = req.params as { userId: string };
        if (!isValidId(userId) || !services.auth.userExists(userId)) {
            return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
        }
        const data = services.auth.getProfile(userId);
        if (!data) return reply.send({ pageTitle: "Notes", pageDescription: "" });
        return reply.send(data);
    });

    // --- Shared note crawler page ---

    app.get("/shared/:token", async (req, reply) => {
        const { token } = req.params as { token: string };
        const language = detectLanguage(req.headers["accept-language"] as string);
        const share = isValidShareToken(token) ? services.auth.shareByToken(token) : null;
        const indexHtml = readIndexHtml();
        if (indexHtml === null) return reply.code(404).type("text/plain; charset=utf-8").send("Frontend build not found");
        let html = indexHtml.replace(/<html lang="[^"]*"/, () => `<html lang="${languageLocales[language]}"`);

        if (share && canPreviewShare(share)) {
            const noteRes = await services.store(share.ownerId).fetch(new Request(`https://local/notes/${share.noteId}`));
            let title = translate(language, "public.sharedNote");
            if (noteRes.ok) {
                const note = await noteRes.json() as any;
                title = publicDisplayTitle(publicNoteTitle(note), language);
            }
            const safeOgImageUrl = escapeAttr(`${authBaseUrl()}/api/shared/${token}/og-image.png`);
            const safeTitle = escapeAttr(title);
            html = html
                .replace(/<meta property="og:title"[^>]*>/, () => `<meta property="og:title" content="${safeTitle}">`)
                .replace(/<meta property="og:description"[^>]*>/, () => `<meta property="og:description" content="${escapeAttr(translate(language, "public.sharedViaApp"))}">`)
                .replace(/<meta property="og:image"[^>]*>/, () => `<meta property="og:image" content="${safeOgImageUrl}">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta name="twitter:card" content="summary_large_image">\n<meta name="twitter:title" content="${safeTitle}">\n<meta name="twitter:image" content="${safeOgImageUrl}">`)
                .replace(/<title>[^<]*<\/title>/, () => `<title>${safeTitle} — ${translate(language, "common.appName")}</title>`);
        }
        return reply.type("text/html; charset=utf-8").send(html);
    });

    // --- Static assets + SPA fallback ---

    app.setNotFoundHandler(async (req, reply) => {
        if (req.method !== "GET" && req.method !== "HEAD") {
            return reply.code(404).send("Not found");
        }
        let pathname: string;
        try {
            pathname = decodeURIComponent((req.raw.url || "/").split("?")[0]);
        } catch {
            return reply.code(400).send("Bad request");
        }
        const lastSegment = pathname.split("/").pop() || "";
        const filePath = resolve(distDir, pathname.replace(/^\/+/, ""));
        if (lastSegment.includes(".")) {
            if ((filePath === distDir || filePath.startsWith(distDir + sep)) && existsSync(filePath) && statSync(filePath).isFile()) {
                return reply.sendFile(relative(distDir, filePath), distDir);
            }
            return reply.code(404).send("Not found");
        }
        const indexHtml = readIndexHtml();
        if (indexHtml === null) {
            return reply.code(404).send("Frontend build not found. Use the Vite dev server (5174) or run the build first.");
        }
        return reply.type("text/html; charset=utf-8").header("Cache-Control", "no-cache").send(indexHtml);
    });

    // --- WebSocket sync endpoint ---

    const wss = new WebSocketServer({ noServer: true });
    app.server.on("upgrade", async (rawReq, socket, head) => {
        const url = new URL(rawReq.url || "/", `http://${rawReq.headers.host}`);
        if (url.pathname !== "/api/sync") {
            socket.destroy();
            return;
        }
        const reject = (status: number, message: string) => {
            socket.write(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Length: ${message.length}\r\n\r\n${message}`);
            socket.destroy();
        };
        try {
            const headers = new Headers();
            for (const [key, value] of Object.entries(rawReq.headers)) {
                if (value === undefined || key === "connection" || key === "upgrade" || key === "content-length") continue;
                if (Array.isArray(value)) value.forEach((v) => headers.append(key, v));
                else headers.set(key, value);
            }
            const origin = rawReq.headers.origin;
            if (origin && !allowedOrigins.has(origin)) return reject(403, "Forbidden");
            const request = new Request(url.toString(), { headers });
            const session = await services.auth.getSession(request, { allowStreamToken: true });
            if (!session) return reject(401, "Unauthorized");

            const noteId = url.searchParams.get("noteId");
            if (!noteId || !isValidId(noteId)) return reject(400, "Invalid noteId");
            const shareToken = url.searchParams.get("share") || undefined;
            if (shareToken && !isValidShareToken(shareToken)) return reject(400, "Invalid share token");
            const userId = session.user.id as string;
            const userEmail = session.user.email as string | undefined;
            const userName = session.user.name || "Anonymous";

            let access = await resolveNoteAccess(userId, userEmail, noteId, shareToken);
            if (!access) {
                if (shareToken || url.searchParams.get("shared") === "1" || services.store(userId).isTrashed(noteId)) {
                    // The link was revoked while this viewer was offline. Complete
                    // the upgrade and close 4403 so the client stops retrying and
                    // shows the revoked state instead of a bare 403.
                    wss.handleUpgrade(rawReq, socket, head, (ws) => {
                        try { ws.close(4403, "share-revoked"); } catch {}
                    });
                    return;
                }
                // New notes are created client-side and only hit the store on
                // first save, so the editor may connect before the row exists.
                // Scope this fallback strictly to the caller's own store: it
                // never points at another user's note, and a note that belongs
                // to someone else stays inaccessible until shared.
                access = { store: services.store(userId), ownerId: userId, permission: "owner" as const };
            }

            wss.handleUpgrade(rawReq, socket, head, (ws) => {
                access!.store.attachWebSocket(ws, noteId, access!.permission, userId, shareToken);
            });
        } catch (e) {
            console.error("[ws] upgrade failed:", e);
            try { socket.destroy(); } catch {}
        }
    });

    return app;
}
