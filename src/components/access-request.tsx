import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Check, Eye, House, Loader2, MessageSquare, Pencil } from "lucide-react";
import { toast } from "sonner";
import { useAdapter } from "@/context/adapter-context";
import { useAuth } from "@/context/auth-context";
import { useT } from "@/i18n";
import type { AccessLevel, ResolvedUser } from "@/lib/adapter";
import { PersonAvatar } from "./collaborator-avatar";
import { Select } from "./select";

export function AccessRequest({ token, noteId, onGranted }: { token?: string; noteId?: string; onGranted: () => void }) {
    const t = useT();
    const adapter = useAdapter();
    const { user } = useAuth();
    const [state, setState] = useState<"idle" | "sending" | "pending" | "hidden">("hidden");
    const [level, setLevel] = useState<AccessLevel>("view");
    const target = token ? { token } : { noteId: noteId ?? "" };

    useEffect(() => {
        if (!user || user.isAnonymous) return;
        let active = true;
        adapter.accessRequestStatus(token ? { token } : { noteId: noteId ?? "" }).then((status) => {
            if (active) setState(!status.available ? "hidden" : status.pending ? "pending" : "idle");
        }).catch(() => {});
        return () => { active = false; };
    }, [adapter, user, token, noteId]);

    useEffect(() => {
        if (state !== "pending") return;
        window.addEventListener("kern:shares-changed", onGranted);
        return () => window.removeEventListener("kern:shares-changed", onGranted);
    }, [state, onGranted]);

    if (state === "hidden") return null;
    if (state === "pending") {
        return (
            <div role="status" className="flex w-full flex-col items-center gap-1 text-center">
                <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-ink)]"><Check size={14} className="text-emerald-600 dark:text-emerald-400" />{t("collab.requestPending")}</span>
                <span className="text-xs text-[var(--color-ink-muted)]">{t("collab.requestPendingHint")}</span>
            </div>
        );
    }
    const send = async () => {
        setState("sending");
        try {
            const result = await adapter.requestAccess(target, level);
            if (result.granted) onGranted();
            else setState("pending");
        } catch {
            toast.error(t("collab.requestFailed"));
            setState("idle");
        }
    };
    return (
        <div className="flex w-full items-center justify-center gap-1.5">
            <Select value={level} onChange={setLevel} disabled={state === "sending"} ariaLabel={t("collab.requestLevel")}
                options={(["view", "comment", "edit"] as const).map((value) => ({ value, label: t(`collab.level.${value}`) }))} />
            <button type="button" className="ui-btn ui-btn-primary" disabled={state === "sending"} onClick={() => void send()}>
                {state === "sending" && <Loader2 size={13} className="motion-safe:animate-spin" />}
                {t("collab.requestAccess")}
            </button>
        </div>
    );
}

export function LevelBadge({ level }: { level: AccessLevel }) {
    const t = useT();
    const Icon = level === "edit" ? Pencil : level === "comment" ? MessageSquare : Eye;
    return <span className="ui-badge shrink-0"><Icon size={11} aria-hidden />{t(`collab.level.${level}`)}</span>;
}

export function SharedBy({ owner }: { owner: ResolvedUser }) {
    const t = useT();
    const name = owner.name || t("share.visitor");
    return (
        <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-[var(--color-ink-muted)]">
            <PersonAvatar id={owner.id} name={name} image={owner.image} size={20} />
            <span className="truncate">{t("collab.sharedToYou", { name })}</span>
        </span>
    );
}

export function WorkspaceLink() {
    const t = useT();
    return (
        <Link to="/" className="ui-btn ui-btn-sm ui-btn-secondary ml-1.5" aria-label={t("collab.myWorkspace")}>
            <House size={13} strokeWidth={1.8} aria-hidden />
            <span className="max-sm:hidden">{t("collab.myWorkspace")}</span>
        </Link>
    );
}
