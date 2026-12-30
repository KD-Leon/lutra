import { useState, type ComponentProps, type FormEvent } from "react";
import { Check, Copy, Download, Eye, EyeOff, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/i18n";
import { authClient } from "@/lib/auth-client";
import { apiUrl } from "@/lib/cloud-config";
import { lutraAvatar, lutraAvatars, lutraEmail, type LutraCredentials } from "@/lib/lutra-account";
import { flushOpenNotes } from "@/lib/note-flush";
import { Dialog } from "./dialog";

type Mode = "claim" | "login" | "recover" | "change" | "edit";

function Field({ label, ...props }: ComponentProps<"input"> & { label: string }) {
    const t = useT();
    const [shown, setShown] = useState(false);
    return (
        <label className="block text-left">
            <span className="ui-label">{label}</span>
            <span className="ui-input flex items-center p-0 has-[input:read-only]:bg-hover">
                <input required spellCheck={false} autoCapitalize="none" {...props} type={shown ? "text" : props.type}
                    className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 outline-none placeholder:text-[var(--color-ink-muted)]/70 read-only:font-mono" />
                {props.type === "password" && (
                    <button type="button" className="ui-icon-btn mr-1 size-6" onClick={() => setShown(!shown)}
                        aria-label={shown ? t("auth.lutra.hide") : t("auth.lutra.show")}>
                        {shown ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                )}
            </span>
        </label>
    );
}

async function accountRequest(action: "prepare" | "claim" | "recover", data: object) {
    const response = await fetch(apiUrl(`/api/auth/lutra/${action}`), {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
    });
    if (!response.ok) throw response;
    return response;
}

function Backup({ credentials }: { credentials: LutraCredentials }) {
    const t = useT();
    const text = t("auth.lutra.secretFile", credentials);
    const [copied, setCopied] = useState(false);

    async function copy() {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
        } catch {
            toast.error(t("auth.lutra.copyError"));
        }
    }

    function download() {
        const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = credentials.number + ".txt";
        link.click();
        URL.revokeObjectURL(url);
    }

    return (
        <div className="space-y-1.5 rounded-lg bg-hover p-2.5 text-xs">
            <p className="text-[var(--color-ink-muted)]">{t("auth.lutra.code")}</p>
            <p className="select-all break-all font-mono">{credentials.code}</p>
            <div className="flex flex-wrap gap-1.5 pt-1">
                <button type="button" className="ui-btn ui-btn-sm ui-btn-secondary" onClick={copy}>
                    {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}{copied ? t("auth.lutra.copied") : t("auth.lutra.copy")}
                </button>
                <button type="button" className="ui-btn ui-btn-sm ui-btn-secondary" onClick={download}>
                    <Download size={13} />{t("auth.lutra.download")}
                </button>
            </div>
        </div>
    );
}

type Props = {
    mode: Mode;
    onClose: () => void;
    onSuccess?: () => void;
    temporary?: boolean;
    name?: string;
    image?: string | null;
};

export function LutraDialog({ mode: initial, onClose, onSuccess, temporary, name, image }: Props) {
    const t = useT();
    const [mode, setMode] = useState(initial);
    const [number, setNumber] = useState("");
    const [password, setPassword] = useState("");
    const [current, setCurrent] = useState("");
    const [code, setCode] = useState("");
    const [nextCode, setNextCode] = useState("");
    const photo = image?.startsWith("https://") ? image : null;
    const [avatar, setAvatar] = useState(lutraAvatar(image) ?? photo);
    const [nickname, setNickname] = useState(name ?? "");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const claim = mode === "claim";
    const login = mode === "login";
    const recover = mode === "recover";
    const title = t(`auth.lutra.${mode}`);
    const prepared = claim && !!code;
    const submitLabel = claim && !prepared ? t("auth.lutra.generate") : prepared ? t("auth.lutra.confirm") : recover ? t("auth.lutra.reset")
        : mode === "edit" ? t("common.save") : title;

    function switchMode(next: Mode) {
        setMode(next);
        setPassword("");
        setCode("");
        setError("");
        setNextCode(next === "recover" ? crypto.randomUUID() : "");
    }

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            if (claim && !prepared) {
                const res = await accountRequest("prepare", {});
                const data: LutraCredentials = await res.json();
                setNumber(data.number);
                setPassword(data.password);
                setCode(data.code);
                return;
            }
            if (recover) {
                await accountRequest("recover", { number, password, code: code.trim(), nextCode });
                switchMode("login");
                toast.success(t("auth.lutra.resetDone"));
                return;
            }
            await flushOpenNotes();
            if (claim) {
                await accountRequest("claim", { number, password, code });
            } else if (login) {
                const email = lutraEmail(number.trim());
                if (!email) return setError(t("auth.lutra.invalid"));
                const result = await authClient.signIn.email({ email, password });
                if (result.error) return setError(t(result.error.status === 429 ? "auth.lutra.limited" : "auth.lutra.invalid"));
            } else if (mode === "change") {
                const result = await authClient.changePassword({ currentPassword: current, newPassword: password, revokeOtherSessions: true });
                if (result.error) return setError(t("auth.lutra.changeFailed"));
                toast.success(t("auth.lutra.changedPassword"));
                return onClose();
            } else {
                const result = await authClient.updateUser({ name: nickname.trim(), ...(avatar && { image: avatar }) });
                if (result.error) return setError(t("auth.lutra.error"));
            }
            if (onSuccess) onSuccess();
            else if (login) window.location.replace("/");
            else window.location.reload();
        } catch (cause) {
            const status = cause instanceof Response ? cause.status : 0;
            setError(t(status === 429 ? "auth.lutra.limited" : status === 409 ? "auth.lutra.changed"
                : recover && (status === 400 || status === 401) ? "auth.lutra.resetFailed" : "auth.lutra.error"));
        } finally {
            setBusy(false);
        }
    }

    return (
        <Dialog open onClose={() => { if (!busy) onClose(); }} title={title}
            panelClassName="w-full max-w-[360px] max-h-[90dvh] overflow-y-auto overflow-x-hidden text-[var(--color-ink)]">
            <form onSubmit={submit} className="text-[13px]">
                <div className="ui-dialog-head">
                    <h2>{title}</h2>
                    <button type="button" disabled={busy} aria-label={t("common.close")} className="ui-icon-btn" onClick={onClose}><X size={15} strokeWidth={1.7} /></button>
                </div>
                <div className="space-y-3 p-3.5">
                {(claim || recover || (login && temporary)) && (
                    <p className="leading-relaxed text-pretty text-[var(--color-ink-muted)]">
                        {claim ? t("auth.lutra.hint") : recover ? t("auth.lutra.resetHint") : t("auth.lutra.merge")}
                    </p>
                )}
                {claim && !prepared && <p className="text-xs text-[var(--color-ink-muted)]">{t("auth.lutra.expiry")}</p>}
                <fieldset disabled={busy} className="min-w-0 space-y-3 empty:hidden">
                    {(login || prepared || recover) && (
                        <Field label={t("auth.lutra.number")} name="username" autoComplete="username" value={number}
                            readOnly={claim} placeholder="LT-0000-0000-0000" onChange={e => setNumber(e.target.value)} />
                    )}
                    {mode === "edit" && (
                        <div className="flex flex-wrap gap-2" role="group" aria-label={t("auth.lutra.avatar")}>
                            {photo && (
                                <button type="button" aria-pressed={avatar === photo} aria-label={t("auth.lutra.photo")} onClick={() => setAvatar(photo)}
                                    className="size-8 overflow-hidden rounded-full bg-hover transition-[scale] duration-150 motion-safe:active:scale-90 aria-pressed:ring-2 aria-pressed:ring-[var(--color-accent)] aria-pressed:ring-offset-2 aria-pressed:ring-offset-[var(--color-card)]">
                                    <img src={photo} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
                                </button>
                            )}
                            {lutraAvatars.map(icon => (
                                <button key={icon} type="button" aria-pressed={avatar === icon} onClick={() => setAvatar(icon)}
                                    className="size-8 rounded-full bg-hover text-base transition-[background-color,scale] duration-150 hover:bg-pressed motion-safe:active:scale-90 aria-pressed:ring-2 aria-pressed:ring-[var(--color-accent)] aria-pressed:ring-offset-2 aria-pressed:ring-offset-[var(--color-card)]">
                                    {icon}
                                </button>
                            ))}
                        </div>
                    )}
                    {mode === "edit" && <Field label={t("auth.lutra.nickname")} value={nickname} pattern=".*\S.*" maxLength={48} onChange={e => setNickname(e.target.value)} />}
                    {mode === "change" && <Field label={t("auth.lutra.current")} type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} />}
                    {recover && <Field label={t("auth.lutra.code")} autoComplete="off" type="password" value={code} onChange={e => setCode(e.target.value)} />}
                    {(login || prepared || recover || mode === "change") && (
                        <Field label={t(recover || mode === "change" ? "auth.lutra.new" : "auth.lutra.password")}
                            type="password" name="password" autoComplete={login ? "current-password" : "new-password"}
                            minLength={login ? 1 : 15} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} />
                    )}
                    {prepared && <Backup key={password} credentials={{ number, password, code }} />}
                    {recover && <div className="rounded-lg bg-hover p-2.5 text-xs">
                        <p>{t("auth.lutra.nextCode")}</p><p className="mt-1 select-all break-all font-mono">{nextCode}</p>
                    </div>}
                </fieldset>
                {error && <p role="alert" className="rounded-md bg-[var(--color-danger)]/8 px-2.5 py-1.5 text-xs text-[var(--color-danger)]">{error}</p>}
                <button type="submit" disabled={busy || (prepared && password.length < 15)}
                    className="ui-btn ui-btn-primary flex h-8 w-full">
                    {busy && <Loader2 size={14} className="motion-safe:animate-spin" />}{submitLabel}
                </button>
                {(login || recover) && <button type="button" disabled={busy} className="mx-auto block rounded text-xs text-[var(--color-ink-muted)] underline-offset-2 transition-colors hover:text-[var(--color-ink)] hover:underline"
                    onClick={() => switchMode(login ? "recover" : "login")}>{t(login ? "auth.lutra.recover" : "auth.lutra.login")}</button>}
                </div>
            </form>
        </Dialog>
    );
}
