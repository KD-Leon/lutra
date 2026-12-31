import { Mascot } from "./reading-otter";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { Card, Group, Row, SecondaryButton } from "@/components/settings-ui";
import { languageLocales } from "@/i18n/translate";
import { useLanguage, useT } from "@/i18n";
import { apiUrl, mcpUrl } from "@/lib/cloud-config";

type Connection = { id: string; name: string; createdAt: number; lastUsedAt: number; canEdit: boolean; canCreate: boolean; canCreateFolder: boolean; canUpload: boolean; canShare: boolean; folderId: string | null; folderName: string | null; activity: { at: number; tool: string; ok: boolean; noteId?: string }[] };
type Client = "claude" | "codex" | "cursor" | "other";

const CLIENTS: { key: Client; label?: string }[] = [
    { key: "claude", label: "Claude Code" },
    { key: "codex", label: "Codex" },
    { key: "cursor", label: "Cursor" },
    { key: "other" },
];

export function isLocal(url: string) {
    const { hostname } = new URL(url);
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

function cursorInstallUrl(url: string) {
    const config = btoa(JSON.stringify({ url }));
    return `cursor://anysphere.cursor-deeplink/mcp/install?${new URLSearchParams({ name: "lutra", config })}`;
}

export function AiToolsSection() {
    const t = useT();
    const language = useLanguage();
    const [connections, setConnections] = useState<Connection[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [url, setUrl] = useState(mcpUrl);
    const [client, setClient] = useState<Client>("claude");
    const [pending, setPending] = useState<string | null>(null);
    const prompt = t("connect.prompt", { url });

    const load = useCallback(async () => {
        try {
            const res = await fetch(apiUrl("/api/ai/connections"), { credentials: "include" });
            if (!res.ok) throw new Error(String(res.status));
            setConnections(await res.json());
            setFailed(false);
        } catch {
            setFailed(true);
        }
    }, []);

    // The address must match the one the server announces during authorization.
    useEffect(() => {
        const controller = new AbortController();
        fetch(apiUrl("/api/ai/endpoint"), { credentials: "include", signal: controller.signal })
            .then(res => res.ok ? res.json() : null)
            .then(data => { if (typeof data?.url === "string") setUrl(data.url); })
            .catch(() => {});
        return () => controller.abort();
    }, []);

    // The user approves a tool in another tab and then comes back here.
    useEffect(() => {
        void load();
        const refresh = () => { if (document.visibilityState === "visible") void load(); };
        document.addEventListener("visibilitychange", refresh);
        window.addEventListener("focus", refresh);
        return () => {
            document.removeEventListener("visibilitychange", refresh);
            window.removeEventListener("focus", refresh);
        };
    }, [load]);

    async function disconnect(id: string) {
        try {
            const res = await fetch(apiUrl(`/api/ai/connections/${id}`), { method: "DELETE", credentials: "include" });
            if (!res.ok && res.status !== 404) throw new Error(String(res.status));
            setConnections(current => current?.filter(connection => connection.id !== id) ?? null);
            toast.success(t("connect.disconnected"));
        } catch {
            toast.error(t("connect.disconnectFailed"));
        }
    }

    async function setPermission(id: string, key: "canCreate" | "canCreateFolder" | "canUpload" | "canShare" | "canEdit", enabled: boolean) {
        if (pending) return;
        const apply = (value: boolean) => setConnections(current =>
            current?.map(connection => connection.id === id ? { ...connection, [key]: value } : connection) ?? null);
        setPending(id);
        apply(enabled);
        try {
            const res = await fetch(apiUrl(`/api/ai/connections/${id}`), {
                method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [key]: enabled }),
            });
            if (!res.ok) throw new Error(String(res.status));
            toast.success(t("connect.permissionSaved"));
        } catch {
            apply(!enabled);
            toast.error(t("connect.editFailed"));
        } finally {
            setPending(null);
        }
    }

    const formatDate = (seconds: number) => new Intl.DateTimeFormat(languageLocales[language], { month: "short", day: "numeric" })
        .format(new Date(seconds * 1000));

    const snippet = clientSetup(client, url);

    return (
        <div className="space-y-6">
            <div className="flex items-center gap-2">
                <div className="w-16 shrink-0"><Mascot pose="think" /></div>
                <a className="ui-btn ui-btn-ghost" href="/agents">{t("connect.agents")} ↗</a>
            </div>
            <Group label={t("connect.setup")}>
                <div className="space-y-3 pt-3">
                    <div>
                        <p className="mb-1.5 text-[12.5px] leading-normal text-pretty text-[var(--color-ink-muted)]">{t("connect.addressHint")}</p>
                        <CopyField text={url} label={t("connect.copyAddress")} primary />
                        {isLocal(url) && <p className="mt-1.5 text-[12px] leading-normal text-pretty text-[var(--color-ink-muted)]">{t("connect.localHint")}</p>}
                    </div>

                    <div>
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <div role="group" aria-label={t("connect.client")} className="ui-segmented max-w-full overflow-x-auto">
                                {CLIENTS.map(({ key, label }) => (
                                    <button key={key} type="button" aria-pressed={client === key} onClick={() => setClient(key)} className="shrink-0 whitespace-nowrap">
                                        {label ?? t("connect.other")}
                                    </button>
                                ))}
                            </div>
                            {client === "cursor" && (
                                <a href={cursorInstallUrl(url)} className="ui-btn ui-btn-sm ui-btn-secondary">
                                    <ExternalLink size={13} aria-hidden />
                                    {t("connect.openCursor")}
                                </a>
                            )}
                        </div>
                        <CopyField key={client} text={snippet} label={t("connect.copySetup")} block />
                        <p className="mt-1.5 text-[12px] leading-normal text-pretty text-[var(--color-ink-muted)]">{t(`connect.clients.${client}`)}</p>
                    </div>
                </div>

                <Card className="mt-3 border-t border-[var(--color-border-warm)]/70">
                    <Row
                        title={t("connect.copyTitle")}
                        description={t("connect.copyDescription")}
                        trailing={<CopyButton text={prompt} label={t("connect.copy")} />}
                    />
                </Card>
            </Group>

            <Group label={t("connect.connected")}>
                <Card>
                    {failed ? (
                        <Row
                            description={<span className="text-[var(--color-danger)]">{t("connect.loadFailed")}</span>}
                            trailing={
                                <SecondaryButton onClick={() => void load()}>
                                    <RotateCw size={13} aria-hidden />
                                    {t("common.retry")}
                                </SecondaryButton>
                            }
                        />
                    ) : connections === null ? (
                        <Row description={t("common.loading")} />
                    ) : connections.length === 0 ? (
                        <Row description={t("connect.none")} />
                    ) : connections.map(connection => (
                        <Row
                            key={connection.id}
                            title={<span className="wrap-anywhere">{connection.name}</span>}
                            description={
                                <>
                                    {t("connect.used", { created: formatDate(connection.createdAt), used: formatDate(connection.lastUsedAt) })}
                                    <div>{t("connect.scopeName", { name: connection.folderId ? connection.folderName ?? t("connect.folderGone") : t("connect.allNotes") })}</div>
                                    {!!connection.activity?.length && (
                                        <details className="mt-1">
                                            <summary className="cursor-pointer">{t("connect.activity")}</summary>
                                            <ol className="mt-1 space-y-1">
                                                {connection.activity.map((entry, index) => (
                                                    <li key={index}>
                                                        {new Date(entry.at * 1000).toLocaleString(languageLocales[language])}
                                                        {" · "}{entry.tool}{" · "}{t(entry.ok ? "connect.succeeded" : "connect.callFailed")}
                                                        {entry.noteId && <a className="ui-btn" href={(entry.tool === "update_artifact" ? "/artifact/" : "/note/") + encodeURIComponent(entry.noteId) + "?history=1"}>{t("sidebar.review")}</a>}
                                                    </li>
                                                ))}
                                            </ol>
                                        </details>
                                    )}
                                </>
                            }
                            trailing={
                                <div className="flex flex-wrap items-center gap-3">
                                    {([
                                        ["canCreate", "connect.createShort", "connect.createFor"],
                                        ["canCreateFolder", "connect.folderShort", "connect.folderFor"],
                                        ["canUpload", "connect.uploadShort", "connect.uploadFor"],
                                        ["canShare", "connect.shareShort", "connect.shareFor"],
                                        ["canEdit", "connect.editShort", "connect.editFor"],
                                    ] as const).filter(([key]) => !connection.folderId || key !== "canCreateFolder").map(([key, label, accessible]) => (
                                        <label key={key} className="flex cursor-pointer items-center gap-2 text-[12px] text-[var(--color-ink-muted)]">
                                            {t(label)}
                                            <button type="button" role="switch" disabled={pending !== null}
                                                aria-checked={connection[key]} aria-label={t(accessible, { client: connection.name })}
                                                onClick={() => void setPermission(connection.id, key, !connection[key])} className="ui-switch">
                                                <span aria-hidden />
                                            </button>
                                        </label>
                                    ))}
                                    <SecondaryButton onClick={() => void disconnect(connection.id)}>{t("connect.disconnect")}</SecondaryButton>
                                </div>
                            }
                        />
                    ))}
                </Card>
                <p className="border-t border-[var(--color-border-warm)]/70 pt-2.5 text-[12px] leading-normal text-pretty text-[var(--color-ink-muted)]">{t("connect.scope")}</p>
            </Group>
        </div>
    );
}

