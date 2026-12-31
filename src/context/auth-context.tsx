import { flushOpenNotes } from "@/lib/note-flush";
import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from "react";
import { useAdapter } from "./adapter-context";
import type { User } from "@/lib/adapter";
import { useT } from "@/i18n";
import { Dialog } from "@/components/dialog";
import { Loader2 } from "lucide-react";

type AuthContextType = {
    user: User | null;
    loading: boolean;
    /** True when session lookup + sign-in both finished but produced no user. */
    failed: boolean;
    signIn: () => Promise<User | null>;
    requestSignOut: () => void;
    retry: () => void;
};

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
    const adapter = useAdapter();
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const t = useT();
    const [logout, setLogout] = useState<"closed" | "confirm" | "busy" | "failed">("closed");
    const requestSignOut = useCallback(() => setLogout("confirm"), []);
    const signingOut = logout === "busy";

    const signIn = useCallback(async () => {
        const u = await adapter.signIn();
        if (u) setUser(u);
        return u;
    }, [adapter]);

    async function confirmSignOut() {
        if (signingOut) return;
        setLogout("busy");
        try {
            await flushOpenNotes();
            await adapter.signOut();
            window.location.replace("/");
            setUser(null);
        } catch {
            setLogout("failed");
        }
    }

    const retry = useCallback(() => {
        setLoading(true);
        setFailed(false);
        setAttempt((a) => a + 1);
    }, []);

    // When any API call hits a 401 mid-session (expired/rotated cookie), re-run
    // the session check so we either recover a session or show the banner —
    // instead of the app silently failing every save while looking signed in.
    useEffect(() => {
        let pending = false;
        const onExpired = () => {
            if (pending) return;
            pending = true;
            setTimeout(() => { pending = false; }, 5000); // debounce bursts of 401s
            // Re-check quietly (no loading flip — that would unmount the editor
            // mid-typing). If the session is truly gone, show the banner.
            (async () => {
                try {
                    const u = await adapter.getSession();
                    const resolved = u ?? (await signIn().catch(() => null));
                    setUser(resolved);
                    setFailed(!resolved);
                } catch {}
            })();
        };
        window.addEventListener("kern:auth-expired", onExpired);
        return () => window.removeEventListener("kern:auth-expired", onExpired);
    }, [adapter, signIn]);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const u = await adapter.getSession();
                const resolved = u ?? (await signIn().catch((e) => {
                    console.error("Sign-in failed:", e);
                    return null;
                }));
                if (cancelled) return;
                setUser(resolved);
                setFailed(!resolved);
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [adapter, signIn, attempt]);

    return (
        <AuthContext.Provider value={{ user, loading, failed, signIn, requestSignOut, retry }}>
            {failed && <AuthErrorBanner onRetry={retry} />}
            {children}
            <Dialog open={logout !== "closed"} onClose={() => { if (!signingOut) setLogout("closed"); }}
                title={t("auth.signOutQuestion")} panelClassName="w-full max-w-sm overflow-hidden">
                <div className="space-y-2 p-5">
                    <h2 className="text-base font-semibold">{t("auth.signOutQuestion")}</h2>
                    <p className="text-sm text-[var(--color-ink-muted)]">{t("settings.account.signOutHint")}</p>
                    {logout === "failed" && <p role="alert" className="text-sm text-[var(--color-danger)]">{t("settings.signOutFailed")}</p>}
                </div>
                <div className="ui-dialog-foot">
                    <button autoFocus type="button" className="ui-btn ui-btn-ghost" disabled={signingOut} onClick={() => setLogout("closed")}>{t("common.cancel")}</button>
                    <button type="button" className="ui-btn ui-btn-primary" disabled={signingOut} onClick={confirmSignOut}>
                        {signingOut && <Loader2 size={14} className="motion-safe:animate-spin" />}{t("auth.signOut")}
                    </button>
                </div>
            </Dialog>
        </AuthContext.Provider>
    );
}

function AuthErrorBanner({ onRetry }: { onRetry: () => void }) {
    const t = useT();
    return (
        <div
            role="alert"
            className="fixed top-3 left-1/2 -translate-x-1/2 z-[100] flex items-center gap-3 py-1.5 pl-3 pr-1.5 rounded-[10px] border border-line bg-[var(--color-card)] text-[13px] text-[var(--color-ink)] shadow-floating max-w-[92vw]"
        >
            <span className="text-[var(--color-ink-muted)]">
                {t("auth.banner.message")}
            </span>
            <button
                onClick={onRetry}
                className="ui-btn ui-btn-sm ui-btn-secondary shrink-0"
            >
                {t("auth.banner.retry")}
            </button>
        </div>
    );
}

export function useAuth() {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error("useAuth must be used within AuthProvider");
    return ctx;
}
