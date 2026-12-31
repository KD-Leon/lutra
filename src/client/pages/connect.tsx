import { usePageTitle } from "@/lib/use-page-title";
import { useEffect, useState, type ReactNode } from "react";
import { Check, Loader2, X } from "lucide-react";
import { InlineSignIn } from "@/components/auth-section";
import { useAuth } from "@/context/auth-context";
import { useT } from "@/i18n";
import { apiUrl } from "@/lib/cloud-config";

type Details = {
    folders: { id: string; name: string }[];
    client: string;
    host: string | null;
    account: { name: string; email: string | null; temporary: boolean; notes: number };
};
type State = "loading" | "ready" | "sending" | "allowed" | "denied" | "invalid" | "failed";

export function ConnectPage() {
    const t = useT();
    const { user, loading } = useAuth();
    const [details, setDetails] = useState<Details | null>(null);
    const [state, setState] = useState<State>("loading");
    const [attempt, setAttempt] = useState(0);
    const [folderId, setFolderId] = useState("");
    const [canShare, setCanShare] = useState(false);
    const [canUpload, setCanUpload] = useState(false);
    const [canCreate, setCanCreate] = useState(true);
    const [canCreateFolder, setCanCreateFolder] = useState(false);
    const [canEdit, setCanEdit] = useState(false);
    usePageTitle(details ? t("connect.title", { client: details.client }) : undefined);
    const endpoint = apiUrl(`/api/ai/authorize${window.location.search}`);

    useEffect(() => {
        if (loading) return;
        if (!user) {
            setState("failed");
            return;
        }
        const controller = new AbortController();
        setState("loading");
        fetch(endpoint, { credentials: "include", signal: controller.signal })
            .then(async res => {
                if (res.status === 400) return setState("invalid");
                if (!res.ok) throw new Error(String(res.status));
                const next = await res.json() as Details;
                setDetails(next);
                setFolderId("");
                setCanCreate(true);
                setCanEdit(false);
                setCanUpload(false);
                setCanCreateFolder(false);
                setState("ready");
            })
            .catch(() => { if (!controller.signal.aborted) setState("failed"); });
        return () => controller.abort();
    }, [endpoint, loading, user?.id, attempt]);

    async function answer(approve: boolean) {
        setState("sending");
        try {
            const res = await fetch(endpoint, {
                method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approve, canEdit, canCreate, canCreateFolder, canUpload, canShare, folderId: folderId || null }),
            });
            if (res.status === 400) return setState("invalid");
            if (!res.ok) throw new Error(String(res.status));
            const { redirect } = await res.json() as { redirect: string };
            setState(approve ? "allowed" : "denied");
            window.location.assign(redirect);
        } catch {
            setState("failed");
        }
    }

    if (state === "loading") {
        return <Shell><Loader2 size={18} aria-label={t("common.loading")} className="mx-auto text-[var(--color-ink-muted)] motion-safe:animate-spin" /></Shell>;
    }
    if (state === "allowed" || state === "denied") return <Message title={t(`connect.${state}`)} text={t("connect.close")} />;
    if (state === "invalid") return <Message title={t("connect.invalid")} text={t("connect.invalidHint")} />;
    if (state === "failed" || !details) {
        return (
            <Shell>
                <p role="alert" className="text-center text-[13px] text-[var(--color-ink)]">{t("connect.failed")}</p>
                <div className="mt-3 flex justify-center"><button type="button" onClick={() => user ? setAttempt(count => count + 1) : window.location.reload()} className="ui-btn ui-btn-secondary">
                    {t("common.retry")}
                </button></div>
            </Shell>
        );
    }

    const { account } = details;
    return (
        <Shell>
            <h1 className="text-balance text-[17px] font-semibold leading-snug tracking-[-0.01em] text-[var(--color-ink)] wrap-anywhere">
                {t("connect.title", { client: details.client })}
            </h1>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--color-ink-muted)]">{t("connect.hint")}</p>
            {details.host && (
                <p className="mt-3 rounded-[7px] bg-[color-mix(in_srgb,var(--color-danger)_8%,transparent)] px-2.5 py-2 text-[12.5px] leading-relaxed text-[var(--color-danger)] wrap-anywhere">
                    {t("connect.returnsTo", { host: details.host })}
                </p>
            )}

            <div className="mt-4 border-t border-[var(--color-border-warm)] pt-3.5">
                <h2 className={labelClass}>{t("connect.account")}</h2>
                <div className="mt-1.5 flex items-start justify-between gap-3">
                    <div className="min-w-0 wrap-anywhere">
                        <p className="text-[13px] font-medium text-[var(--color-ink)]">{account.name}</p>
                        <p className="text-[12px] text-[var(--color-ink-muted)]">
                            {account.temporary ? t("connect.temporary") : account.email ?? account.name} · {t("connect.noteCount", { count: account.notes })}
                        </p>
                    </div>
                    {account.temporary && <InlineSignIn />}
                </div>
                {account.notes === 0 && <p role="status" className="mt-2 text-[12.5px] leading-relaxed text-amber-700 dark:text-amber-400">{t("connect.empty")}</p>}
            </div>

            <div className="mt-3.5 border-t border-[var(--color-border-warm)] pt-3.5 text-[13px] leading-relaxed text-[var(--color-ink)]">
                <h2 className={labelClass}>{t("connect.can")}</h2>
                <p className="mt-1.5 flex gap-2"><Check size={14} aria-hidden className="shrink-0" />{t(folderId ? "connect.readFolder" : "connect.canRead")}</p>
                {!!details.folders?.length && (
                    <label className="mt-2 flex items-center justify-between gap-2">
                        {t("connect.accessScope")}
                        <select className="ui-btn ui-btn-sm ui-btn-secondary ui-btn-field max-w-2/3" value={folderId} disabled={state === "sending"}
                            onChange={event => setFolderId(event.target.value)}>
                            <option value="">{t("connect.allNotes")}</option>
                            {details.folders.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                        </select>
                    </label>
                )}
                <div className="mt-2.5 grid gap-3 rounded-[8px] border border-[var(--color-border-warm)] bg-[var(--color-paper)] px-2.5 py-2">
                    {([
                        ["connect.canCreate", canCreate, setCanCreate],
                        ["connect.folderShort", canCreateFolder, setCanCreateFolder],
                        ["connect.uploadShort", canUpload, setCanUpload],
                        ["connect.shareShort", canShare, setCanShare],
                        ["connect.canEdit", canEdit, setCanEdit],
                    ] as const).filter(([key]) => !folderId || key !== "connect.folderShort").map(([key, checked, change]) => (
                        <label key={key} className="flex cursor-pointer items-center gap-3">
                            <span className="min-w-0 flex-1 font-medium leading-snug">{t(key)}</span>
                            <button type="button" role="switch" aria-label={t(key)} aria-checked={checked}
                                disabled={state === "sending"} onClick={() => change(value => !value)} className="ui-switch">
                                <span aria-hidden />
                            </button>
                        </label>
                    ))}
                    {canEdit && <p className="text-[12px] leading-normal text-pretty text-[var(--color-ink-muted)]">{t("connect.canEditHint")}</p>}
                </div>
                <p className="mt-2.5 flex gap-2 text-[var(--color-ink-muted)]"><X size={14} aria-hidden className="mt-[3px] shrink-0" />{t("connect.cannot")}</p>
                <p className="mt-2 text-[12px] leading-normal text-pretty text-[var(--color-ink-muted)]">{t("connect.privacy")}</p>
            </div>

            <div className="mt-4 flex gap-2">
                <button type="button" disabled={state === "sending"} onClick={() => void answer(false)} className="ui-btn ui-btn-secondary flex-1">
                    {t("connect.deny")}
                </button>
                <button type="button" disabled={state === "sending"} onClick={() => void answer(true)} className="ui-btn ui-btn-primary flex-1">
                    {t("connect.allow")}
                </button>
            </div>
        </Shell>
    );
}

const labelClass = "text-[12px] font-medium text-[var(--color-ink-muted)]";

function Shell({ children }: { children: ReactNode }) {
    return (
        <main className="flex min-h-dvh items-center justify-center bg-[var(--color-paper)] px-4 py-8">
            <div className="ui-surface w-full max-w-[24rem] overflow-hidden p-5 shadow-floating">{children}</div>
        </main>
    );
}

function Message({ title, text }: { title: string; text: string }) {
    return (
        <Shell>
            <div role="status" className="text-center">
                <h1 className="text-[15px] font-semibold text-[var(--color-ink)]">{title}</h1>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--color-ink-muted)]">{text}</p>
            </div>
        </Shell>
    );
}
