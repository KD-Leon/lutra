import { createRoot } from "react-dom/client";
import { useState } from "react";
import { PublicHeader } from "@/components/public-header";
import { ArrowUpRight, ShieldCheck, Terminal, FileText, Link2 } from "lucide-react";
import { clientSetup, CopyButton, CopyField, isLocal } from "@/components/ai-tools-section";
import { mcpUrl } from "@/lib/cloud-config";
import { useT } from "@/i18n";
import "@/styles/globals.css";

const clients = { claude: "Claude Code", codex: "Codex", cursor: "Cursor", chatgpt: "ChatGPT", desktop: "Claude Desktop" };
const url = mcpUrl();

function Agents() {
    const t = useT();
    const [client, select] = useState<keyof typeof clients>("claude");
    const remote = client === "chatgpt" || client === "desktop";
    return <main className="public-page h-dvh overflow-y-auto bg-[var(--color-card)] text-[var(--color-ink)]">
        <title>{t("connect.agents")} · Lutra</title>
        <PublicHeader />
        <div className="mx-auto max-w-5xl px-5 pb-12 sm:px-10">
            <section className="grid items-center gap-10 py-10 md:grid-cols-[3fr_2fr] md:py-16">
                <div>
                    <p className="mb-4 flex items-center gap-2 text-sm font-medium text-[var(--color-link)]"><Link2 size={16}/>{t("connect.agents")}</p>
                    <h1 className="text-balance text-3xl leading-tight font-semibold tracking-tight sm:text-4xl lg:text-5xl">{t("connect.agentTitle")}</h1>
                    <p className="mt-4 max-w-md text-pretty leading-relaxed text-[var(--color-ink-muted)]">{t("connect.agentIntro")}</p>
                    <div className="mt-7 flex flex-wrap items-center gap-2">
                        <CopyButton primary text={t("connect.prompt", { url })} label={t("connect.agentCopy")} />
                        <a className="ui-btn ui-btn-ghost" href="/skill.md"><FileText size={15}/>skill.md <ArrowUpRight size={14}/></a>
                        <a className="ui-btn ui-btn-ghost" href="/settings/ai">{t("connect.agentManage")} <ArrowUpRight size={14}/></a>
                    </div>
                </div>
                <div aria-hidden="true" className="relative mx-auto hidden aspect-[4/3] w-4/5 max-w-xs md:block">
                    {(["daisy-breeze", "spring", "hills"] as const).map((scene, index) => (
                        <div key={scene} className={`absolute inset-0 rounded-2xl bg-[var(--color-card)] p-2 shadow-[var(--shadow-floating)] ${["-translate-x-5 -rotate-12", "translate-x-4 rotate-12", "translate-y-1 rotate-3"][index]}`}>
                            <img src={`/wallpapers/${scene}.webp`} alt="" className="size-full rounded-xl object-cover"/>
                        </div>
                    ))}
                </div>
            </section>
            <section className="border-y border-[var(--color-border-warm)] py-8 sm:py-10">
                <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-xl font-semibold tracking-tight">{t("connect.agentManual")}</h2>
                    <span className="font-mono text-xs text-[var(--color-ink-muted)]">MCP · Streamable HTTP</span>
                </div>
                <div className="grid gap-5 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-12">
                    <div role="group" aria-label={t("connect.client")} className="flex flex-wrap content-start gap-1 md:flex-col md:items-stretch md:content-stretch">
                        {(Object.keys(clients) as (keyof typeof clients)[]).map(key => <button key={key} aria-pressed={key === client} className={key === client ? "ui-btn ui-btn-secondary" : "ui-btn ui-btn-ghost"} onClick={() => select(key)}>{clients[key]}</button>)}
                    </div>
                    <div className="min-w-0 space-y-4">
                        <CopyField primary text={url} label={t("connect.copyAddress")} />
                        <p className="flex items-start gap-2 text-sm leading-relaxed text-[var(--color-ink-muted)]">{!remote && <Terminal className="mt-1 shrink-0" size={15}/>}{remote ? t("connect.agentCloud") : t(`connect.clients.${client}`)}</p>
                        {!remote && <CopyField key={client} block text={clientSetup(client, url)} label={t("connect.copySetup")} />}
                        {remote && isLocal(url) && <p className="text-sm leading-relaxed">{t("connect.localHint")}</p>}
                    </div>
                </div>
            </section>
            <section className="space-y-5 pt-8 sm:pt-10">
                <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xl font-semibold tracking-tight">{t("connect.agentTry")}</h2>
                    <CopyButton text={t("connect.agentExample")} label={t("connect.copy")} />
                </div>
                <blockquote className="border-l-2 border-[var(--color-link)] pl-5 text-pretty leading-relaxed">{t("connect.agentExample")}</blockquote>
                <p className="flex items-start gap-2 pt-4 text-sm leading-relaxed text-[var(--color-ink-muted)]"><ShieldCheck size={16} className="mt-1 shrink-0"/>{t("connect.agentScope")}</p>
            </section>
        </div>
    </main>;
}

createRoot(document.getElementById("root")!).render(<Agents />);
