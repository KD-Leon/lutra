import { useCallback, useEffect, useState } from "react";
import { Bot, Check, Copy, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { Card, Group, Row, SecondaryButton } from "@/components/settings-ui";
import { languageLocales } from "@/i18n/translate";
import { useLanguage, useT } from "@/i18n";
import { apiUrl } from "@/lib/cloud-config";

type Connection = { id: string; name: string; createdAt: number; lastUsedAt: number };

export function AiToolsSection() {
    const t = useT();
    const language = useLanguage();
    const [connections, setConnections] = useState<Connection[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [copied, setCopied] = useState(false);
    const prompt = t("connect.prompt", { url: `${window.location.origin}/mcp` });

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

    async function copy() {
        try {
            await navigator.clipboard.writeText(prompt);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            toast.error(t("connect.copyFailed"));
        }
    }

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

    const formatDate = (seconds: number) => new Intl.DateTimeFormat(languageLocales[language], { month: "short", day: "numeric" })
        .format(new Date(seconds * 1000));

    return (
        <div className="space-y-6">
            <Group label={t("connect.setup")}>
                <Card>
                    <Row
                        className="flex-wrap"
                        icon={<Bot size={16} />}
                        title={t("connect.copyTitle")}
                        description={t("connect.copyDescription")}
                        trailing={
                            <button
                                type="button"
                                onClick={() => void copy()}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--color-ink)] px-4 py-2 text-[13px] font-medium text-[var(--color-paper)] transition-opacity hover:opacity-90"
                            >
                                {copied ? <Check size={14} /> : <Copy size={14} />}
                                {copied ? t("connect.copied") : t("connect.copy")}
                            </button>
                        }
                    />
                    <pre className="mx-4 mb-4 whitespace-pre-wrap rounded-xl bg-[var(--color-paper)] px-4 py-3 font-sans text-[12.5px] leading-relaxed text-[var(--color-ink)] wrap-anywhere sm:mx-5">{prompt}</pre>
                </Card>
                <p className="px-2 text-[12px] leading-relaxed text-[var(--color-ink-muted)]">{t("connect.scope")}</p>
            </Group>

            <Group label={t("connect.connected")}>
                <Card className="divide-y divide-[var(--color-border-warm)]/60">
                    {failed ? (
                        <Row
                            description={<span className="text-red-500">{t("connect.loadFailed")}</span>}
                            trailing={
                                <SecondaryButton onClick={() => void load()}>
                                    <RotateCw size={13} />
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
                            icon={<Bot size={15} />}
                            title={<span className="wrap-anywhere">{connection.name}</span>}
                            description={t("connect.used", { created: formatDate(connection.createdAt), used: formatDate(connection.lastUsedAt) })}
                            trailing={<SecondaryButton onClick={() => void disconnect(connection.id)}>{t("connect.disconnect")}</SecondaryButton>}
                        />
                    ))}
                </Card>
            </Group>
        </div>
    );
}
