import { AiToolsSection } from "@/components/ai-tools-section";
import { AI_ENABLED } from "@/lib/ai-enabled";
import { Card, Group, Row, SecondaryButton } from "@/components/settings-ui";
import { LutraDialog } from "@/components/lutra-credentials";
import { lutraAvatar, lutraNumber } from "@/lib/lutra-account";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import {
    ArrowLeft,
    Bot,
    Check,
    ExternalLink,
    Globe,
    KeyRound,
    Languages,
    Loader2,
    LogOut,
    Moon,
    Palette,
    Plus,
    RotateCw,
    Rows3,
    Sun,
    Trash2,
    Type,
    UserRound,
    UserX,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog } from "@/components/dialog";
import { authClient } from "@/lib/auth-client";
import { useAuth } from "@/context/auth-context";
import { useAdapter } from "@/context/adapter-context";
import type { Profile } from "@/lib/adapter";
import { setDarkMode, useIsDark } from "@/lib/dark-mode";
import { setLanguage, useLanguage, useT } from "@/i18n";
import type { Language } from "@/i18n";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

type SectionKey = "account" | "appearance" | "public" | "ai";

type PasskeyRecord = {
    id: string;
    name?: string | null;
    createdAt?: string | Date | null;
};

const FONT_OPTIONS = [
    { value: "sans", fontFamily: '"DM Sans", sans-serif', labelKey: "settings.fontSans" },
    { value: "serif", fontFamily: '"Instrument Serif", Georgia, serif', labelKey: "settings.fontSerif" },
    { value: "mono", fontFamily: "ui-monospace, Menlo, monospace", labelKey: "settings.fontMono" },
] as const;

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;
const RULED_LINES_KEY = "kern-show-lines";

function readSection(section: string | undefined): SectionKey {
    if (section === "ai" && AI_ENABLED) return "ai";
    if (section === "appearance" || section === "public") return section;
    return "account";
}

function readRuledLines(): boolean {
    try {
        return localStorage.getItem(RULED_LINES_KEY) === "true";
    } catch {
        return false;
    }
}

function formatPasskeyDate(value: string | Date | null | undefined, language: Language): string | null {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return new Intl.DateTimeFormat(language === "zh" ? "zh-CN" : "en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
    }).format(date);
}

