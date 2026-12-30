import { LutraDialog } from "./lutra-credentials";
import { lutraAvatar, lutraNumber } from "@/lib/lutra-account";
import { useState, useEffect } from "react";
import { ChevronDown, History, Loader2, LogOut, UserRound, KeyRound, ArrowLeftRight, X } from "lucide-react";
import { Dialog } from "./dialog";
import { DropdownMenu } from "radix-ui";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { MenuItems, menuClass, type ContextMenuItem } from "./context-menu";
import { useAuth } from "@/context/auth-context";
import { authClient } from "@/lib/auth-client";
import { browserAuthReturnURL } from "@/lib/cloud-config";
import { useT } from "@/i18n";

function PasskeyIcon({ size = 14 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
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

function AccountMenu({ name, email, image }: { name: string; email: string; image?: string | null }) {
    const t = useT();
    const navigate = useNavigate();
    const { signOut } = useAuth();
    const [switching, setSwitching] = useState(false);
    const [updatesOpen, setUpdatesOpen] = useState(false);
    const [failedImage, setFailedImage] = useState<string>();
    const [hasPasskey, setHasPasskey] = useState<boolean>();
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let cancelled = false;
        authClient.passkey.listUserPasskeys().then(({ data, error }) => {
            if (!cancelled && !error && Array.isArray(data)) setHasPasskey(data.length > 0);
        }).catch(() => setHasPasskey(undefined));
        return () => { cancelled = true; };
    }, []);

    async function addPasskey() {
        setBusy(true);
        try {
            const result = await authClient.passkey.addPasskey({ name: t("auth.myDevice") });
            if (!result?.data || result.error) {
                toast.error(t("settings.account.addPasskeyFailed"));
                return;
            }
            setHasPasskey(true);
            toast.success(t("settings.account.passkeyAdded"));
        } catch {
            toast.error(t("settings.account.addPasskeyFailed"));
        } finally {
            setBusy(false);
        }
    }

    async function handleSignOut() {
        setBusy(true);
        try {
            await signOut();
            navigate("/");
        } catch {
            toast.error(t("settings.signOutFailed"));
        } finally {
            setBusy(false);
        }
    }

    const items: ContextMenuItem[] = [
        { type: "separator" },
        { type: "action", label: t("auth.accountSettings"), icon: <UserRound size={15} />, onSelect: () => navigate("/settings/account") },
        { type: "action", label: t("auth.updates.title"), icon: <History size={15} />, onSelect: () => setUpdatesOpen(true) },
    ];
    items.push({ type: "action", label: t("auth.lutra.switch"), icon: <ArrowLeftRight size={15} />, onSelect: () => setSwitching(true) });
    if (hasPasskey === false) {
        items.push({ type: "action", label: t("auth.addPasskey"), icon: <PasskeyIcon size={15} />, onSelect: addPasskey });
    }
    items.push(
        { type: "separator" },
        { type: "action", label: t("auth.signOut"), icon: <LogOut size={15} />, onSelect: handleSignOut },
    );

    const avatar = (
        <span aria-hidden className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--color-ink)] text-[11px] font-medium text-[var(--color-paper)]">
            {image?.startsWith("https://") && image !== failedImage
                ? <img src={image} alt="" referrerPolicy="no-referrer" className="size-full object-cover" onError={() => setFailedImage(image)} />
                : lutraAvatar(image) ?? name.charAt(0).toUpperCase()}
        </span>
    );

    return (
        <div className="min-w-0 flex-1">
            <DropdownMenu.Root modal={false}>
                <DropdownMenu.Trigger asChild>
                    <button
                        type="button"
                        disabled={busy}
                        aria-busy={busy}
                        className="group flex h-9 w-full items-center gap-2 rounded-md px-1.5 text-left text-sidebar-row font-medium text-[var(--color-ink)] transition-colors duration-100 hover:bg-hover data-[state=open]:bg-pressed"
                    >
                        {avatar}
                        <span className="min-w-0 flex-1 truncate">{name}</span>
                        {busy
                            ? <Loader2 size={14} className="shrink-0 motion-safe:animate-spin" />
                            : <ChevronDown size={13} className="shrink-0 text-[var(--color-ink-muted)] motion-safe:transition-transform group-data-[state=open]:rotate-180" />}
                    </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                    <DropdownMenu.Content
                        side="top" align="start" sideOffset={6} collisionPadding={8}
                        className={`${menuClass} z-[80] w-56 max-w-[calc(100vw-1rem)] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto`}
                    >
                        <div className="flex items-center gap-2 px-2 py-1.5">
                            {avatar}
                            <div className="min-w-0 wrap-anywhere">
                                <p className="text-sidebar-row font-medium text-[var(--color-ink)]">{name}</p>
                                <p className="text-xs text-[var(--color-ink-muted)]">{email}</p>
                            </div>
                        </div>
                        <MenuItems items={items} />
                    </DropdownMenu.Content>
                </DropdownMenu.Portal>
            </DropdownMenu.Root>
            {switching && <LutraDialog mode="login" onClose={() => setSwitching(false)} />}
            <Dialog open={updatesOpen} onClose={() => setUpdatesOpen(false)} title={t("auth.updates.title")} panelClassName="w-full max-w-md max-h-[80dvh] overflow-y-auto p-5">
                <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold">{t("auth.updates.title")}</h2>
                    <button type="button" className="ui-icon-btn" aria-label={t("common.close")} onClick={() => setUpdatesOpen(false)}><X size={16} /></button>
                </div>
                <time className="mt-1 block text-xs text-[var(--color-ink-muted)]" dateTime="2026-12-30">{t("auth.updates.date")}</time>
                <ul className="mt-4 space-y-4 text-sm">
                    {(["preview", "images", "format"] as const).map(key => (
                        <li key={key}>
                            <h3 className="font-medium">{t(`auth.updates.${key}.title`)}</h3>
                            <p className="mt-1 leading-relaxed text-[var(--color-ink-muted)]">{t(`auth.updates.${key}.body`)}</p>
                        </li>
                    ))}
                </ul>
            </Dialog>
        </div>
    );
}

