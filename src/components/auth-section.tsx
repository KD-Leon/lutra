import { authFieldErrors, lutraAvatar, contactEmail } from "@/lib/account-profile";
import { useState, useEffect } from "react";
import { Mascot } from "./reading-otter";
import { ChevronDown, Eye, EyeOff, History, Loader2, LogOut, UserRound, X } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { MenuItems, menuClass, type ContextMenuItem } from "./context-menu";
import { useAuth } from "@/context/auth-context";
import { authClient } from "@/lib/auth-client";
import { apiUrl, browserAuthReturnURL } from "@/lib/cloud-config";
import { Dialog } from "./dialog";
import { PasswordDialog } from "./password-dialog";
import { resendSeconds } from "@/lib/registration-cooldown";
import { flushOpenNotes } from "@/lib/note-flush";
import { useLanguage, useT } from "@/i18n";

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

function AccountMenu({ name, email, image }: { name: string; email: string | null; image?: string | null }) {
    const t = useT();
    const navigate = useNavigate();
    const location = useLocation();
    const { requestSignOut } = useAuth();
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

    const items: ContextMenuItem[] = [
        { type: "separator" },
        { type: "action", label: t("auth.accountSettings"), icon: <UserRound size={15} />, onSelect: () => navigate("/settings/account") },
        { type: "action", label: t("auth.updates.title"), icon: <History size={15} />, onSelect: () => {
            if (location.pathname !== "/changelog") navigate("/changelog", { state: { fromWorkspace: true } });
        } },
    ];
    if (hasPasskey === false) {
        items.push({ type: "action", label: t("auth.addPasskey"), icon: <PasskeyIcon size={15} />, onSelect: addPasskey });
    }
    items.push(
        { type: "separator" },
        { type: "action", label: t("auth.signOut"), icon: <LogOut size={15} />, onSelect: requestSignOut },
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
                                {email && <p className="text-xs text-[var(--color-ink-muted)]">{email}</p>}
                            </div>
                        </div>
                        <MenuItems items={items} />
                    </DropdownMenu.Content>
                </DropdownMenu.Portal>
            </DropdownMenu.Root>
        </div>
    );
}

export function AuthSection() {
    const t = useT();
    const { user } = useAuth();
    if (!user?.email || user.isAnonymous) return <InlineSignIn variant="sidebar" />;
    const email = contactEmail(user.email);
    const name = user.name?.trim() || email?.split("@")[0] || t("auth.localUser");
    return <AccountMenu key={user.id} name={name} email={email} image={user.image} />;
}

export function InlineSignIn({ variant = "inline" }: { variant?: "inline" | "sidebar" }) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const sidebar = variant === "sidebar";
    return <>
        <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
            className={sidebar
                ? "flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left transition-colors duration-100 hover:bg-hover active:bg-pressed"
                : "ui-btn ui-btn-secondary"}>
            {sidebar ? <>
                <svg aria-hidden viewBox="0 0 34 34" className="size-8.5 shrink-0 rounded-full bg-linear-to-b from-gray-300 to-gray-400 fill-white dark:from-gray-500 dark:to-gray-600">
                    <circle cx="17" cy="12.5" r="5.5" />
                    <path d="M6.5 29c0-6 4.5-9 10.5-9s10.5 3 10.5 9a16 16 0 0 1-21 0Z" />
                </svg>
                <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-account-name font-medium leading-snug text-[var(--color-ink)]">{t("auth.signInToLutra")}</span>
                    <span className="text-account-hint leading-snug text-[var(--color-ink-muted)]">{t("auth.syncHint")}</span>
                </span>
            </> : <><UserRound size={14} />{t("auth.signIn")}</>}
        </button>
        {open && <SignInDialog onClose={() => setOpen(false)} />}
    </>;
}

type LoginAction = "send" | "register" | "login" | "passkey" | "google" | "github";

const resendDeadlines = new Map<string, number>();

