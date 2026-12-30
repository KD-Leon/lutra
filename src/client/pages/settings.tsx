import { AiToolsSection } from "@/components/ai-tools-section";
import { DataSection } from "@/components/data-section";
import { Card, Group, Row, SecondaryButton } from "@/components/settings-ui";
import { LutraDialog } from "@/components/lutra-credentials";
import { lutraAvatar, lutraNumber } from "@/lib/lutra-account";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useNavigate } from "react-router";
import {
    Bot,
    Check,
    Database,
    ExternalLink,
    Fingerprint,
    Globe,
    Loader2,
    Monitor,
    Moon,
    Palette,
    Plus,
    RotateCw,
    Sun,
    Trash2,
    UserRound,
    X,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog } from "@/components/dialog";
import { authClient } from "@/lib/auth-client";
import { useAuth } from "@/context/auth-context";
import { useAdapter } from "@/context/adapter-context";
import type { Profile } from "@/lib/adapter";
import { setTheme, useThemeMode, type ThemeMode } from "@/lib/dark-mode";
import { setLanguage, useLanguage, useT } from "@/i18n";
import type { Language } from "@/i18n";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { WallpaperPicker } from "@/components/note-style-panel";
import { EDITOR_FONT_KEY, EDITOR_WALLPAPER_KEY, SYNC_WALLPAPER_KEY, syncedWallpaper, readEditorFont, readEditorWallpaper, type EditorFont, type EditorWallpaper } from "@/lib/editor-style";

type SectionKey = "account" | "appearance" | "public" | "ai" | "data";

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

const EDITOR_FONT_OPTIONS: { value: EditorFont; labelKey: "settings.editorFontSystem" | "settings.editorFontSerif" | "settings.editorFontMono"; sample: string }[] = [
    { value: "system", labelKey: "settings.editorFontSystem", sample: "Aa" },
    { value: "serif", labelKey: "settings.editorFontSerif", sample: "Aa" },
    { value: "mono", labelKey: "settings.editorFontMono", sample: "00" },
];


