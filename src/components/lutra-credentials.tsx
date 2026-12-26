import { useState, type ComponentProps, type FormEvent } from "react";
import { Copy, Download, Eye, EyeOff, Loader2, X } from "lucide-react";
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
        <label className="block space-y-1.5 text-left text-xs text-[var(--color-ink-muted)]">
            <span>{label}</span>
            <span className="flex items-center rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-card)] focus-within:border-[var(--color-accent)]">
                <input required spellCheck={false} autoCapitalize="none" {...props} type={shown ? "text" : props.type}
                    className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-sm text-[var(--color-ink)] outline-none read-only:font-mono" />
                {props.type === "password" && (
                    <button type="button" className="p-2.5 hover:text-[var(--color-ink)]" onClick={() => setShown(!shown)}
                        aria-label={shown ? t("auth.lutra.hide") : t("auth.lutra.show")}>
                        {shown ? <EyeOff size={16} /> : <Eye size={16} />}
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
        <div className="space-y-2 rounded-lg bg-[var(--color-paper)] p-3 text-xs">
            <p className="text-[var(--color-ink-muted)]">{t("auth.lutra.code")}</p>
            <p className="select-all break-all font-mono">{credentials.code}</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
                <button type="button" className="inline-flex items-center gap-1.5 py-1 hover:underline" onClick={copy}>
                    <Copy size={14} />{copied ? t("auth.lutra.copied") : t("auth.lutra.copy")}
                </button>
                <button type="button" className="inline-flex items-center gap-1.5 py-1 hover:underline" onClick={download}>
                    <Download size={14} />{t("auth.lutra.download")}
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
    const [avatar, setAvatar] = useState(lutraAvatar(image));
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
            panelClassName="w-full max-w-sm p-5 max-h-[90dvh] overflow-y-auto text-[var(--color-ink)]">
            <form onSubmit={submit} className="space-y-4 text-sm">
                <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold">{title}</h2>
                    <button type="button" disabled={busy} aria-label={t("common.close")} className="p-1" onClick={onClose}><X size={17} /></button>
                </div>
                {(claim || recover || (login && temporary)) && (
                    <p className="leading-relaxed text-[var(--color-ink-muted)]">
                        {claim ? t("auth.lutra.hint") : recover ? t("auth.lutra.resetHint") : t("auth.lutra.merge")}
                    </p>
                )}
                {claim && !prepared && <p className="text-xs text-[var(--color-ink-muted)]">{t("auth.lutra.expiry")}</p>}
                <fieldset disabled={busy} className="min-w-0 space-y-3">
                    {(login || prepared || recover) && (
                        <Field label={t("auth.lutra.number")} name="username" autoComplete="username" value={number}
                            readOnly={claim} placeholder="LT-0000-0000-0000" onChange={e => setNumber(e.target.value)} />
                    )}
                    {mode === "edit" && (
                        <div className="flex flex-wrap gap-2" role="group" aria-label={t("auth.lutra.avatar")}>
                            {lutraAvatars.map(icon => (
                                <button key={icon} type="button" aria-pressed={avatar === icon} onClick={() => setAvatar(icon)}
                                    className="size-9 rounded-full bg-[var(--color-paper)] text-lg aria-pressed:outline-2 aria-pressed:outline-[var(--color-accent)]">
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
                    {recover && <div className="rounded-lg bg-[var(--color-paper)] p-3 text-xs">
                        <p>{t("auth.lutra.nextCode")}</p><p className="mt-1 select-all break-all font-mono">{nextCode}</p>
                    </div>}
                </fieldset>
                {error && <p role="alert" className="text-xs text-[var(--color-danger)]">{error}</p>}
                <button type="submit" disabled={busy || (prepared && password.length < 15)}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--color-ink)] px-3 py-2.5 font-medium text-[var(--color-paper)] disabled:opacity-60">
                    {busy && <Loader2 size={16} className="motion-safe:animate-spin" />}{submitLabel}
                </button>
                {(login || recover) && <button type="button" disabled={busy} className="w-full text-xs text-[var(--color-ink-muted)] hover:underline"
                    onClick={() => switchMode(login ? "recover" : "login")}>{t(login ? "auth.lutra.recover" : "auth.lutra.login")}</button>}
            </form>
        </Dialog>
    );
}