export function AuthSection({ hasNotes = false }: { hasNotes?: boolean }) {
    const t = useT();
    const { user } = useAuth();
    const [passkeyError, setPasskeyError] = useState<string | null>(null);
    const [dialog, setDialog] = useState<"claim" | "login" | null>(null);
    const [dismissed, setDismissed] = useState(false);
    const reminderKey = `lutra-reminder-${user?.id}`;
    useEffect(() => {
        try { setDismissed(localStorage.getItem(reminderKey) === "1"); } catch {}
    }, [reminderKey]);

    if (user?.email && !user.isAnonymous) {
        const name = user.name?.trim() || user.email.split("@")[0] || t("auth.localUser");
        return <AccountMenu key={user.id} name={name} email={lutraNumber(user.email) ?? user.email} image={user.image} />;
    }

    async function signInWithPasskey() {
        setPasskeyError(null);
        try {
            await authClient.signIn.passkey({
                fetchOptions: {
                    onSuccess: () => window.location.reload(),
                    onError: (ctx) => setPasskeyError(ctx.error.message),
                },
            });
        } catch (error) {
            setPasskeyError(error instanceof Error && error.message ? error.message : t("auth.passkeyAuthFailed"));
        }
    }

    const signInOptions = [
        { label: t("auth.signInWithPasskey"), icon: <PasskeyIcon size={15} />, onClick: signInWithPasskey },
        { label: t("auth.passkey.continueWithGoogle"), icon: <GoogleIcon />, onClick: () => authClient.signIn.social({ provider: "google", callbackURL: browserAuthReturnURL() }) },
        { label: t("auth.passkey.continueWithGitHub"), icon: <GitHubIcon />, onClick: () => authClient.signIn.social({ provider: "github", callbackURL: browserAuthReturnURL() }) },
    ];

    return (
        <>
            {user?.isAnonymous && (
                <div className="w-full pb-1">
                    {hasNotes && !dismissed && (
                        <div className="ui-surface mb-1.5 flex items-start gap-1 rounded-lg py-2 pl-2.5 pr-1 text-xs text-[var(--color-ink-muted)]">
                            <button className="flex-1 text-left leading-relaxed transition-colors hover:text-[var(--color-ink)]" onClick={() => setDialog("claim")}>{t("auth.lutra.remind")}</button>
                            <button className="ui-icon-btn size-5 rounded" aria-label={t("common.close")} onClick={() => {
                                setDismissed(true);
                                try { localStorage.setItem(reminderKey, "1"); } catch {}
                            }}><X size={12} /></button>
                        </div>
                    )}
                    <button className="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left transition-colors duration-100 hover:bg-hover"
                        onClick={() => setDialog("claim")}>
                        <span className="ui-tile rounded-full bg-[var(--color-card)]"><KeyRound size={14} strokeWidth={1.7} /></span>
                        <span className="min-w-0">
                            <span className="block truncate text-[12.5px] font-medium tabular-nums">{lutraNumber(user.email) ?? user.name}</span>
                            <span className="block truncate text-[11.5px] text-[var(--color-ink-muted)]">{t("auth.lutra.claim")}</span>
                        </span>
                    </button>
                </div>
            )}
            {dialog && <LutraDialog mode={dialog} temporary={user?.isAnonymous} onClose={() => setDialog(null)} />}
            {passkeyError && <p role="alert" className="w-full px-1.5 pb-1 text-xs text-[var(--color-danger)] wrap-anywhere">{passkeyError}</p>}
            <div role="group" aria-label={t("auth.signIn")} className="flex h-9 items-center gap-0.5">
                <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost px-1.5 text-[var(--color-ink)]"
                    onClick={() => setDialog("login")}>{t("auth.lutra.login")}</button>
                {signInOptions.map(({ label, icon, onClick }) => (
                    <button key={label} className="sidebar-icon-button" aria-label={label} data-tip={label} onClick={onClick}>
                        {icon}
                    </button>
                ))}
            </div>
        </>
    );
}

