import { useState, type FormEvent } from "react";
import { Loader2, X } from "lucide-react";
import { useT } from "@/i18n";
import { authClient } from "@/lib/auth-client";
import { lutraAvatar, lutraAvatars, validDisplayName } from "@/lib/account-profile";
import { flushOpenNotes } from "@/lib/note-flush";
import { Dialog } from "./dialog";

export function ProfileDialog({ name, image, onClose }: { name: string; image?: string | null; onClose: () => void }) {
    const t = useT();
    const photo = image?.startsWith("https://") ? image : null;
    const [avatar, setAvatar] = useState(lutraAvatar(image) ?? photo);
    const [nickname, setNickname] = useState(name);
    const [touched, setTouched] = useState(false);
    const invalid = touched && !validDisplayName(nickname);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const title = t("auth.profile.edit");

    async function submit(event: FormEvent) {
        event.preventDefault();
        setTouched(true);
        if (busy || !validDisplayName(nickname)) return;
        setBusy(true);
        setError("");
        try {
            await flushOpenNotes();
            const result = await authClient.updateUser({ name: nickname.trim(), ...(avatar && { image: avatar }) });
            if (result.error) return setError(t("auth.profile.error"));
            window.location.reload();
        } catch {
            setError(t("auth.profile.error"));
        } finally {
            setBusy(false);
        }
    }

    return (
        <Dialog open onClose={() => { if (!busy) onClose(); }} title={title}
            panelClassName="w-full max-w-[360px] max-h-[90dvh] overflow-y-auto overflow-x-hidden text-[var(--color-ink)]">
            <form noValidate onSubmit={submit} className="text-[13px]">
                <div className="ui-dialog-head">
                    <h2>{title}</h2>
                    <button type="button" disabled={busy} aria-label={t("common.close")} className="ui-icon-btn" onClick={onClose}><X size={15} strokeWidth={1.7} /></button>
                </div>
                <div className="space-y-3 p-3.5">
                <fieldset disabled={busy} className="min-w-0 space-y-3 empty:hidden">
                    <div className="flex flex-wrap gap-2" role="group" aria-label={t("auth.profile.avatar")}>
                        {photo && (
                            <button type="button" aria-pressed={avatar === photo} aria-label={t("auth.profile.photo")} onClick={() => setAvatar(photo)}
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
                    <label className="block">
                        <span className="ui-label">{t("auth.profile.nickname")}</span>
                        <input className="ui-input" required value={nickname} maxLength={48} aria-invalid={invalid}
                            onBlur={() => setTouched(true)} onChange={e => { setNickname(e.target.value); setError(""); }} />
                        {invalid && <span role="alert" className="ui-field-error">{t("auth.invalidName")}</span>}
                    </label>
                </fieldset>
                {error && <p role="alert" className="ui-field-error">{error}</p>}
                <button type="submit" disabled={busy}
                    className="ui-btn ui-btn-primary flex h-8 w-full">
                    {busy && <Loader2 size={14} className="motion-safe:animate-spin" />}{t("common.save")}
                </button>
                </div>
            </form>
        </Dialog>
    );
}