function readSection(section: string | undefined): SectionKey {
    if (section === "appearance" || section === "public" || section === "ai" || section === "data") return section;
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

export function SettingsPage({ open, section: sectionParam, onClose }: { open: boolean; section: string | undefined; onClose: () => void }) {
    const t = useT();
    const navigate = useNavigate();
    const { loading: authLoading } = useAuth();
    const section = readSection(sectionParam);
    const scroller = useRef<HTMLDivElement>(null);

    const sections: { key: SectionKey; label: string; icon: typeof UserRound }[] = [
        { key: "account", label: t("settings.nav.account"), icon: UserRound },
        { key: "appearance", label: t("settings.nav.appearance"), icon: Palette },
        { key: "public", label: t("settings.nav.publicPage"), icon: Globe },
        { key: "ai", label: t("settings.nav.ai"), icon: Bot },
        { key: "data", label: t("settings.nav.data"), icon: Database },
    ];
    const current = sections.find(({ key }) => key === section) ?? sections[0];

    const nav = useRef<HTMLElement>(null);

    useEffect(() => {
        scroller.current?.scrollTo({ top: 0 });
        const list = nav.current;
        const active = list?.querySelector<HTMLElement>('[aria-current="page"]');
        if (!list || !active || list.scrollWidth <= list.clientWidth) return;
        const box = list.getBoundingClientRect();
        const item = active.getBoundingClientRect();
        if (item.right > box.right) list.scrollLeft += item.right - box.right + 8;
        else if (item.left < box.left) list.scrollLeft -= box.left - item.left + 8;
    }, [section, open]);

    const moveFocus = (event: KeyboardEvent<HTMLElement>) => {
        const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
        if (!step) return;
        const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (index < 0) return;
        event.preventDefault();
        buttons[(index + step + buttons.length) % buttons.length].focus();
    };

    return (
        <Dialog
            open={open}
            onClose={onClose}
            title={t("settings.title")}
            panelClassName="relative flex h-[min(560px,calc(100dvh-32px))] w-full max-w-[760px] flex-col overflow-hidden overscroll-contain sm:flex-row"
        >
            <div data-settings-dialog className="flex shrink-0 flex-col border-b border-[var(--color-border-warm)] bg-[var(--color-sidebar)] sm:w-[168px] sm:border-r sm:border-b-0">
                <p aria-hidden className="px-4 pt-3.5 pb-2 text-[13px] font-semibold text-[var(--color-ink)] max-sm:hidden">{t("settings.title")}</p>
                <nav
                    ref={nav}
                    aria-label={t("settings.title")}
                    onKeyDown={moveFocus}
                    className="scrollbar-hide flex gap-0.5 overflow-x-auto p-2 max-sm:mr-11 sm:flex-col sm:pt-0"
                >
                    {sections.map(({ key, label, icon: Icon }) => {
                        const active = section === key;
                        return (
                            <button
                                key={key}
                                type="button"
                                autoFocus={active}
                                onClick={() => navigate(`/settings/${key}`, { replace: true })}
                                aria-current={active ? "page" : undefined}
                                className="group flex h-[30px] shrink-0 items-center gap-2 rounded-md px-2 text-[13px] text-[var(--color-ink)]/75 transition-colors duration-100 hover:bg-hover hover:text-[var(--color-ink)] focus-visible:-outline-offset-2 aria-[current=page]:bg-pressed aria-[current=page]:font-medium aria-[current=page]:text-[var(--color-ink)] forced-colors:aria-[current=page]:outline"
                            >
                                <Icon size={15} strokeWidth={1.7} aria-hidden className="shrink-0 text-[var(--color-ink-muted)] group-hover:text-[var(--color-ink)] group-aria-[current=page]:text-[var(--color-ink)]" />
                                {label}
                            </button>
                        );
                    })}
                </nav>
            </div>

            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div className="flex h-12 shrink-0 items-center px-5">
                    <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--color-ink)]">{current.label}</h2>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label={t("common.close")}
                    data-tip={t("common.close")}
                    data-tip-keys="Esc"
                    className="ui-icon-btn absolute top-1.5 right-2 z-10 sm:top-2.5 sm:right-2.5"
                >
                    <X size={15} strokeWidth={1.7} />
                </button>
                <div ref={scroller} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-5 pb-5">
                    {authLoading ? (
                        <div className="flex items-center justify-center gap-2 py-20 text-[13px] text-[var(--color-ink-muted)]">
                            <Loader2 size={15} className="animate-spin" />
                            {t("common.loading")}
                        </div>
                    ) : section === "account" ? (
                        <AccountSection />
                    ) : section === "appearance" ? (
                        <AppearanceSection />
                    ) : section === "ai" ? (
                        <AiToolsSection />
                    ) : section === "data" ? (
                        <DataSection />
                    ) : (
                        <PublicPageSection />
                    )}
                </div>
            </div>
        </Dialog>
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
    const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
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
            navigate("/", { replace: true });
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
            <div>
                {dialog}
                <Group>
                    {user?.isAnonymous ? <Card>
                        <Row title={lutraNumber(user.email) ?? t("auth.lutra.pending")}
                            description={t("auth.lutra.expiry")}
                            trailing={<SecondaryButton onClick={() => setCredentialDialog("claim")}>{t("auth.lutra.claim")}</SecondaryButton>} />
                        <Row title={t("auth.lutra.switch")}
                            trailing={<SecondaryButton onClick={() => setCredentialDialog("login")}>{t("auth.lutra.login")}</SecondaryButton>} />
                    </Card> :
                    <Card>
                        <Row
                            description={t("settings.account.signInRequired")}
                            trailing={
                                <SecondaryButton onClick={() => navigate("/", { replace: true })}>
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

    const lutraId = lutraNumber(user.email);
    const photo = user.image?.startsWith("https://") && user.image !== failedPhoto ? user.image : null;

    return (
        <div className="space-y-6">
            {dialog}
            <div className="flex items-center gap-3 pt-1">
                <div
                    aria-hidden
                    className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--color-ink)] text-[15px] font-medium text-[var(--color-paper)]"
                >
                    {photo ? <img src={photo} alt="" referrerPolicy="no-referrer" className="size-full object-cover" onError={() => setFailedPhoto(photo)} /> : initial}
                </div>
                <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-semibold text-[var(--color-ink)]">{displayName}</p>
                    {user?.email && (
                        <p className="truncate text-xs tabular-nums text-[var(--color-ink-muted)]">{lutraId ?? user.email}</p>
                    )}
                </div>
                <SecondaryButton onClick={() => setCredentialDialog("edit")}>{t("auth.lutra.edit")}</SecondaryButton>
            </div>

            <Group label={t("settings.groups.security")}>
                <Card>
                    {lutraId && (
                        <Row title={t("auth.lutra.password")}
                            trailing={<SecondaryButton onClick={() => setCredentialDialog("change")}>{t("auth.lutra.change")}</SecondaryButton>} />
                    )}
                    <div>
                        <Row
                            title={t("settings.account.passkeys")}
                            description={t("settings.account.passkeysDescription")}
                            trailing={
                                <SecondaryButton onClick={handleAddPasskey} disabled={addingPasskey}>
                                    {addingPasskey ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                                    {t("settings.account.addPasskey")}
                                </SecondaryButton>
                            }
                        />
                        {passkeysLoading ? (
                            <p className="flex items-center gap-2 pb-2.5 text-xs text-[var(--color-ink-muted)]">
                                <Loader2 size={13} className="animate-spin" />
                                {t("settings.account.passkeysLoading")}
                            </p>
                        ) : passkeysLoadFailed ? (
                            <div className="flex items-center justify-between gap-3 pb-2.5">
                                <span className="text-xs text-[var(--color-danger)]">{t("settings.account.passkeysLoadFailed")}</span>
                                <SecondaryButton onClick={() => void loadPasskeys()}>
                                    <RotateCw size={13} />
                                    {t("settings.publicSection.retry")}
                                </SecondaryButton>
                            </div>
                        ) : passkeys.length > 0 && (
                            <ul className="mb-2.5 divide-y divide-[var(--color-border-warm)] rounded-lg border border-[var(--color-border-warm)] bg-hover/40">
                                {passkeys.map((passkey) => {
                                    const addedOn = formatPasskeyDate(passkey.createdAt, language);
                                    const passkeyLabel = passkey.name || t("settings.account.unnamedPasskey");
                                    return (
                                        <li key={passkey.id} className="flex h-10 items-center gap-2.5 pr-1.5 pl-2.5">
                                            <Fingerprint size={15} strokeWidth={1.7} aria-hidden className="shrink-0 text-[var(--color-ink-muted)]" />
                                            <span className="min-w-0 truncate text-[13px] text-[var(--color-ink)]">{passkeyLabel}</span>
                                            <span className="min-w-0 flex-1 truncate text-xs text-[var(--color-ink-muted)]">
                                                {addedOn ? t("settings.account.addedOn", { date: addedOn }) : ""}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setPendingDeletePasskey(passkey)}
                                                aria-label={`${t("settings.account.deletePasskey")}: ${passkeyLabel}`}
                                                data-tip={t("settings.account.deletePasskey")}
                                                data-danger
                                                className="ui-icon-btn"
                                            >
                                                <Trash2 size={14} strokeWidth={1.7} />
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                </Card>
            </Group>

            <Group label={t("settings.groups.session")}>
                <Card>
                    <Row
                        title={t("settings.account.session")}
                        description={t("settings.account.signOutHint")}
                        trailing={<SecondaryButton onClick={() => void handleSignOut()}>{t("settings.signOut")}</SecondaryButton>}
                    />
                    <Row
                        title={t("settings.mobile.deleteAccount")}
                        description={t("settings.account.deleteAccountHint")}
                        trailing={
                            <button
                                type="button"
                                onClick={() => setConfirmDeleteAccount(true)}
                                className="ui-btn ui-btn-sm ui-btn-secondary text-[var(--color-danger)]"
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
                panelClassName="w-full max-w-[360px] overflow-hidden"
            >
                <div className="space-y-1 p-3.5">
                    <h2 className="text-[14px] font-semibold text-[var(--color-ink)]">{t("settings.deleteQuestion")}</h2>
                    <p className="text-[13px] leading-relaxed text-[var(--color-ink-muted)]">{t("settings.deleteDescription")}</p>
                </div>
                <div className="ui-dialog-foot">
                    <button
                        type="button"
                        onClick={() => setConfirmDeleteAccount(false)}
                        disabled={deletingAccount}
                        className="ui-btn ui-btn-ghost"
                    >
                        {t("settings.cancel")}
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleDeleteAccount()}
                        disabled={deletingAccount}
                        className="ui-btn ui-btn-danger"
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
                panelClassName="w-full max-w-[360px] overflow-hidden"
            >
                <div className="space-y-1 p-3.5">
                    <h2 className="text-[14px] font-semibold text-[var(--color-ink)]">{t("settings.account.deletePasskeyQuestion")}</h2>
                    <p className="text-[13px] leading-relaxed text-[var(--color-ink-muted)]">
                        {deletingPasskeyName} · {t("settings.account.deletePasskeyDescription")}
                    </p>
                </div>
                <div className="ui-dialog-foot">
                    <button
                        type="button"
                        onClick={() => setPendingDeletePasskey(null)}
                        disabled={deletingPasskey}
                        className="ui-btn ui-btn-ghost"
                    >
                        {t("settings.cancel")}
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleDeletePasskey()}
                        disabled={deletingPasskey}
                        className="ui-btn ui-btn-danger"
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
    const theme = useThemeMode();
    const [ruledLines, setRuledLines] = useState(readRuledLines);
    const [editorFont, setEditorFont] = useState<EditorFont>(readEditorFont);
    const [editorWallpaper, setEditorWallpaper] = useState<EditorWallpaper>(readEditorWallpaper);

    const toggleRuledLines = () => {
        const next = !ruledLines;
        setRuledLines(next);
        try {
            localStorage.setItem(RULED_LINES_KEY, String(next));
        } catch {}
        window.dispatchEvent(new CustomEvent("kern:toggle-ruled-lines"));
    };

    const updateEditorStyle = (key: typeof EDITOR_FONT_KEY | typeof EDITOR_WALLPAPER_KEY, value: string) => {
        try {
            localStorage.setItem(key === EDITOR_WALLPAPER_KEY && syncedWallpaper() ? SYNC_WALLPAPER_KEY : key, value);
        } catch {
            toast.error(t("settings.styleSaveFailed"));
            return;
        }
        window.dispatchEvent(new CustomEvent("kern:editor-style-change"));
    };

    return (
        <div className="space-y-5">
            <div>
                <p className="mb-2 text-[13px] font-medium text-[var(--color-ink)]">{t("settings.theme")}</p>
                <div role="radiogroup" aria-label={t("settings.theme")} className="grid max-w-[480px] grid-cols-3 gap-2.5 sm:gap-3">
                    {THEME_OPTIONS.map(({ mode, Icon }, index) => {
                        const selected = theme === mode;
                        return (
                            <button
                                key={mode}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                tabIndex={selected ? 0 : -1}
                                onClick={() => setTheme(mode)}
                                onKeyDown={(e) => {
                                    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
                                    if (!step) return;
                                    e.preventDefault();
                                    const next = (index + step + THEME_OPTIONS.length) % THEME_OPTIONS.length;
                                    setTheme(THEME_OPTIONS[next]!.mode);
                                    (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
                                }}
                                className="group min-w-0 rounded-lg text-left"
                            >
                                <ThemePreview mode={mode} selected={selected} />
                                <span className={`mt-1.5 flex items-center gap-1.5 text-xs ${selected ? "font-medium text-[var(--color-ink)]" : "text-[var(--color-ink-muted)]"}`}>
                                    <Icon size={12} aria-hidden className="shrink-0" />
                                    <span className="truncate">{t(`settings.${mode}`)}</span>
                                    {selected && <Check size={12} aria-hidden className="ml-auto shrink-0" />}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>
            <Card className="border-t border-[var(--color-border-warm)]">
                <Row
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
                <div className="border-t border-[var(--color-border-warm)] px-3 py-3.5 sm:px-4">
                    <WallpaperPicker font={editorFont} value={editorWallpaper} onChange={value => {
                        setEditorWallpaper(value);
                        updateEditorStyle(EDITOR_WALLPAPER_KEY, value);
                    }} />
                </div>
                <div className="border-t border-[var(--color-border-warm)] px-3 py-3.5 sm:px-4">
                    <p className="mb-2 text-[13px] font-medium text-[var(--color-ink)]">{t("settings.editorFont")}</p>
                    <div role="radiogroup" aria-label={t("settings.editorFont")} className="flex flex-wrap gap-2">
                        {EDITOR_FONT_OPTIONS.map((option) => {
                            const selected = editorFont === option.value;
                            return (
                                <button
                                    key={option.value}
                                    type="button"
                                    role="radio"
                                    aria-checked={selected}
                                    onClick={() => { setEditorFont(option.value); updateEditorStyle(EDITOR_FONT_KEY, option.value); }}
                                    className={`editor-font-option editor-font-${option.value} ${selected ? "is-selected" : ""}`}
                                >
                                    <span aria-hidden>{option.sample}</span>
                                    <span>{t(option.labelKey)}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            </Card>
        </div>
    );
}

const THEME_OPTIONS: { mode: ThemeMode; Icon: typeof Sun }[] = [
    { mode: "system", Icon: Monitor },
    { mode: "light", Icon: Sun },
    { mode: "dark", Icon: Moon },
];

function ThemePreview({ mode, selected }: { mode: ThemeMode; selected: boolean }) {
    return (
        <span
            aria-hidden
            className={`relative block aspect-[16/10] overflow-hidden rounded-lg border transition-[border-color,box-shadow] duration-150 ${selected ? "border-[var(--color-ink)] ring-1 ring-[var(--color-ink)]" : "border-line group-hover:border-[var(--color-ink-muted)]"}`}
        >
            <ThemeScene dark={mode === "dark"} />
            {mode === "system" && <span className="absolute inset-0 [clip-path:polygon(62%_0,100%_0,100%_100%,38%_100%)]"><ThemeScene dark /></span>}
        </span>
    );
}

function ThemeScene({ dark }: { dark: boolean }) {
    const line = dark ? "bg-white/15" : "bg-black/10";
    return (
        <span className={`flex size-full p-1 ${dark ? "bg-[#141517]" : "bg-[#F3F4F5]"}`}>
            <span className="flex w-[28%] flex-col gap-1 px-1 pt-1">
                <span className={`h-1 w-3/4 rounded-full ${line}`} />
                <span className={`h-1 w-full rounded-full ${line}`} />
                <span className={`h-1 w-2/3 rounded-full ${line}`} />
            </span>
            <span className={`flex flex-1 flex-col gap-1.5 rounded-[4px] p-2 ${dark ? "bg-[#1B1C1F]" : "bg-white"}`}>
                <span className={`h-1.5 w-1/2 rounded-full ${dark ? "bg-white/40" : "bg-black/30"}`} />
                <span className={`h-1 w-full rounded-full ${line}`} />
                <span className={`h-1 w-5/6 rounded-full ${line}`} />
                <span className={`h-1 w-2/3 rounded-full ${line}`} />
            </span>
        </span>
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
            <Row
                title={t("settings.publicSection.signInTitle")}
                description={t("settings.publicSection.signInBody")}
                trailing={
                    <SecondaryButton onClick={() => navigate("/", { replace: true })}>
                        {t("settings.publicSection.backToNotes")}
                    </SecondaryButton>
                }
            />
        );
    }

    if (loadFailed) {
        return (
            <Row
                description={<span className="text-[var(--color-danger)]">{t("settings.publicSection.loadFailed")}</span>}
                trailing={
                    <SecondaryButton onClick={() => void loadProfile()}>
                        <RotateCw size={13} />
                        {t("settings.publicSection.retry")}
                    </SecondaryButton>
                }
            />
        );
    }

    if (!profile || !savedProfile) {
        return (
            <Row
                description={
                    <span className="flex items-center gap-2">
                        <Loader2 size={13} className="animate-spin" />
                        {t("common.loading")}
                    </span>
                }
            />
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

    const inputClassName = "ui-input";

    const previewDark = profile.colorMode === "dark";
    const previewFont = FONT_OPTIONS.find((option) => option.value === profile.font)?.fontFamily;

    return (
        <div className="flex flex-1 flex-col">
            <div className="flex-1 space-y-5 pb-5">
                <div className="overflow-hidden rounded-lg border border-[var(--color-border-warm)]">
                    <div
                        className={`px-4 py-3.5 transition-colors duration-150 ${previewDark ? "bg-[#141517] text-[#E7E8EB]" : "bg-white text-[#1F2125]"}`}
                        style={{ fontFamily: previewFont }}
                    >
                        <p className="truncate text-[17px] font-semibold tracking-[-0.01em]">
                            {profile.pageTitle || t("settings.pageTitlePlaceholder")}
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-xs leading-normal opacity-60">
                            {profile.pageDescription || t("settings.publicSection.description")}
                        </p>
                    </div>
                    <div className="flex h-8 min-w-0 items-center gap-2 border-t border-[var(--color-border-warm)] bg-[var(--color-sidebar)] px-3">
                        <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${publicUrl ? "bg-emerald-500" : "bg-[var(--color-ink-muted)]/40"}`} />
                        {publicUrl ? (
                            <a href={publicUrl} target="_blank" rel="noopener noreferrer" title={t("settings.viewPublicPage")} className="inline-flex min-w-0 items-center gap-1.5 text-xs text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-ink)]">
                                <span className="truncate">{publicUrl}</span>
                                <ExternalLink size={12} aria-hidden className="shrink-0" />
                            </a>
                        ) : (
                            <span className="text-xs text-[var(--color-ink-muted)]">{t("settings.publicSection.noPublicLink")}</span>
                        )}
                    </div>
                </div>

                <Group label={t("settings.publicSection.pageDetails")}>
                    <div className="space-y-3 pt-3">
                        <Field id="settings-username" label={t("settings.username")}>
                            <div className="ui-input flex items-center overflow-hidden p-0">
                                <span className="flex h-[30px] items-center border-r border-[var(--color-border-warm)] bg-hover px-2.5 font-mono text-xs text-[var(--color-ink-muted)]">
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
                                    className="min-w-0 flex-1 bg-transparent px-2.5 py-1 outline-none placeholder:text-[var(--color-ink-muted)]/70"
                                />
                            </div>
                            <p
                                id="settings-username-hint"
                                className={`mt-1.5 text-xs leading-normal ${usernameInvalid ? "text-[var(--color-danger)]" : "text-[var(--color-ink-muted)]"}`}
                            >
                                {usernameInvalid ? t("settings.publicSection.usernameInvalid") : t("settings.publicSection.usernameHint")}
                            </p>
                        </Field>
                        <Field id="settings-page-title" label={t("settings.pageTitle")}>
                            <input
                                id="settings-page-title"
                                value={profile.pageTitle}
                                onChange={(event) => updateDraft({ pageTitle: event.target.value })}
                                placeholder={t("settings.pageTitlePlaceholder")}
                                className={inputClassName}
                            />
                        </Field>
                        <Field id="settings-description" label={t("settings.description")}>
                            <textarea
                                id="settings-description"
                                value={profile.pageDescription}
                                onChange={(event) => updateDraft({ pageDescription: event.target.value })}
                                placeholder={t("settings.descriptionPlaceholder")}
                                rows={2}
                                className={`${inputClassName} block min-h-16 resize-y`}
                            />
                        </Field>
                    </div>
                </Group>

                <Group label={t("settings.publicSection.pageStyle")}>
                    <Card>
                        <Row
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
            </div>

            <div className="sticky -bottom-5 z-10 -mx-5 -mb-5 flex items-center justify-between gap-3 border-t border-[var(--color-border-warm)] bg-[var(--color-card)] px-5 py-2.5">
                <div className="min-w-0 flex-1">
                    <AnimatePresence initial={false} mode="wait">
                        {saveError ? (
                            <motion.p key="save-error" role="alert" className="text-xs text-[var(--color-danger)]" initial={reduced ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={reduced ? undefined : { opacity: 0, y: -4 }}>
                                {saveError}
                            </motion.p>
                        ) : saved ? (
                            <motion.p key="saved" className="flex items-center gap-1.5 text-xs text-[var(--color-ink)]" initial={reduced ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={reduced ? undefined : { opacity: 0, y: -4 }}>
                                <Check size={13} />
                                {t("settings.saved")}
                            </motion.p>
                        ) : (
                            <motion.p key={dirty ? "dirty" : "clean"} className="text-xs text-[var(--color-ink-muted)]" initial={reduced ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={reduced ? undefined : { opacity: 0, y: -4 }}>
                                {dirty ? t("settings.publicSection.unsaved") : t("settings.publicSection.allSaved")}
                            </motion.p>
                        )}
                    </AnimatePresence>
                </div>
                <PrimaryButton onClick={() => void handleSave()} disabled={saving || !dirty || usernameInvalid}>
                    {saving ? <Loader2 size={14} className="animate-spin" /> : null}
                    {saved ? t("settings.saved") : saving ? t("settings.saving") : t("settings.save")}
                </PrimaryButton>
            </div>
        </div>
    );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
    return (
        <div className="grid gap-1.5 sm:grid-cols-[96px_minmax(0,1fr)] sm:gap-3">
            <label htmlFor={id} className="text-[13px] font-medium text-[var(--color-ink)] sm:pt-1.5">{label}</label>
            <div className="min-w-0">{children}</div>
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
        <div role="radiogroup" aria-label={label} className="ui-segmented">
            {options.map((option) => {
                const selected = option.value === value;
                return (
                    <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => onChange(option.value)}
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
            className="ui-switch"
        >
            <span aria-hidden />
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
            className="ui-btn ui-btn-primary"
        >
            {children}
        </button>
    );
}
