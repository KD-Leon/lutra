import { ArrowUpRight, Globe, History, Link2 } from "lucide-react";
import { setLanguage, useLanguage, useT } from "@/i18n";
import { BrandMark } from "./brand";
import "@/styles/public-header.css";

export function PublicHeader() {
    const t = useT();
    const language = useLanguage();
    const path = location.pathname.replace(/\/$/, "");
    const links = [
        { href: "/agents", label: t("connect.agents"), Icon: Link2 },
        { href: "/changelog", label: t("home.welcome.updates"), Icon: History },
    ];
    return <header className="public-header">
        <a href="/welcome" className="public-brand" aria-current={path === "/welcome" ? "page" : undefined}>
            <BrandMark size={36}/>{t("common.appName")}
        </a>
        {links.map(({ href, label, Icon }) => <a key={href} href={href} aria-label={label} aria-current={path === href ? "page" : undefined}>
            <Icon className="min-[701px]:hidden"/><span className="max-[701px]:hidden">{label}</span>
        </a>)}
        <a className="public-github" href="https://github.com/KD-Leon/lutra">GitHub <ArrowUpRight/></a>
        <button type="button" aria-label={t("home.welcome.switchLanguage")} onClick={() => setLanguage(language === "zh" ? "en" : "zh")}>
            <Globe/><span className="max-[420px]:hidden">{t("home.welcome.switchLanguage")}</span>
        </button>
        <a className="public-open" href="/">{t("home.welcome.open")}<ArrowUpRight/></a>
    </header>;
}
