import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n";

const releases = [
    { date: "2027-01-02", groups: [
        ["added", ["gallery", "markdownWorks", "folderLevels", "agentWorks"]],
        ["improved", ["interactiveWorks", "googleProfile", "sidebarSpace", "publicFilters"]],
    ] },
    { date: "2027-01-01", groups: [["added", ["writing"]], ["improved", ["collections", "inputMethod"]], ["changed", ["spaces"]]] },
    { date: "2026-12-31", groups: [["added", ["workspaceTools", "noteIndex", "fileTools"]], ["improved", ["linkActivity"]]] },
    { date: "2026-12-30", groups: [
        ["added", ["artifacts", "agentGuide", "agentAccess", "agentShare",
            "folders", "expiry", "access", "inbox", "comments", "appearance", "colors",
            "wallpapers", "editor", "importNotes", "backup", "storage"]],
        ["changed", ["guides", "retention", "word"]],
        ["improved", ["skeleton", "navigation", "preview", "resize", "format", "pdf"]],
        ["removed", ["legacy"]],
    ] },
    { date: "2026-12-27", groups: [["added", ["profile"]], ["changed", ["titles"]]] },
    { date: "2026-12-26", groups: [["added", ["accounts", "library", "annotations", "history", "publish"]]] },
] as const;

export function ReleaseList() {
    const t = useT();
    const list = useRef<HTMLOListElement>(null);
    const [active, setActive] = useState<string>(releases[0].date);
    useEffect(() => {
        const sections = Array.from(list.current!.children).reverse();
        const update = () => {
            const current = sections.find(section => section.getBoundingClientRect().top <= Math.max(window.innerHeight / 4, 144));
            setActive(current?.id ?? releases[0].date);
        };
        update();
        window.addEventListener("scroll", update, true);
        window.addEventListener("resize", update);
        return () => {
            window.removeEventListener("scroll", update, true);
            window.removeEventListener("resize", update);
        };
    }, []);
    return (
      <div className="grid grid-cols-1 items-start [--release-offset:calc(var(--release-header,0rem)+3.5rem)] @3xl:[--release-offset:var(--release-header,0rem)] @3xl:grid-cols-[minmax(0,1fr)_10rem] @3xl:gap-12">
        <nav aria-label={t("home.welcome.releaseDates")} className="sticky top-[var(--release-header,0rem)] z-10 flex overflow-auto bg-card py-2 @3xl:col-start-2 @3xl:row-start-1 @3xl:max-h-[80dvh] @3xl:flex-col @3xl:pt-8">
            {releases.map(({ date }) => (
                <a key={date} href={`#${date}`} aria-current={active === date ? "location" : undefined}
                    className="shrink-0 border-b-2 border-line px-3 py-2 text-sm tabular-nums text-ink-muted hover:text-ink aria-[current=location]:border-ink aria-[current=location]:font-semibold aria-[current=location]:text-ink @3xl:border-b-0 @3xl:border-l-2 @3xl:px-5">
                    <time dateTime={date}>{date}</time>
                </a>
            ))}
        </nav>
        <ol ref={list} className="min-w-0 border-t border-line divide-y divide-line @3xl:col-start-1 @3xl:row-start-1">
            {releases.map(({ date, groups }) => (
                <li id={date} key={date} className="scroll-mt-[var(--release-offset)] py-8 space-y-5 last:min-h-[calc(100dvh-var(--release-offset))]">
                    <h2 className="text-xl font-semibold tabular-nums"><time dateTime={date}>{date}</time></h2>
                    {groups.map(([category, items]) => (
                        <div key={category} className="grid grid-cols-[6em_1fr] gap-2 leading-relaxed max-sm:grid-cols-1 max-sm:gap-1">
                            <h3 className="font-medium text-ink-muted">{t(`home.welcome.changes.${category}`)}</h3>
                            <ul className="list-disc pl-4 space-y-2 marker:text-ink-muted">
                                {items.map(item => <li key={item}>{t(`home.welcome.changes.${item}`)}</li>)}
                            </ul>
                        </div>
                    ))}
                </li>
            ))}
        </ol>
      </div>
    );
}
