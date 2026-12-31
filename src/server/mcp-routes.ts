import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { contactEmail } from "../lib/account-profile";
import { OAuthError, redirectHost } from "./ai-connections";
import { publicOrigin } from "./config";
import { handleMcpMessage } from "./mcp-tools";
import type { RateLimiter } from "./rate-limit";
import type { Services } from "./services";

type Options = {
    services: Services;
    shares: import("./mcp-tools").ShareActions;
    uploadImage: (ownerId: string, bytes: Buffer) => Promise<Response>;
    limiter: RateLimiter;
    allowedOrigins: Set<string>;
    getSession: (req: FastifyRequest) => Promise<{ user: any } | null>;
};

/** MCP endpoint for the user's own AI tools, plus the OAuth flow that connects them. */
export async function mcpRoutes(app: FastifyInstance, { services, limiter, allowedOrigins, getSession, uploadImage, shares }: Options) {
    const origin = new URL(publicOrigin()).origin;
    const { connections } = services.auth;

    app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_req, body, done) => {
        done(null, Object.fromEntries(new URLSearchParams(String(body))));
    });

    app.setErrorHandler((error, _req, reply) => {
        if (error instanceof OAuthError) {
            return reply.code(error.status).send({ error: error.code, error_description: error.message });
        }
        throw error;
    });

    function limited(reply: FastifyReply, key: string, limit: number, windowMs = 60_000) {
        const { allowed, retryAfterSeconds } = limiter.consume(key, limit, windowMs);
        if (!allowed) reply.code(429).header("Retry-After", String(retryAfterSeconds)).send({ error: "too_many_requests" });
        return !allowed;
    }

    // --- Discovery ---

    const resource = { resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: ["notes"], bearer_methods_supported: ["header"] };
    app.get("/.well-known/oauth-protected-resource", async () => resource);
    app.get("/.well-known/oauth-protected-resource/mcp", async () => resource);
    app.get("/.well-known/oauth-authorization-server", async () => ({
        issuer: origin,
        authorization_endpoint: `${origin}/connect`,
        token_endpoint: `${origin}/oauth/token`,
        registration_endpoint: `${origin}/oauth/register`,
        revocation_endpoint: `${origin}/oauth/revoke`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
        revocation_endpoint_auth_methods_supported: ["none"],
        scopes_supported: ["notes"],
        authorization_response_iss_parameter_supported: true,
    }));
    app.get("/.well-known/*", async (_req, reply) => reply.code(404).send({ error: "not_found" }));

    // --- Requests from the AI tool ---

    app.post("/oauth/register", { bodyLimit: 16 * 1024 }, async (req, reply) => {
        if (limited(reply, `ai-register:${req.ip}`, 30, 3_600_000)) return reply;
        const client = connections.register((req.body ?? {}) as Record<string, unknown>);
        return reply.code(201).header("Cache-Control", "no-store").send({
            client_id: client.id,
            client_id_issued_at: Math.floor(Date.now() / 1000),
            client_name: client.name,
            redirect_uris: client.redirectUris,
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            token_endpoint_auth_method: "none",
        });
    });

    app.post("/oauth/token", { bodyLimit: 16 * 1024 }, async (req, reply) => {
        if (limited(reply, `ai-token:${req.ip}`, 60)) return reply;
        const input = (req.body ?? {}) as Record<string, unknown>;
        reply.header("Cache-Control", "no-store");
        if (input.grant_type === "authorization_code") return connections.exchangeCode(input);
        if (input.grant_type === "refresh_token") return connections.refresh(input);
        throw new OAuthError("unsupported_grant_type", "Unsupported grant_type");
    });

    app.post("/oauth/revoke", { bodyLimit: 16 * 1024 }, async (req, reply) => {
        if (limited(reply, `ai-token:${req.ip}`, 60)) return reply;
        const { token } = (req.body ?? {}) as Record<string, unknown>;
        if (typeof token === "string") connections.revokeToken(token);
        return reply.send({});
    });

    app.route({
        method: ["GET", "POST", "DELETE"],
        url: "/mcp",
        bodyLimit: 1024 * 1024,
        handler: async (req, reply) => {
            if (limited(reply, `mcp-ip:${req.ip}`, 600)) return reply;
            const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
            const connection = token ? connections.authenticate(token) : null;
            if (!connection) {
                const metadata = `resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`;
                return reply.code(401)
                    .header("WWW-Authenticate", `Bearer ${token ? 'error="invalid_token", ' : ""}${metadata}`)
                    .send({ error: token ? "invalid_token" : "unauthorized" });
            }
            if (req.method !== "POST") return reply.code(405).header("Allow", "POST").send({ error: "method_not_allowed" });
            if (limited(reply, `mcp:${connection.id}`, 120)) return reply;
            const response = await handleMcpMessage(req.body, () => services.store(connection.userId), origin, connection,
                (tool, ok, noteId) => connections.recordActivity(connection.id, tool, ok, noteId), bytes => uploadImage(connection.userId, bytes), shares);
            reply.header("Cache-Control", "no-store");
            return response ? reply.send(response) : reply.code(202).send();
        },
    });

    // --- Requests from the Lutra page, using the user's session ---

    async function pageUser(req: FastifyRequest, reply: FastifyReply) {
        reply.header("Cache-Control", "no-store");
        if (req.method !== "GET" && !allowedOrigins.has(req.headers.origin ?? "")) {
            reply.code(403).send({ error: "forbidden" });
            return null;
        }
        const session = await getSession(req);
        if (!session) reply.code(401).send({ error: "unauthorized" });
        return session?.user as { id: string; name: string; email: string; isAnonymous?: boolean } | undefined ?? null;
    }

    app.get("/api/ai/authorize", async (req, reply) => {
        const user = await pageUser(req, reply);
        if (!user) return reply;
        const request = connections.checkRequest(req.query as Record<string, unknown>);
        return {
            folders: services.store(user.id).folderOptions(),
            client: request.client.name,
            host: redirectHost(request.redirectUri),
            account: {
                name: user.name, email: contactEmail(user.email),
                temporary: Boolean(user.isAnonymous), notes: services.store(user.id).activeNoteIds().size,
            },
        };
    });

    app.post("/api/ai/authorize", async (req, reply) => {
        const user = await pageUser(req, reply);
        if (!user) return reply;
        const { approve, canEdit, canCreate = true, canCreateFolder, canUpload, canShare, folderId = null } = (req.body ?? {}) as Record<string, unknown>;
        const request = connections.checkRequest(req.query as Record<string, unknown>);
        const redirect = new URL(request.redirectUri);
        if (approve === true && folderId !== null && (typeof folderId !== "string" || !folderId || !services.store(user.id).getFolder(folderId))) {
            return reply.code(400).send({ error: "invalid_folder" });
        }
        if (approve === true) redirect.searchParams.set("code", connections.createCode(request, user.id, canEdit === true, canCreate === true,
            !folderId && canCreateFolder === true, canUpload === true, canShare === true, typeof folderId === "string" ? folderId : null));
        else redirect.searchParams.set("error", "access_denied");
        if (request.state !== undefined) redirect.searchParams.set("state", request.state);
        redirect.searchParams.set("iss", origin);
        return { redirect: redirect.href };
    });

    app.get("/api/ai/connections", async (req, reply) => {
        const user = await pageUser(req, reply);
        if (!user) return reply;
        const store = services.store(user.id);
        return connections.list(user.id).map(item => ({ ...item, folderName: item.folderId ? store.getFolder(item.folderId)?.name ?? null : null }));
    });

    app.get("/api/ai/endpoint", async (req, reply) => {
        const user = await pageUser(req, reply);
        return user ? { url: resource.resource } : reply;
    });

    app.patch("/api/ai/connections/:id", async (req, reply) => {
        const user = await pageUser(req, reply);
        if (!user) return reply;
        const { id } = req.params as { id: string };
        const flags = req.body;
        if (!flags || typeof flags !== "object" || !Object.keys(flags).length || Object.entries(flags).some(([key, value]) =>
            !["canCreate", "canCreateFolder", "canEdit", "canUpload", "canShare"].includes(key) || typeof value !== "boolean")) {
            return reply.code(400).send({ error: "invalid_request" });
        }
        return connections.setPermissions(user.id, id, flags) ? { ok: true, ...flags } : reply.code(404).send({ error: "not_found" });
    });

    app.delete("/api/ai/connections/:id", async (req, reply) => {
        const user = await pageUser(req, reply);
        if (!user) return reply;
        const { id } = req.params as { id: string };
        return connections.disconnect(user.id, id) ? { ok: true } : reply.code(404).send({ error: "not_found" });
    });
}