function SignInDialog({ onClose }: { onClose: () => void }) {
    const t = useT();
    const language = useLanguage();
    const [email, setEmail] = useState("");
    const [registering, setRegistering] = useState(false);
    const [recover, setRecover] = useState(false);
    const [displayName, setDisplayName] = useState("");
    const [confirmation, setConfirmation] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [sentTo, setSentTo] = useState("");
    const [now, setNow] = useState(Date.now);
    const remaining = registering ? resendSeconds(resendDeadlines, email, now) : 0;
    useEffect(() => {
        if (!remaining) return;
        const timer = window.setTimeout(() => setNow(Date.now()), 1000);
        return () => window.clearTimeout(timer);
    }, [remaining, now]);

    function startCountdown(address: string, seconds: number) {
        const start = Date.now();
        for (const [key, until] of resendDeadlines) if (until <= start) resendDeadlines.delete(key);
        resendDeadlines.set(address, start + seconds * 1000);
        setNow(start);
    }
    const [otp, setOtp] = useState("");
    const [busy, setBusy] = useState<LoginAction | null>(null);
    const [error, setError] = useState("");
    const title = t(registering ? "auth.register" : "auth.signIn");
    const errors = authFieldErrors({ email, displayName, password, confirmation, otp }, registering);
    type Field = keyof typeof errors;
    const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
    const [submitted, setSubmitted] = useState(false);
    const [invalidCode, setInvalidCode] = useState(false);

    function field(name: Field) {
        const issue = name === "otp" && invalidCode ? "invalidOtp" : errors[name];
        const visible = issue && (submitted || touched[name]);
        const id = "auth-error-" + name;
        return {
            props: {
                name,
                onBlur: (event: React.FocusEvent<HTMLInputElement>) => {
                    if (event.currentTarget.value) setTouched(previous => ({ ...previous, [name]: true }));
                },
                "aria-invalid": !!visible,
                "aria-describedby": visible ? id : undefined,
            },
            hint: visible && <p id={id} role="alert" className="ui-field-error">{t(`auth.${issue}`)}</p>,
        };
    }
    const spinner = <Loader2 size={14} className="motion-safe:animate-spin" />;

    async function run(action: LoginAction) {
        if (busy) return;
        setError("");
        if (action === "send") {
            setTouched(previous => ({ ...previous, email: true }));
            if (errors.email || remaining) return;
        }
        if (action === "register" || action === "login") {
            setSubmitted(true);
            if (Object.keys(errors).length || invalidCode) return;
        }
        setBusy(action);
        const address = email.trim().toLowerCase();
        try {
            if (action === "send") {
                const response = await fetch(apiUrl("/api/auth/registration-code"), {
                    method: "POST", credentials: "include",
                    headers: { "Content-Type": "application/json", "Accept-Language": language },
                    body: JSON.stringify({ email: address }),
                });
                if (response.status === 429) {
                    const retry = Number(response.headers.get("Retry-After"));
                    startCountdown(address, Number.isFinite(retry) && retry > 0 ? retry : 60);
                    return;
                }
                if (!response.ok) return setError(t(response.status === 503 ? "auth.unavailable" : "auth.sendFailed"));
                startCountdown(address, 60);
                setEmail(address);
                setInvalidCode(false);
                setSubmitted(false);
                setTouched(previous => ({ ...previous, otp: false }));
                setOtp("");
                if (sentTo) toast.success(t("auth.resent"));
                setSentTo(address);
                return;
            }
            await flushOpenNotes();
            if (action === "google" || action === "github") {
                const name = action === "google" ? "Google" : "GitHub";
                const result = await authClient.signIn.social({ provider: action, callbackURL: browserAuthReturnURL() });
                if (result.error || !result.data?.url) {
                    setError(t(result.error?.code === "PROVIDER_NOT_FOUND" ? "auth.providerUnavailable" : "auth.socialFailed", { name }));
                }
                return;
            }
            if (action === "passkey") {
                const result = await authClient.signIn.passkey();
                if (result.error || !result.data) return setError(t("auth.passkeyAuthFailed"));
            } else {
                const result = action === "register"
                    ? await authClient.signUp.email({ email: address, password, name: displayName.trim(),
                        fetchOptions: { headers: { "X-Registration-Code": otp } } })
                    : await authClient.signIn.email({ email: address, password });
                if (result.error) {
                    if (result.error.status === 429) return setError(t("auth.limited"));
                    if (result.error.code === "INVALID_CODE") return setInvalidCode(true);
                    if (result.error.status === 422) return setError(t("auth.alreadyRegistered"));
                    if (action === "login" && result.error.status === 401) return setError(t("auth.invalidLogin"));
                    return setError(t(action === "register" ? "auth.registrationFailed" : "auth.failed"));
                }
            }
            window.location.reload();
        } catch {
            setError(t(action === "send" ? "auth.sendFailed" : "auth.failed"));
        } finally {
            setBusy(null);
        }
    }

    if (recover) return <PasswordDialog mode="request" email={email} onClose={() => setRecover(false)} />;
    return (
        <Dialog open onClose={onClose} title={title} variant="signin" panelClassName="ui-account-panel ui-signin-panel">
            <div className="ui-signin-mascot" aria-hidden>
                <Mascot pose={sentTo ? "mail" : "peek"} />
                <Mascot pose="cover" />
            </div>
            <div className="relative px-10 pt-7 pb-1 text-center">
                <h2 className="text-xl font-semibold tracking-tight">{registering ? title : t("auth.signInToLutra")}</h2>
                <div className="absolute right-3 top-3">
                    <button className="ui-icon-btn" type="button" aria-label={t("common.close")} onClick={onClose}><X size={16} /></button>
                </div>
            </div>
            <form noValidate className="min-h-0 space-y-5 overflow-y-auto overscroll-contain px-6 py-5 sm:px-8" onSubmit={event => { event.preventDefault(); void run(registering ? "register" : "login"); }}>
                <fieldset disabled={!!busy} className="flex min-w-0 flex-col gap-3">
                    {!registering && <label htmlFor="signin-email" className="ui-label">{t("auth.email")}</label>}
                    <input id="signin-email" {...field("email").props} autoFocus required type="email" autoComplete="email" className="ui-input" maxLength={254}
                        aria-label={t("auth.email")} placeholder={registering ? t("auth.email") : "name@example.com"} value={email} onChange={event => {
                            setEmail(event.target.value);
                            setNow(Date.now());
                            setInvalidCode(false);
                            setSentTo("");
                            setOtp("");
                            setError("");
                        }} />
                    {field("email").hint}
                    {registering && <input {...field("displayName").props} required autoComplete="nickname" className="ui-input" maxLength={48}
                        aria-label={t("auth.displayName")} placeholder={t("auth.displayName")} value={displayName}
                        onChange={event => setDisplayName(event.target.value)} />}
                    {registering && field("displayName").hint}
                    {!registering && <div className="ui-signin-password-row">
                        <label htmlFor="signin-password">{t("auth.password")}</label>
                        <button type="button" className="ui-signin-link" onClick={() => {
                            setPassword(""); setShowPassword(false); setSubmitted(false); setTouched({}); setError(""); setRecover(true);
                        }}>{t("auth.forgot")}</button>
                    </div>}
                    <div className="ui-input ui-password-field">
                        <input id="signin-password" {...field("password").props} required type={showPassword ? "text" : "password"}
                            autoComplete={registering ? "new-password" : "current-password"}
                            minLength={registering ? 8 : undefined} maxLength={128} value={password}
                            aria-label={t("auth.password")} placeholder={registering ? t("auth.newPassword") : undefined}
                            onChange={event => { setPassword(event.target.value); setError(""); }} />
                        <button type="button" className="ui-icon-btn" aria-label={t(showPassword ? "auth.hidePassword" : "auth.showPassword")}
                            onMouseDown={event => event.preventDefault()} onClick={() => setShowPassword(value => !value)}>
                            {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                    </div>
                    {field("password").hint}
                    {registering && <>
                        <input {...field("confirmation").props} required type="password" autoComplete="new-password" className="ui-input" maxLength={128}
                            aria-label={t("auth.confirmPassword")} placeholder={t("auth.confirmPassword")} value={confirmation}
                            onChange={event => { setConfirmation(event.target.value); setError(""); }} />
                        {field("confirmation").hint}
                        <div className="flex items-center gap-2">
                            <input {...field("otp").props} required className="ui-input min-w-0" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                                aria-label={t("auth.otp")} placeholder={t("auth.otp")} value={otp} onChange={event => { setInvalidCode(false); setOtp(event.target.value); }} />
                            <button type="button" className="ui-btn ui-btn-secondary tabular-nums" disabled={remaining > 0} onClick={() => void run("send")}>
                                {busy === "send" && spinner}{remaining ? t("auth.resendIn", { seconds: String(remaining) }) : t(sentTo ? "auth.resend" : "auth.sendCode")}</button>
                        </div>
                        {field("otp").hint}
                        {sentTo && <p role="status" className="wrap-anywhere text-xs text-[var(--color-ink-muted)]">{t("auth.codeSent", { email: sentTo })}</p>}
                    </>}
                    <button type="submit" className="ui-btn ui-btn-primary w-full">
                        {(busy === "register" || busy === "login") && spinner}{title}
                    </button>
                    <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost w-full" onClick={() => {
                        setRegistering(!registering);
                        setShowPassword(false);
                        setNow(Date.now());
                        setTouched({});
                        setSubmitted(false);
                        setInvalidCode(false);
                        setDisplayName("");
                        setConfirmation("");
                        setPassword("");
                        setOtp("");
                        setSentTo("");
                        setError("");
                    }}>{t(registering ? "auth.backToLogin" : "auth.goRegister")}</button>
                </fieldset>
                {error && <p role="alert" className="ui-field-error">{error}</p>}
                {!registering && <fieldset disabled={!!busy} className="min-w-0 space-y-3">
                    <div className="flex items-center gap-3 text-xs text-[var(--color-ink-muted)]">
                        <span className="flex-1 border-t border-[var(--color-border-warm)]" />{t("auth.other")}<span className="flex-1 border-t border-[var(--color-border-warm)]" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        <button type="button" className="ui-btn ui-btn-secondary" aria-label={t("auth.passkey.continueWithGoogle")} onClick={() => run("google")}>
                            {busy === "google" ? spinner : <GoogleIcon />}Google
                        </button>
                        <button type="button" className="ui-btn ui-btn-secondary" aria-label={t("auth.passkey.continueWithGitHub")} onClick={() => run("github")}>
                            {busy === "github" ? spinner : <GitHubIcon />}GitHub
                        </button>
                    </div>
                    <button type="button" className="ui-btn ui-btn-ghost w-full" onClick={() => run("passkey")}>
                        {busy === "passkey" ? spinner : <PasskeyIcon />}{t("auth.signInWithPasskey")}
                    </button>
                </fieldset>}
            </form>
        </Dialog>
    );
}
