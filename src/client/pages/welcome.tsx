import { createRoot } from "react-dom/client";
import { ArrowRight, ArrowUp, ArrowUpRight, ArrowDown, Globe, PenLine } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { setLanguage, useLanguage, useT } from "@/i18n";
import { useIsDark } from "@/lib/dark-mode";
import river from "./river.webp";
import "@/styles/globals.css";
import "@/styles/welcome.css";

const repository = "https://github.com/KD-Leon/lutra";
const previews = import.meta.glob<string>("../../../docs/editor-*.webp", {
    eager: true, import: "default",
});

function StartWriting() {
    const t = useT();
    return <a className="river-action" href="/">{t("home.welcome.start")} <ArrowRight size={19} /></a>;
}

function Welcome() {
    const t = useT();
    const language = useLanguage();
    const dark = useIsDark();
    return (
        <main className="river" id="top">
            <title>{t("common.appName")} · {t("home.welcome.title").replace("\n", " ")}</title>
            <meta name="description" content={t("home.welcome.description")} />
            <header>
                <a className="river-brand" href="#top"><BrandMark size={40} />{t("common.appName")}</a>
                <nav>
                    <a href="#editor">{t("home.welcome.editor")}</a>
                    <a href={repository + "/blob/main/docs/deployment.md"}>{t("home.welcome.host")} <ArrowUpRight size={15} /></a>
                    <a href={repository}>GitHub <ArrowUpRight size={15} /></a>
                </nav>
                <div>
                    <button onClick={() => setLanguage(language === "zh" ? "en" : "zh")}>
                        <Globe size={17} />{t("home.welcome.switchLanguage")}
                    </button>
                    <a className="river-open" href="/">{t("home.welcome.open")} <ArrowUpRight size={17} /></a>
                </div>
            </header>
            <section className="river-cover">
                <img className="river-scene" src={river} fetchPriority="high" alt="" />
                <div className="river-intro">
                    <h1>{t("home.welcome.title")}</h1>
                    <p>{t("home.welcome.description")}</p>
                    <div>
                        <StartWriting />
                        <a href="#editor"><ArrowDown size={18} />{t("home.welcome.explore")}</a>
                    </div>
                </div>
            </section>
            <section id="editor" className="river-section">
                <PenLine size={28} />
                <h2>{t("home.welcome.together")}</h2>
                <p>{t("home.welcome.share")}</p>
                <div className="river-preview">
                    <img width="2080" height="1364" loading="lazy" src={previews[`../../../docs/editor-${language}-${dark ? "dark" : "light"}.webp`]} alt={t("home.welcome.preview")} />
                </div>
                <StartWriting />
            </section>
            <footer>
                <BrandMark size={32} />
                <a href={repository}>GitHub <ArrowUpRight size={16} /></a>
                <a href={repository + "/blob/main/docs/deployment.md"}>{t("home.welcome.host")} <ArrowUpRight size={16} /></a>
                <a href="#top">{t("home.welcome.top")} <ArrowUp size={16} /></a>
            </footer>
        </main>
    );
}

createRoot(document.getElementById("root")!).render(<Welcome />);
