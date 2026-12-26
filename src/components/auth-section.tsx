import { useState, useEffect } from "react";
import { LogOut } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { authClient } from "@/lib/auth-client";
import { browserAuthReturnURL } from "@/lib/cloud-config";
import { isTauri } from "@/lib/platform";
import { signInWithPasskeyTauri, handleDeepLinkToken } from "@/lib/auth-helpers";
import { useT } from "@/i18n";

function PasskeyIcon({ size = 14 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 18v3c0 .6.4 1 1 1h4v-3h3v-3h2l1.4-1.4a6.5 6.5 0 1 0-4-4Z" />
            <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
        </svg>
    );
}

function GoogleIcon() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
        </svg>
    );
}

function GitHubIcon() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z"/>
        </svg>
    );
}

export function useDeepLinkAuth() {
    useEffect(() => {
        if (!isTauri) return;
        let unlisten: (() => void) | undefined;
        import("@tauri-apps/api/event").then(({ listen }) => {
            listen<string>("auth-deep-link", (event) => {
                handleDeepLinkToken(event.payload);
            }).then((fn) => { unlisten = fn; });
        });
        return () => { unlisten?.(); };
    }, []);
}

export function AuthSection() {
    const t = useT();
    const { user, signOut } = useAuth();
    const [passkeyError, setPasskeyError] = useState<string | null>(null);
    const [expanded, setExpanded] = useState(false);
    const [hasPasskey, setHasPasskey] = useState(false);
    const isAnonymous = user?.isAnonymous || !user?.email;

    useEffect(() => {
        if (isAnonymous || isTauri) return;
        authClient.passkey.listUserPasskeys().then(({ data }) => {
            if (data && data.length > 0) setHasPasskey(true);
        });
    }, [isAnonymous]);

    useDeepLinkAuth();

    if (!isAnonymous) {
        const displayName = user?.name || user?.email || "";
        const initial = displayName.trim().charAt(0).toUpperCase() || "?";

        return (
            <div className="px-3 pt-2.5 pb-1.5 border-t border-[var(--color-border-warm)]/50">
                <div className="flex items-center gap-2.5 rounded-xl border border-[var(--color-border-warm)]/70 bg-[var(--color-card)] p-1.5 shadow-hairline">
                    <div
                        aria-hidden
                        className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-[12px] font-medium bg-[var(--color-ink)] text-[var(--color-paper)]"
                    >
                        {initial}
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-[12px] font-medium leading-tight truncate text-[var(--color-ink)]">
                            {displayName}
                        </p>
                        {user?.name && user?.email && (
                            <p className="mt-1 text-[10px] leading-tight truncate text-[var(--color-ink-muted)]">
                                {user.email}
                            </p>
                        )}
                    </div>
                    <button
                        onClick={signOut}
                        className="sidebar-icon-button shrink-0"
                        aria-label={t("auth.signOut")}
                        title={t("auth.signOut")}
                    >
                        <LogOut size={15} strokeWidth={1.7} />
                    </button>
                </div>
                {!hasPasskey && (
                    <button
                        onClick={async () => {
                            await authClient.passkey.addPasskey({ name: t("auth.myDevice") });
                            setHasPasskey(true);
                        }}
                        className="mt-1 w-full flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)] transition-colors"
                    >
                        <PasskeyIcon size={12} />
                        {t("auth.addPasskey")}
                    </button>
                )}
            </div>
        );
    }

    return (
        <div className="px-4 py-3 border-t border-[var(--color-border-warm)]/50 space-y-2">
            <button
                onClick={async () => {
                    setPasskeyError(null);
                    try {
                        if (isTauri) {
                            await signInWithPasskeyTauri();
                        } else {
                            await authClient.signIn.passkey({
                                fetchOptions: {
                                    onSuccess: () => window.location.reload(),
                                    onError: (ctx) => setPasskeyError(ctx.error.message),
                                },
                            });
                        }
                    } catch (e: any) {
                        setPasskeyError(e?.message || t("auth.passkeyAuthFailed"));
                    }
                }}
                className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[12px] font-medium border border-[var(--color-border-warm)] bg-[var(--color-card)] text-[var(--color-ink)] hover:bg-[var(--color-sidebar-active)] transition-colors"
            >
                <PasskeyIcon />
                {t("auth.signInWithPasskey")}
            </button>
            {passkeyError && <p className="text-[10px] text-red-500 text-center">{passkeyError}</p>}
            {!expanded ? (
                <button
                    onClick={() => setExpanded(true)}
                    className="w-full text-[11px] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] transition-colors text-center py-1"
                >
                    {t("auth.moreSignInOptions")}
                </button>
            ) : (
                <div className="space-y-1.5">
                    <button onClick={() => authClient.signIn.social({ provider: "google", callbackURL: browserAuthReturnURL() })}
                        className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-[12px] bg-white text-gray-700 border border-[var(--color-border-warm)] hover:bg-gray-50 transition-colors">
                        <GoogleIcon /> Google
                    </button>
                    <button onClick={() => authClient.signIn.social({ provider: "github", callbackURL: browserAuthReturnURL() })}
                        className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-[12px] bg-[#24292f] text-white hover:bg-[#32383f] transition-colors">
                        <GitHubIcon /> GitHub
                    </button>
                </div>
            )}
        </div>
    );
}