export function SettingsPage() {
    const t = useT();
    const navigate = useNavigate();
    const { section: sectionParam } = useParams();
    const { loading: authLoading } = useAuth();
    const section = readSection(sectionParam);

    const sections: { key: SectionKey; label: string; icon: typeof UserRound }[] = [
        { key: "account", label: t("settings.nav.account"), icon: UserRound },
        { key: "appearance", label: t("settings.nav.appearance"), icon: Palette },
        { key: "public", label: t("settings.nav.publicPage"), icon: Globe },
        ...(AI_ENABLED ? [{ key: "ai" as const, label: t("settings.nav.ai"), icon: Bot }] : []),
    ];

    return (
        <div className="min-h-screen bg-[var(--color-paper)]">
            <div className="sticky top-0 z-20 border-b border-[var(--color-border-warm)]/60 bg-[var(--color-paper)]/85 backdrop-blur-xl">
                <div className="mx-auto w-full max-w-2xl px-4 pb-2.5 pt-3 sm:px-6 sm:pb-3 sm:pt-3.5">
                    <header className="relative flex h-9 items-center justify-center">
                        <button
                            type="button"
                            onClick={() => navigate("/")}
                            aria-label={t("common.back")}
                            className="absolute left-0 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--color-border-warm)]/70 bg-[var(--color-card)] text-[var(--color-ink-muted)] shadow-hairline transition-colors hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)]"
                        >
                            <ArrowLeft size={16} />
                        </button>
                        <h1 className="text-[16px] font-semibold tracking-[-0.01em] text-[var(--color-ink)]">
                            {t("settings.title")}
                        </h1>
                    </header>

                    <nav aria-label={t("settings.title")} className="mt-2.5 flex justify-center">
                        <div className="flex max-w-full gap-1 overflow-x-auto rounded-full border border-[var(--color-border-warm)]/70 bg-[var(--color-card)] p-1 shadow-hairline">
                            {sections.map(({ key, label, icon: Icon }) => {
                                const active = section === key;
                                return (
                                    <button
                                        key={key}
                                        type="button"
                                        onClick={() => navigate(`/settings/${key}`)}
                                        aria-current={active ? "page" : undefined}
                                        className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-colors ${
                                            active
                                                ? "bg-[var(--color-sidebar-active)] text-[var(--color-ink)]"
                                                : "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                                        }`}
                                    >
                                        <Icon size={14} strokeWidth={1.8} />
                                        {label}
                                    </button>
                                );
                            })}
                        </div>
                    </nav>
                </div>
            </div>

            <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col px-4 pb-20 pt-6 sm:px-6">
                <main className="min-w-0">
                    {authLoading ? (
                        <div className="flex items-center justify-center gap-2 py-20 text-[13px] text-[var(--color-ink-muted)]">
                            <Loader2 size={15} className="animate-spin" />
                            {t("common.loading")}
                        </div>
                    ) : section === "account" ? (
                        <AccountSection />
                    ) : section === "appearance" ? (
                        <AppearanceSection />
                    ) : section === "ai" && AI_ENABLED ? (
                        <AiToolsSection />
                    ) : (
                        <PublicPageSection />
                    )}
                </main>
            </div>
        </div>
    );
}

function AccountSection() {
    const t = useT();
    const language = useLanguage();
    const navigate = useNavigate();
    const adapter = useAdapter();
    const { user, signOut } = useAuth();
    const [credentialDialog, setCredentialDialog] = useState<"edit" | "claim" | "login" | "change" | null>(null);
    const dialog = credentialDialog && <LutraDialog mode={credentialDialog} name={user?.name ?? ""} image={user?.image} temporary={user?.isAnonymous}
        onClose={() => setCredentialDialog(null)} />;
    const isAnonymous = !user || user.isAnonymous || !user.email;

    const [passkeys, setPasskeys] = useState<PasskeyRecord[]>([]);
    const [passkeysLoading, setPasskeysLoading] = useState(false);
    const [passkeysLoadFailed, setPasskeysLoadFailed] = useState(false);
    const [addingPasskey, setAddingPasskey] = useState(false);
    const [pendingDeletePasskey, setPendingDeletePasskey] = useState<PasskeyRecord | null>(null);
    const [deletingPasskey, setDeletingPasskey] = useState(false);
    const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
    const [deletingAccount, setDeletingAccount] = useState(false);

    const loadPasskeys = useCallback(async () => {
        setPasskeysLoading(true);
        setPasskeysLoadFailed(false);
        try {
            const result = await authClient.passkey.listUserPasskeys();
            if (result.error) throw new Error(result.error.message || "Failed to load passkeys");
            setPasskeys(Array.isArray(result.data) ? (result.data as PasskeyRecord[]) : []);
        } catch {
            setPasskeysLoadFailed(true);
        } finally {
            setPasskeysLoading(false);
        }
    }, []);

    useEffect(() => {
        if (isAnonymous) return;
        void loadPasskeys();
    }, [isAnonymous, loadPasskeys]);

    const handleAddPasskey = async () => {
        setAddingPasskey(true);
        try {
            const result = await authClient.passkey.addPasskey({ name: t("settings.account.passkeyName") });
            if (result?.error) throw new Error(result.error.message || "Failed to add passkey");
            toast.success(t("settings.account.passkeyAdded"));
            await loadPasskeys();
        } catch {
            toast.error(t("settings.account.addPasskeyFailed"));
        } finally {
            setAddingPasskey(false);
        }
    };

    const handleDeletePasskey = async () => {
        if (!pendingDeletePasskey) return;
        setDeletingPasskey(true);
        try {
            const result = await authClient.passkey.deletePasskey({ id: pendingDeletePasskey.id });
            if (result?.error) throw new Error(result.error.message || "Failed to delete passkey");
            setPasskeys((current) => current.filter((passkey) => passkey.id !== pendingDeletePasskey.id));
            setPendingDeletePasskey(null);
            toast.success(t("settings.account.passkeyDeleted"));
        } catch {
            toast.error(t("settings.account.passkeyDeleteFailed"));
        } finally {
            setDeletingPasskey(false);
        }
    };

    const handleSignOut = async () => {
        try {
            await signOut();
            navigate("/");
        } catch {
            toast.error(t("settings.signOutFailed"));
        }
    };

    const handleDeleteAccount = async () => {
        setDeletingAccount(true);
        try {
            await adapter.deleteAccount();
            await signOut().catch(() => {});
            window.location.reload();
        } catch (error) {
            toast.error(error instanceof Error && error.message ? error.message : t("settings.deleteFailed"));
            setDeletingAccount(false);
            setConfirmDeleteAccount(false);
        }
    };

    if (isAnonymous) {
        return (
            <div className="space-y-6">
                {dialog}
                <Group label={t("settings.nav.account")}>
                    {user?.isAnonymous ? <Card>
                        <Row icon={<KeyRound size={16} />} title={lutraNumber(user.email) ?? t("auth.lutra.pending")}
                            description={t("auth.lutra.expiry")}
                            trailing={<SecondaryButton onClick={() => setCredentialDialog("claim")}>{t("auth.lutra.claim")}</SecondaryButton>} />
                        <Row icon={<UserRound size={16} />} title={t("auth.lutra.switch")}
                            trailing={<SecondaryButton onClick={() => setCredentialDialog("login")}>{t("auth.lutra.login")}</SecondaryButton>} />
                    </Card> :
                    <Card>
                        <Row
                            icon={<UserRound size={16} />}
                            description={
                                <span className="text-[13px] leading-relaxed text-[var(--color-ink-muted)]">
                                    {t("settings.account.signInRequired")}
                                </span>
                            }
                            trailing={
                                <SecondaryButton onClick={() => navigate("/")}>
                                    {t("settings.publicSection.backToNotes")}
                                </SecondaryButton>
                            }
                        />
                    </Card>}
                </Group>
            </div>
        );
    }

    const displayName = user?.name || user?.email || t("settings.mobile.appUser");
    const initial = lutraAvatar(user?.image) ?? (displayName.trim().charAt(0).toUpperCase() || "?");
    const deletingPasskeyName = pendingDeletePasskey?.name || t("settings.account.unnamedPasskey");

    return (
        <div className="space-y-6">
            {dialog}
            <Group label={t("settings.groups.profile")}>
                <Card>
                    <div className="flex items-center gap-4 px-4 py-4 sm:px-5">
                        <div
                            aria-hidden
                            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--color-ink)] text-[16px] font-medium text-[var(--color-paper)]"
                        >
                            {initial}
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-[14.5px] font-semibold text-[var(--color-ink)]">{displayName}</p>
                            {user?.email && (
                                <p className="mt-0.5 truncate text-[12.5px] text-[var(--color-ink-muted)]">{lutraNumber(user.email) ?? user.email}</p>
                            )}
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--color-paper)] px-2.5 py-1 text-[11px] text-[var(--color-ink-muted)]">
                            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            {t("settings.account.signedIn")}
                        </span>
                    </div>
                </Card>
            </Group>

            <Group label={t("settings.groups.security")}>
                <Card className="divide-y divide-[var(--color-border-warm)]/60">
                    {lutraNumber(user.email) && <>
                        <Row icon={<UserRound size={16} />} title={t("auth.lutra.nickname")}
                            trailing={<SecondaryButton onClick={() => setCredentialDialog("edit")}>{t("auth.lutra.edit")}</SecondaryButton>} />
                        <Row icon={<KeyRound size={16} />} title={t("auth.lutra.password")}
                            trailing={<SecondaryButton onClick={() => setCredentialDialog("change")}>{t("auth.lutra.change")}</SecondaryButton>} />
                    </>}
                    <Row
                        icon={<KeyRound size={16} />}
                        title={t("settings.account.passkeys")}
                        description={t("settings.account.passkeysDescription")}
                    />

                    {passkeysLoading ? (
                        <Row
                            description={
                                <span className="flex items-center gap-2 text-[12.5px] text-[var(--color-ink-muted)]">
                                    <Loader2 size={14} className="animate-spin" />
                                    {t("settings.account.passkeysLoading")}
                                </span>
                            }
                        />
                    ) : passkeysLoadFailed ? (
                        <Row
                            description={<span className="text-[12.5px] text-red-500">{t("settings.account.passkeysLoadFailed")}</span>}
                            trailing={
                                <SecondaryButton onClick={() => void loadPasskeys()}>
                                    <RotateCw size={13} />
                                    {t("settings.publicSection.retry")}
                                </SecondaryButton>
                            }
                        />
                    ) : passkeys.length === 0 ? (
                        <Row
                            description={<span className="text-[12.5px] text-[var(--color-ink-muted)]">{t("settings.account.noPasskeys")}</span>}
                            trailing={
                                <SecondaryButton onClick={handleAddPasskey} disabled={addingPasskey}>
                                    {addingPasskey ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                                    {t("settings.account.addPasskey")}
                                </SecondaryButton>
                            }
                        />
                    ) : (
                        <>
                            {passkeys.map((passkey) => {
                                const addedOn = formatPasskeyDate(passkey.createdAt, language);
                                const passkeyLabel = passkey.name || t("settings.account.unnamedPasskey");
                                return (
                                    <Row
                                        key={passkey.id}
                                        icon={<KeyRound size={15} />}
                                        title={passkeyLabel}
                                        description={addedOn ? t("settings.account.addedOn", { date: addedOn }) : undefined}
                                        trailing={
                                            <button
                                                type="button"
                                                onClick={() => setPendingDeletePasskey(passkey)}
                                                aria-label={`${t("settings.account.deletePasskey")}: ${passkeyLabel}`}
                                                title={t("settings.account.deletePasskey")}
                                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-red-500/10 hover:text-red-500"
                                            >
                                                <Trash2 size={15} />
                                            </button>
                                        }
                                    />
                                );
                            })}
                            <button
                                type="button"
                                onClick={handleAddPasskey}
                                disabled={addingPasskey}
                                className="flex w-full items-center gap-2 px-4 py-3 text-left text-[12.5px] font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-paper)]/50 hover:text-[var(--color-ink)] disabled:opacity-50 sm:px-5"
                            >
                                {addingPasskey ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                                {t("settings.account.addAnotherPasskey")}
                            </button>
                        </>
                    )}
                </Card>
            </Group>
            <Group label={t("settings.groups.session")}>
                <Card>
                    <Row
                        icon={<LogOut size={16} />}
                        title={t("settings.account.session")}
                        description={t("settings.account.signOutHint")}
                        trailing={<SecondaryButton onClick={() => void handleSignOut()}>{t("settings.signOut")}</SecondaryButton>}
                    />
                </Card>
            </Group>

            <Group label={t("settings.groups.danger")}>
                <Card className="border-red-500/15">
                    <Row
                        icon={<UserX size={16} />}
                        iconClassName="bg-red-500/10 text-red-500"
                        title={<span className="text-red-500">{t("settings.mobile.deleteAccount")}</span>}
                        description={t("settings.account.deleteAccountHint")}
                        trailing={
                            <button
                                type="button"
                                onClick={() => setConfirmDeleteAccount(true)}
                                className="inline-flex items-center justify-center rounded-xl border border-red-500/25 px-3.5 py-2 text-[12.5px] font-medium text-red-500 transition-colors hover:bg-red-500/10"
                            >
                                {t("settings.mobile.deleteAccount")}
                            </button>
                        }
                    />
                </Card>
            </Group>

            <Dialog
                open={confirmDeleteAccount}
                onClose={() => {
                    if (!deletingAccount) setConfirmDeleteAccount(false);
                }}
                title={t("settings.deleteQuestion")}
                panelClassName="w-full max-w-sm p-5 space-y-4"
            >
                <div className="space-y-1.5">
                    <h2 className="font-serif text-lg text-[var(--color-ink)]">{t("settings.deleteQuestion")}</h2>
                    <p className="text-[13px] leading-relaxed text-[var(--color-ink-muted)]">{t("settings.deleteDescription")}</p>
                </div>
                <div className="flex gap-2">
                    <button
                        type="button"
                        onClick={() => setConfirmDeleteAccount(false)}
                        disabled={deletingAccount}
                        className="flex-1 rounded-xl bg-[var(--color-sidebar-active)] py-2.5 text-[14px] font-medium text-[var(--color-ink)] transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                        {t("settings.cancel")}
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleDeleteAccount()}
                        disabled={deletingAccount}
                        className="flex-1 rounded-xl bg-red-500 py-2.5 text-[14px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                    >
                        {deletingAccount ? t("settings.deleting") : t("settings.delete")}
                    </button>
                </div>
            </Dialog>

            <Dialog
                open={pendingDeletePasskey !== null}
                onClose={() => {
                    if (!deletingPasskey) setPendingDeletePasskey(null);
                }}
                title={t("settings.account.deletePasskeyQuestion")}
                panelClassName="w-full max-w-sm p-5 space-y-4"
            >
                <div className="space-y-1.5">
                    <h2 className="font-serif text-lg text-[var(--color-ink)]">{t("settings.account.deletePasskeyQuestion")}</h2>
                    <p className="text-[13px] leading-relaxed text-[var(--color-ink-muted)]">
                        {deletingPasskeyName} · {t("settings.account.deletePasskeyDescription")}
                    </p>
                </div>
                <div className="flex gap-2">
                    <button
                        type="button"
                        onClick={() => setPendingDeletePasskey(null)}
                        disabled={deletingPasskey}
                        className="flex-1 rounded-xl bg-[var(--color-sidebar-active)] py-2.5 text-[14px] font-medium text-[var(--color-ink)] transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                        {t("settings.cancel")}
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleDeletePasskey()}
                        disabled={deletingPasskey}
                        className="flex-1 rounded-xl bg-red-500 py-2.5 text-[14px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                    >
                        {t("settings.account.deletePasskey")}
                    </button>
                </div>
            </Dialog>
        </div>
    );
}

