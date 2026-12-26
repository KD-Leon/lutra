import type { User } from "./adapter";
import { WebAdapter } from "./web-adapter";
import { getDesktopSettings } from "./desktop-settings";
import { DEFAULT_CLOUD_URL } from "./cloud-config";
import { signInWithPasskeyTauri } from "./auth-helpers";

/**
 * Adapter for the Tauri mobile app (iOS / Android).
 *
 * The mobile webview runs on `tauri://localhost`, so same-origin cookies to
 * `kern.local` are impossible. Instead we reuse the exact passkey flow the
 * desktop app uses: the system browser performs the WebAuthn ceremony on
 * kern.local, then a `kern://auth?token=...` deep link hands a one-time token
 * back, which is exchanged for a long-lived session token stored in the Tauri
 * store. Every request re-targets the cloud origin and carries that token via
 * the `X-Session-Token` header (the server converts it to a session cookie).
 *
 * Note data flows over REST exactly like the desktop app — the editor never
 * opens a collaboration WebSocket on Tauri (`editor.tsx` gates `connect()` on
 * `!isTauri`); `getNote` seeds content and `saveNote` persists it — so no
 * WebSocket wiring is required here.
 */
export class MobileAdapter extends WebAdapter {
    protected apiBase = DEFAULT_CLOUD_URL;

    /** Cached session token; kept in sync with the Tauri store. */
    private token: string | null = null;
    private tokenLoaded = false;
    private streamToken: string | null = null;
    private streamTokenExpires = 0;
    private streamTokenPromise: Promise<string | null> | null = null;

    /** Load the session token from the Tauri store once, then cache it. */
    private async ensureToken(): Promise<string | null> {
        if (this.tokenLoaded) return this.token;
        try {
            const settings = await getDesktopSettings();
            this.token = settings.sessionToken;
            if (settings.cloudUrl) this.apiBase = settings.cloudUrl;
        } catch {
            this.token = null;
        }
        this.tokenLoaded = true;
        return this.token;
    }

    protected async authHeaders(): Promise<Record<string, string>> {
        const token = await this.ensureToken();
        return token ? { "X-Session-Token": token } : {};
    }

    protected async wsAuthQuery(): Promise<string> {
        const token = await this.ensureStreamToken();
        return token ? `&st=${encodeURIComponent(token)}` : "";
    }

    protected mediaQuery(): string {
        // `getMediaUrl` is synchronous; rely on the stream token cached during
        // `getSession()`. Media only renders once a session exists.
        return this.streamToken ? `?st=${encodeURIComponent(this.streamToken)}` : "";
    }

    private async ensureStreamToken(): Promise<string | null> {
        if (this.streamToken && this.streamTokenExpires > Date.now() + 60_000) return this.streamToken;
        if (this.streamTokenPromise) return this.streamTokenPromise;
        this.streamTokenPromise = (async () => {
            if (!this.token) return null;
            try {
                const res = await this.request("/api/auth/stream-token", { method: "POST" });
                if (!res.ok) return null;
                const data = await res.json() as { token?: string; expiresAt?: number };
                if (!data.token) return null;
                this.streamToken = data.token;
                this.streamTokenExpires = data.expiresAt ?? Date.now() + 60 * 60 * 1000;
                return data.token;
            } catch {
                return null;
            }
        })().finally(() => {
            this.streamTokenPromise = null;
        });
        return this.streamTokenPromise;
    }

    async getSession(): Promise<User | null> {
        const token = await this.ensureToken();
        if (!token) return null; // No token yet → show the sign-in screen.
        try {
            const res = await this.request("/api/auth/get-session", {
                signal: AbortSignal.timeout(5000),
            });
            if (res.ok) {
                const data = (await res.json()) as { user?: User } | null;
                if (data?.user) {
                    await this.ensureStreamToken();
                    return data.user;
                }
            }
        } catch {
            // Offline with a stored token — assume still signed in so the app
            // renders from cache instead of bouncing to the sign-in screen.
            return { id: "mobile", name: "Lutra" };
        }
        return null;
    }

    /**
     * Auto sign-in fallback (called by AuthProvider when no session exists) is
     * a no-op on mobile: we never want to pop the system browser on launch.
     * The sign-in screen calls {@link startPasskeySignIn} on an explicit tap.
     */
    async signIn(): Promise<User | null> {
        return null;
    }

    /** Explicit, user-initiated passkey sign-in via the system browser. */
    async startPasskeySignIn(): Promise<void> {
        await signInWithPasskeyTauri();
    }

    async signOut(): Promise<void> {
        try {
            const { load } = await import("@tauri-apps/plugin-store");
            const store = await load("settings.json");
            await store.delete("sessionToken");
            await store.save();
        } catch {}
        this.token = null;
        this.tokenLoaded = true;
        this.streamToken = null;
        this.streamTokenExpires = 0;
    }
}
