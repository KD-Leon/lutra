const DEV_BETTER_AUTH_SECRET = "kern-dev-secret-that-is-long-enough-for-validation";

const DEV_ORIGINS = [
    "http://localhost:5173",
    "http://localhost:5174",
    "http://localhost:8787",
    "http://127.0.0.1:5174",
    "http://127.0.0.1:8787",
    "https://kern.local",
    "http://kern.local",
];

const DESKTOP_WEBVIEW_ORIGINS = [
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
];

export function isProduction(): boolean {
    return process.env.NODE_ENV === "production";
}

export function authBaseUrl(): string {
    return (process.env.BETTER_AUTH_URL || "http://localhost:5174").replace(/\/+$/, "");
}

export function publicOrigin(): string {
    return (process.env.PUBLIC_URL || authBaseUrl()).replace(/\/+$/, "");
}

export function passkeyRpId(): string {
    const configured = process.env.PASSKEY_RP_ID?.trim();
    if (configured) return configured;
    try {
        return new URL(publicOrigin()).hostname;
    } catch {
        return "localhost";
    }
}

export function betterAuthSecret(): string {
    return process.env.BETTER_AUTH_SECRET?.trim() || DEV_BETTER_AUTH_SECRET;
}

export function supportEmail(): string {
    return process.env.SUPPORT_EMAIL?.trim() || "support@kern.local";
}

export function trustedOrigins(): string[] {
    const origins = new Set<string>([
        authBaseUrl(),
        publicOrigin(),
        ...DESKTOP_WEBVIEW_ORIGINS,
    ]);
    for (const item of (process.env.TRUSTED_ORIGINS || "").split(",")) {
        const trimmed = item.trim().replace(/\/+$/, "");
        if (trimmed) origins.add(trimmed);
    }
    if (!isProduction()) {
        for (const dev of DEV_ORIGINS) origins.add(dev);
    }
    return [...origins];
}

export function sessionCookiePrefix(): string {
    return authBaseUrl().startsWith("https://") ? "__Secure-" : "";
}

export function sessionCookieName(): string {
    return `${sessionCookiePrefix()}better-auth.session_token`;
}

export function trustProxySetting(): boolean | string {
    const raw = process.env.TRUST_PROXY?.trim();
    if (!raw) return "loopback";
    if (raw === "true") return true;
    if (raw === "false") return false;
    return raw;
}

export function assertProductionConfig(): void {
    const configuredBaseUrl = process.env.BETTER_AUTH_URL?.trim();
    let nonLocalBaseUrl = false;
    if (configuredBaseUrl) {
        try {
            const host = new URL(configuredBaseUrl).hostname;
            nonLocalBaseUrl = host !== "localhost" && host !== "127.0.0.1";
        } catch {}
    }
    if (!isProduction() && !nonLocalBaseUrl) return;
    const errors: string[] = [];

    const secret = process.env.BETTER_AUTH_SECRET?.trim();
    if (!secret || secret.length < 32 || secret === "change-me-to-a-long-random-string") {
        errors.push("BETTER_AUTH_SECRET must be a random string of at least 32 characters");
    }

    const baseUrl = process.env.BETTER_AUTH_URL?.trim();
    if (!baseUrl) {
        errors.push("BETTER_AUTH_URL must be set to your API public origin, e.g. https://api.notes.example.com");
    } else {
        try {
            const parsed = new URL(baseUrl);
            const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
            if (parsed.protocol !== "https:" && !isLocal) {
                errors.push("BETTER_AUTH_URL must use https:// in production");
            }
        } catch {
            errors.push("BETTER_AUTH_URL must be a valid URL");
        }
    }

    if (!process.env.SUPPORT_EMAIL?.trim()) {
        errors.push("SUPPORT_EMAIL must be set (contact address shown on the privacy page)");
    }

    const publicUrl = process.env.PUBLIC_URL?.trim();
    if (publicUrl) {
        try {
            const parsed = new URL(publicUrl);
            const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
            if (parsed.protocol !== "https:" && !isLocal) {
                errors.push("PUBLIC_URL must use https:// in production");
            }
        } catch {
            errors.push("PUBLIC_URL must be a valid URL");
        }
    }

    if (errors.length > 0) {
        throw new Error(`Invalid production configuration:\n- ${errors.join("\n- ")}`);
    }
}
