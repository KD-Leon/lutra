import { useState, type FormEvent } from "react";
import { Loader2, X } from "lucide-react";
import { useLanguage, useT } from "@/i18n";
import { authClient } from "@/lib/auth-client";
import { passwordErrors, validAccountEmail } from "@/lib/account-profile";
import { flushOpenNotes } from "@/lib/note-flush";
import { Dialog } from "./dialog";

type Mode = "request" | "reset" | "change";

export function PasswordDialog({ mode, email = "", token = "", onClose }: {
    mode: Mode; email?: string; token?: string; onClose: () => void;
}) {
    const t = useT();
    const language = useLanguage();
    const [view, setView] = useState(mode);
    const [values, setValues] = useState({ email, current: "", password: "", confirmation: "" });
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState(false);
    const [error, setError] = useState("");
    const [submitted, setSubmitted] = useState(false);
    const [touched, setTouched] = useState<Partial<Record<keyof typeof values, boolean>>>({});
    const title = t(view === "change" ? "auth.change" : "auth.reset");
    const { current, password, confirmation } = values;
    const address = values.email.trim().toLowerCase();
    const errors: Partial<Record<keyof typeof values, string>> = {};
    if (view === "request") {
        if (!validAccountEmail(address)) errors.email = t("auth.invalidEmail");
    } else {
        const issues = passwordErrors(password, confirmation);
        if (issues.password) errors.password = t(`auth.${issues.password}`);
        if (issues.confirmation) errors.confirmation = t(`auth.${issues.confirmation}`);
        if (view === "change" && !current) errors.current = t("auth.passwordRequired");
        if (view === "change" && current && password === current) errors.password = t("auth.different");
    }

    async function submit(event: FormEvent) {
        event.preventDefault();
        setSubmitted(true);
        if (busy || Object.keys(errors).length) return;
        setBusy(true);
        setError("");
        try {
            if (view === "change") await flushOpenNotes();
            const result = view === "request"
                ? await authClient.requestPasswordReset({ email: address, fetchOptions: { headers: { "Accept-Language": language } } })
                : view === "change"
                    ? await authClient.changePassword({ currentPassword: current, newPassword: password, revokeOtherSessions: true })
                    : await authClient.resetPassword({ token, newPassword: password });
            if (result.error) {
                const { status, code } = result.error;
                if (status === 429) return setError(t("auth.limited"));
                if (status === 503) return setError(t("auth.unavailable"));
                if (code === "INVALID_TOKEN") return setError(t("auth.expired"));
                if (code === "INVALID_PASSWORD" || code === "CREDENTIAL_ACCOUNT_NOT_FOUND") return setError(t("auth.wrongCurrent"));
                return setError(t("auth.recoveryError"));
            }
            setDone(true);
        } catch {
            setError(t("auth.recoveryError"));
        } finally {
            setBusy(false);
        }
    }

    function input(name: keyof typeof values, label: string) {
        const issue = (submitted || touched[name]) && errors[name];
        return <label className="block space-y-1">
            <span className="ui-label">{label}</span>
            <input className="ui-input" name={name} required type={name === "email" ? "email" : "password"}
                autoComplete={name === "email" ? "email" : name === "current" ? "current-password" : "new-password"}
                maxLength={name === "email" ? 254 : 128} value={values[name]} aria-invalid={!!issue}
                aria-describedby={issue ? "issue-" + name : undefined}
                onBlur={() => setTouched(previous => ({ ...previous, [name]: true }))}
                onChange={e => { setValues({ ...values, [name]: e.target.value }); setError(""); }} />
            {issue && <span id={"issue-" + name} role="alert" className="ui-field-error">{issue}</span>}
        </label>;
    }

    return <Dialog open title={title} onClose={() => { if (!busy) onClose(); }} panelClassName="ui-account-panel">
        <div className="ui-dialog-head">
            <h2>{title}</h2>
            <button type="button" className="ui-icon-btn" aria-label={t("common.close")} disabled={busy} onClick={onClose}><X size={16} /></button>
        </div>
        {done ? <div className="space-y-4 p-5">
            <p role="status" className="text-sm">{t(view === "request" ? "auth.resetSent" : view === "change" ? "auth.changed" : "auth.signInAgain")}</p>
            <button className="ui-btn ui-btn-primary w-full" onClick={onClose}>{t("common.close")}</button>
        </div> : <form noValidate onSubmit={submit} className="p-5">
            <fieldset className="min-w-0 space-y-3" disabled={busy}>
                {view === "request" ? input("email", t("auth.email")) : <>
                    <p className="text-xs text-[var(--color-ink-muted)]">{t(view === "reset" ? "auth.resetHint" : "auth.newHint")}</p>
                    {view === "change" && input("current", t("auth.current"))}
                    {input("password", t("auth.newPassword"))}
                    {input("confirmation", t("auth.confirmPassword"))}
                </>}
                {error && <p className="ui-field-error" role="alert">{error}</p>}
                <button type="submit" className="ui-btn ui-btn-primary w-full">
                    {busy && <Loader2 size={14} className="motion-safe:animate-spin" />}{view === "request" ? t("auth.sendLink") : title}
                </button>
                {view !== "request" && <button type="button" className="ui-btn ui-btn-ghost w-full" onClick={() => {
                    setSubmitted(false); setError(""); setTouched({}); setView("request");
                    setValues({ email, current: "", password: "", confirmation: "" });
                }}>{t(view === "reset" ? "auth.requestAgain" : "auth.forgot")}</button>}
            </fieldset>
        </form>}
    </Dialog>;
}