let lastMessage = "";

function legacyCopy(text: string) {
    const previous = document.activeElement as HTMLElement | null;
    const field = Object.assign(document.createElement("textarea"), { value: text });
    field.setAttribute("readonly", "");
    field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
    // Stay inside the settings dialog, which keeps focus to itself.
    (previous?.parentElement ?? document.body).append(field);
    field.select();
    try {
        return document.execCommand("copy");
    } finally {
        field.remove();
        previous?.focus({ preventScroll: true });
    }
}

function useCopy(text: string) {
    const t = useT();
    const [copied, setCopied] = useState(false);
    const [status, setStatus] = useState("");
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);

    async function copy() {
        let ok = true;
        try {
            await navigator.clipboard.writeText(text);
        } catch {
            ok = legacyCopy(text);
        }
        clearTimeout(timer.current);
        setCopied(ok);
        let message = t(ok ? "connect.copied" : "connect.copyFailed");
        if (!ok) toast.error(message);
        if (message === lastMessage) message += "\u00A0";
        lastMessage = message;
        setStatus(message);
        timer.current = setTimeout(() => { setCopied(false); setStatus(""); }, 2000);
    }

    return { copied, copy, live: <span role="status" className="sr-only">{status}</span> };
}

export function clientSetup(client: Client, url: string) {
    return {
        claude: `claude mcp add --transport http --scope user lutra ${url}\nclaude mcp login lutra`,
        codex: `codex mcp add lutra --url ${url}`,
        cursor: JSON.stringify({ mcpServers: { lutra: { url } } }, null, 2),
        other: JSON.stringify({ mcpServers: { lutra: { type: "http", url } } }, null, 2),
    }[client];
}

