import { createRoot } from "react-dom/client";
import { PublicHeader } from "@/components/public-header";
import { useT } from "@/i18n";
import { ReleaseList } from "@/components/release-list";
import "@/styles/globals.css";

function Changelog() {
    const t = useT();
    return <main className="public-page h-dvh overflow-y-auto bg-[var(--color-card)] text-[var(--color-ink)]">
        <title>{`${t("home.welcome.updates")} · ${t("common.appName")}`}</title>
        <PublicHeader />
        <div className="@container mx-auto max-w-5xl px-5 pb-16 sm:px-8">
            <h1 className="my-8 text-3xl font-semibold tracking-tight">{t("home.welcome.updates")}</h1>
            <ReleaseList />
        </div>
    </main>;
}

createRoot(document.getElementById("root")!).render(<Changelog />);
