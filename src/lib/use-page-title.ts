import { useEffect } from "react";
import { useT } from "@/i18n";

/** Shows `title` in the browser tab. Pass null to leave the tab title to a child. */
export function usePageTitle(title: string | null | undefined) {
    const t = useT();
    const app = t("common.appName");
    const name = title?.replace(/\s+/g, " ").trim();
    const next = title === null ? null : name ? `${name} · ${app}` : app;
    useEffect(() => {
        if (next === null) return;
        document.title = next;
        return () => {
            if (document.title === next) document.title = app;
        };
    }, [next, app]);
}