export function CopyButton({ text, label, primary = false }: { text: string; label: string; primary?: boolean }) {
    const t = useT();
    const { copied, copy, live } = useCopy(text);
    return (
        <>
            <button type="button" onClick={() => void copy()} className={primary ? "ui-btn ui-btn-primary" : "ui-btn ui-btn-sm ui-btn-secondary"}>
                {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
                {copied ? t("connect.copied") : label}
            </button>
            {live}
        </>
    );
}

export function CopyField({ text, label, primary, block }: { text: string; label: string; primary?: boolean; block?: boolean }) {
    const t = useT();
    const { copied, copy, live } = useCopy(text);
    const Icon = copied ? Check : Copy;
    return (
        <div className={`flex gap-2 rounded-[8px] border border-[var(--color-border-warm)] bg-[var(--color-paper)] ${block ? "items-start p-1.5 pl-2.5" : "items-center p-1 pl-2.5"}`}>
            <pre className={`min-w-0 flex-1 select-all whitespace-pre-wrap font-mono text-[12px] leading-[18px] text-[var(--color-ink)] wrap-anywhere ${block ? "py-1" : ""}`}>{text}</pre>
            {primary ? (
                <button type="button" onClick={() => void copy()} className="ui-btn ui-btn-sm ui-btn-primary shrink-0">
                    <Icon size={13} aria-hidden />
                    {copied ? t("connect.copied") : label}
                </button>
            ) : (
                <button type="button" onClick={() => void copy()} aria-label={label} data-tip={copied ? t("connect.copied") : label} className="ui-icon-btn">
                    <Icon size={14} aria-hidden />
                </button>
            )}
            {live}
        </div>
    );
}