function AppearanceSection() {
    const t = useT();
    const language = useLanguage();
    const dark = useIsDark();
    const [ruledLines, setRuledLines] = useState(readRuledLines);

    const toggleRuledLines = () => {
        const next = !ruledLines;
        setRuledLines(next);
        try {
            localStorage.setItem(RULED_LINES_KEY, String(next));
        } catch {}
        window.dispatchEvent(new CustomEvent("kern:toggle-ruled-lines"));
    };

    return (
        <div className="space-y-6">
            <Group label={t("settings.nav.appearance")}>
                <Card className="divide-y divide-[var(--color-border-warm)]/60">
                    <Row
                        icon={dark ? <Moon size={16} /> : <Sun size={16} />}
                        title={t("settings.theme")}
                        description={t("settings.appearance.themeDescription")}
                        trailing={
                            <SegmentedControl
                                label={t("settings.theme")}
                                value={dark ? "dark" : "light"}
                                onChange={(value) => setDarkMode(value === "dark")}
                                options={[
                                    { value: "light", label: t("settings.light"), icon: <Sun size={13} /> },
                                    { value: "dark", label: t("settings.dark"), icon: <Moon size={13} /> },
                                ]}
                            />
                        }
                    />
                    <Row
                        icon={<Languages size={16} />}
                        title={t("settings.interfaceLanguage")}
                        description={t("settings.appearance.languageDescription")}
                        trailing={
                            <SegmentedControl
                                label={t("settings.interfaceLanguage")}
                                value={language}
                                onChange={(value) => setLanguage(value as Language)}
                                options={[
                                    { value: "en", label: t("settings.english") },
                                    { value: "zh", label: t("settings.chinese") },
                                ]}
                            />
                        }
                    />
                    <Row
                        icon={<Rows3 size={16} />}
                        title={t("settings.appearance.ruledLines")}
                        description={t("settings.appearance.ruledLinesDescription")}
                        trailing={
                            <ToggleSwitch
                                checked={ruledLines}
                                onChange={toggleRuledLines}
                                label={t("settings.appearance.ruledLines")}
                            />
                        }
                    />
                </Card>
            </Group>
        </div>
    );
}