/** Sign-in choices that come back to the current page afterwards. */
export function InlineSignIn() {
    const t = useT();
    const [open, setOpen] = useState(false);
    async function passkey() {
        try {
            const result = await authClient.signIn.passkey();
            if (result?.error) throw new Error(result.error.message);
            window.location.reload();
        } catch (error) {
            toast.error(error instanceof Error && error.message ? error.message : t("auth.passkeyAuthFailed"));
        }
    }
    const options = [
        { label: t("auth.signInWithPasskey"), icon: <PasskeyIcon size={15} />, onClick: () => void passkey() },
        { label: t("auth.passkey.continueWithGoogle"), icon: <GoogleIcon />, onClick: () => authClient.signIn.social({ provider: "google", callbackURL: browserAuthReturnURL() }) },
        { label: t("auth.passkey.continueWithGitHub"), icon: <GitHubIcon />, onClick: () => authClient.signIn.social({ provider: "github", callbackURL: browserAuthReturnURL() }) },
    ];
    return (
        <div role="group" aria-label={t("auth.signIn")} className="mt-5 flex items-center gap-0.5">
            <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost text-[var(--color-ink)]" onClick={() => setOpen(true)}>{t("auth.lutra.login")}</button>
            {options.map(({ label, icon, onClick }) => (
                <button key={label} type="button" className="ui-icon-btn" aria-label={label} data-tip={label} onClick={onClick}>{icon}</button>
            ))}
            {open && <LutraDialog mode="login" temporary onClose={() => setOpen(false)} onSuccess={() => window.location.reload()} />}
        </div>
    );
}