function PublicPageSection() {
    const t = useT();
    const reduced = useReducedMotion();
    const adapter = useAdapter();
    const navigate = useNavigate();
    const { user } = useAuth();
    const isAnonymous = !user || user.isAnonymous || !user.email;

    const [profile, setProfile] = useState<Profile | null>(null);
    const [savedProfile, setSavedProfile] = useState<Profile | null>(null);
    const [loadFailed, setLoadFailed] = useState(false);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [saveError, setSaveError] = useState("");
    const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const loadProfile = useCallback(async () => {
        setLoadFailed(false);
        try {
            const loaded = await adapter.getProfile();
            setProfile(loaded);
            setSavedProfile(loaded);
            setSaveError("");
        } catch {
            setLoadFailed(true);
        }
    }, [adapter]);

    useEffect(() => {
        if (isAnonymous) return;
        void loadProfile();
    }, [isAnonymous, loadProfile]);

    useEffect(() => {
        return () => {
            if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
        };
    }, []);

    if (isAnonymous) {
        return (
            <div className="space-y-6">
                <Group label={t("settings.nav.publicPage")}>
                    <Card>
                        <Row
                            icon={<Globe size={16} />}
                            title={t("settings.publicSection.signInTitle")}
                            description={t("settings.publicSection.signInBody")}
                            trailing={
                                <SecondaryButton onClick={() => navigate("/")}>
                                    {t("settings.publicSection.backToNotes")}
                                </SecondaryButton>
                            }
                        />
                    </Card>
                </Group>
            </div>
        );
    }

    if (loadFailed) {
        return (
            <div className="space-y-6">
                <Group label={t("settings.publicSection.pageDetails")}>
                    <Card>
                        <Row
                            description={<span className="text-[12.5px] text-red-500">{t("settings.publicSection.loadFailed")}</span>}
                            trailing={
                                <SecondaryButton onClick={() => void loadProfile()}>
                                    <RotateCw size={13} />
                                    {t("settings.publicSection.retry")}
                                </SecondaryButton>
                            }
                        />
                    </Card>
                </Group>
            </div>
        );
    }

    if (!profile || !savedProfile) {
        return (
            <div className="space-y-6">
                <Group label={t("settings.publicSection.pageDetails")}>
                    <Card>
                        <Row
                            description={
                                <span className="flex items-center gap-2 text-[12.5px] text-[var(--color-ink-muted)]">
                                    <Loader2 size={14} className="animate-spin" />
                                    {t("common.loading")}
                                </span>
                            }
                        />
                    </Card>
                </Group>
            </div>
        );
    }

    const username = profile.username ?? "";
    const usernameInvalid = username.length > 0 && !USERNAME_PATTERN.test(username);
    const dirty = profile.username !== savedProfile.username
        || profile.pageTitle !== savedProfile.pageTitle
        || profile.pageDescription !== savedProfile.pageDescription
        || profile.font !== savedProfile.font
        || profile.colorMode !== savedProfile.colorMode;
    const publicUrl = savedProfile.username ? adapter.getPublicPageUrl(savedProfile.username) : null;

    const reveal = (delay: number) => ({
        initial: reduced ? false : { opacity: 0, y: 10 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.38, delay, ease: [0.22, 1, 0.36, 1] as const },
    });

    const updateDraft = (patch: Partial<Profile>) => {
        setProfile((current) => (current ? { ...current, ...patch } : current));
        setSaved(false);
        setSaveError("");
    };

    const handleSave = async () => {
        if (usernameInvalid || !profile) return;
        setSaving(true);
        setSaveError("");
        try {
            await adapter.updateProfile(profile);
            setSavedProfile(profile);
            setSaved(true);
            if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
            savedTimerRef.current = setTimeout(() => setSaved(false), 2000);
        } catch (error) {
            const status = typeof error === "object" && error !== null && "status" in error
                ? Number((error as { status?: unknown }).status)
                : undefined;
            if (status === 409) {
                setSaveError(t("settings.publicSection.usernameTaken"));
            } else if (status === 400) {
                setSaveError(t("settings.publicSection.usernameUnavailable"));
            } else if (error instanceof Error && error.message && !/^Failed to update profile: \d+/.test(error.message)) {
                setSaveError(error.message);
            } else {
                setSaveError(t("settings.failedToSave"));
            }
        } finally {
            setSaving(false);
        }
    };

    const inputClassName = "w-full rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-paper)] px-3.5 py-2.5 text-[13.5px] text-[var(--color-ink)] outline-none transition-[border-color,box-shadow,background-color] duration-200 placeholder:text-[var(--color-ink-muted)]/60 focus:border-[var(--color-accent)] focus:bg-[var(--color-card)] focus:shadow-[0_0_0_4px_var(--color-sidebar-active)]";

    return (
        <div className="space-y-6">
            <motion.div {...reveal(0)} className="relative overflow-hidden rounded-2xl border border-[var(--color-border-warm)]/70 bg-[var(--color-card)] px-4 py-4 shadow-card sm:px-5 sm:py-5">
                <div className="absolute inset-x-0 top-0 h-px bg-[var(--color-ink)]/10" />
                <div className="flex items-start gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-[var(--color-paper)] text-[var(--color-ink-muted)] shadow-hairline">
                        <Globe size={17} strokeWidth={1.7} />
                    </span>
                    <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--color-ink-muted)]">{t("settings.nav.publicPage")}</p>
                        <h2 className="mt-1 truncate text-[17px] font-semibold tracking-[-0.02em] text-[var(--color-ink)]">
                            {profile.pageTitle || t("settings.publicSection.pageDetails")}
                        </h2>
                        <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-[var(--color-ink-muted)]">
                            {profile.pageDescription || t("settings.publicSection.description")}
                        </p>
                    </div>
                </div>
                <div className="mt-4 flex min-w-0 items-center gap-2 border-t border-[var(--color-border-warm)]/60 pt-3">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${publicUrl ? "bg-emerald-500" : "bg-[var(--color-ink-muted)]/40"}`} />
                    {publicUrl ? (
                        <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="group inline-flex min-w-0 items-center gap-1.5 text-[12px] text-[var(--color-accent)] transition-opacity hover:opacity-70">
                            <span className="truncate">{publicUrl}</span>
                            <ExternalLink size={12} className="shrink-0 transition-transform duration-200 group-hover:translate-x-0.5" />
                        </a>
                    ) : (
                        <span className="text-[12px] text-[var(--color-ink-muted)]">{t("settings.publicSection.noPublicLink")}</span>
                    )}
                </div>
            </motion.div>

            <motion.div {...reveal(0.06)}>
            <Group label={t("settings.publicSection.pageDetails")}>
                <Card className="divide-y divide-[var(--color-border-warm)]/60">
                    <div className="space-y-2 px-4 py-4 sm:px-5">
                        <label htmlFor="settings-username" className="block text-[13px] font-medium text-[var(--color-ink)]">
                            {t("settings.username")}
                        </label>
                        <div
                            className={`flex items-center overflow-hidden rounded-xl border bg-[var(--color-paper)] transition-[border-color,box-shadow,background-color] duration-200 focus-within:border-[var(--color-accent)] focus-within:bg-[var(--color-card)] focus-within:shadow-[0_0_0_4px_var(--color-sidebar-active)] ${
                                usernameInvalid ? "border-red-500/60" : "border-[var(--color-border-warm)]"
                            }`}
                        >
                            <span className="border-r border-[var(--color-border-warm)] px-3 py-2.5 font-mono text-[12px] text-[var(--color-ink-muted)]">
                                /u/
                            </span>
                            <input
                                id="settings-username"
                                value={username}
                                maxLength={30}
                                onChange={(event) => updateDraft({ username: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
                                placeholder={t("settings.usernamePlaceholder")}
                                aria-invalid={usernameInvalid}
                                aria-describedby="settings-username-hint"
                                className="min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-[13.5px] text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-muted)]/60"
                            />
                        </div>
                        <p
                            id="settings-username-hint"
                            className={`text-[12px] leading-relaxed ${usernameInvalid ? "text-red-500" : "text-[var(--color-ink-muted)]"}`}
                        >
                            {usernameInvalid ? t("settings.publicSection.usernameInvalid") : t("settings.publicSection.usernameHint")}
                        </p>
                        <div className="flex min-w-0 items-center gap-2 rounded-xl bg-[var(--color-paper)]/60 px-3.5 py-2.5">
                            {publicUrl ? (
                                <a
                                    href={publicUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex min-w-0 items-center gap-1.5 text-[12.5px] text-[var(--color-accent)] hover:underline"
                                >
                                    <span className="truncate">{publicUrl}</span>
                                    <ExternalLink size={13} className="shrink-0" />
                                </a>
                            ) : (
                                <span className="text-[12.5px] text-[var(--color-ink-muted)]">{t("settings.publicSection.noPublicLink")}</span>
                            )}
                        </div>
                    </div>

                    <div className="space-y-2 px-4 py-4 sm:px-5">
                        <label htmlFor="settings-page-title" className="block text-[13px] font-medium text-[var(--color-ink)]">
                            {t("settings.pageTitle")}
                        </label>
                        <input
                            id="settings-page-title"
                            value={profile.pageTitle}
                            onChange={(event) => updateDraft({ pageTitle: event.target.value })}
                            placeholder={t("settings.pageTitlePlaceholder")}
                            className={inputClassName}
                        />
                    </div>

                    <div className="space-y-2 px-4 py-4 sm:px-5">
                        <label htmlFor="settings-description" className="block text-[13px] font-medium text-[var(--color-ink)]">
                            {t("settings.description")}
                        </label>
                        <textarea
                            id="settings-description"
                            value={profile.pageDescription}
                            onChange={(event) => updateDraft({ pageDescription: event.target.value })}
                            placeholder={t("settings.descriptionPlaceholder")}
                            rows={4}
                            className={`${inputClassName} resize-none`}
                        />
                    </div>
                </Card>
            </Group>
            </motion.div>

            <motion.div {...reveal(0.12)}>
            <Group label={t("settings.publicSection.pageStyle")}>
                <Card className="divide-y divide-[var(--color-border-warm)]/60">
                    <Row
                        icon={<Type size={16} />}
                        title={t("settings.font")}
                        trailing={
                            <SegmentedControl
                                label={t("settings.font")}
                                value={profile.font}
                                onChange={(value) => updateDraft({ font: value as Profile["font"] })}
                                options={FONT_OPTIONS.map((option) => ({
                                    value: option.value,
                                    label: <span style={{ fontFamily: option.fontFamily }}>{t(option.labelKey)}</span>,
                                }))}
                            />
                        }
                    />
                    <Row
                        icon={profile.colorMode === "dark" ? <Moon size={16} /> : <Sun size={16} />}
                        title={t("settings.theme")}
                        trailing={
                            <SegmentedControl
                                label={t("settings.theme")}
                                value={profile.colorMode}
                                onChange={(value) => updateDraft({ colorMode: value as Profile["colorMode"] })}
                                options={[
                                    { value: "light", label: t("settings.light"), icon: <Sun size={13} /> },
                                    { value: "dark", label: t("settings.dark"), icon: <Moon size={13} /> },
                                ]}
                            />
                        }
                    />
                </Card>
            </Group>
            </motion.div>

            <motion.div layout transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }} className="sticky bottom-4 z-10 flex flex-col gap-3 rounded-2xl border border-[var(--color-border-warm)]/70 bg-[var(--color-card)]/95 px-4 py-3 shadow-card backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="min-w-0 flex-1">
                    <AnimatePresence initial={false} mode="wait">
                        {saveError ? (
                            <motion.p key="save-error" role="alert" className="text-[13px] text-red-500" initial={reduced ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={reduced ? undefined : { opacity: 0, y: -4 }}>
                                {saveError}
                            </motion.p>
                        ) : saved ? (
                            <motion.p key="saved" className="flex items-center gap-1.5 text-[13px] text-[var(--color-ink)]" initial={reduced ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={reduced ? undefined : { opacity: 0, y: -4 }}>
                                <Check size={14} />
                                {t("settings.saved")}
                            </motion.p>
                        ) : (
                            <motion.p key={dirty ? "dirty" : "clean"} className="text-[13px] text-[var(--color-ink-muted)]" initial={reduced ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={reduced ? undefined : { opacity: 0, y: -4 }}>
                                {dirty ? t("settings.publicSection.unsaved") : t("settings.publicSection.allSaved")}
                            </motion.p>
                        )}
                    </AnimatePresence>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    {publicUrl && (
                        <a
                            href={publicUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--color-accent)] hover:underline"
                        >
                            <ExternalLink size={13} />
                            {t("settings.viewPublicPage")}
                        </a>
                    )}
                    <PrimaryButton onClick={() => void handleSave()} disabled={saving || !dirty || usernameInvalid}>
                        {saving ? <Loader2 size={14} className="animate-spin" /> : null}
                        {saved ? t("settings.saved") : saving ? t("settings.saving") : t("settings.save")}
                    </PrimaryButton>
                </div>
            </motion.div>
        </div>
    );
}

function SegmentedControl({
    label,
    value,
    options,
    onChange,
}: {
    label: string;
    value: string;
    options: { value: string; label: ReactNode; icon?: ReactNode }[];
    onChange: (value: string) => void;
}) {
    return (
        <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl bg-[var(--color-paper)] p-1">
            {options.map((option) => {
                const selected = option.value === value;
                return (
                    <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => onChange(option.value)}
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-all ${
                            selected
                                ? "bg-[var(--color-card)] text-[var(--color-ink)] shadow-hairline dark:bg-[var(--color-sidebar-active)]"
                                : "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                        }`}
                    >
                        {option.icon}
                        {option.label}
                    </button>
                );
            })}
        </div>
    );
}

function ToggleSwitch({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={label}
            onClick={onChange}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                checked ? "bg-[var(--color-accent)]" : "bg-[var(--color-border-warm)]"
            }`}
        >
            <span
                aria-hidden
                className={`inline-block h-5 w-5 rounded-full bg-[var(--color-paper)] shadow-sm transition-transform ${
                    checked ? "translate-x-[22px]" : "translate-x-0.5"
                }`}
            />
        </button>
    );
}

function PrimaryButton({
    children,
    onClick,
    disabled,
}: {
    children: ReactNode;
    onClick: () => void;
    disabled?: boolean;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--color-ink)] px-4 py-2 text-[13px] font-medium text-[var(--color-paper)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
            {children}
        </button>
    );
}
