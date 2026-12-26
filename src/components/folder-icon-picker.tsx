import { useMemo, useState } from "react";
import { useT } from "@/i18n";
import { findFolderIcon, folderIconNames } from "./folder-icon-catalog";

const PAGE_SIZE = 48;
const featured = ["Folder", "BriefcaseBusiness", "BookOpen", "Lightbulb", "Heart", "Star", "Palette", "Globe", "House", "Calendar", "Camera", "Music", "Coffee", "Plane", "Code", "Gamepad2"];
const names = [...featured, ...folderIconNames.filter((name) => !featured.includes(name))];
const searchTerms: Record<string, string> = { "文件": "folder", "文件夹": "folder", "工作": "briefcase", "书": "book", "阅读": "book", "灵感": "lightbulb", "爱": "heart", "收藏": "star", "星": "star", "创意": "palette", "世界": "globe", "家": "house", "日历": "calendar", "相机": "camera", "音乐": "music", "咖啡": "coffee", "旅行": "plane", "代码": "code", "游戏": "gamepad" };

export default function FolderIconPicker({ selected, onSelect }: { selected: string; onSelect: (icon: string) => void }) {
    const t = useT();
    const [query, setQuery] = useState("");
    const [page, setPage] = useState(0);
    const matches = useMemo(() => {
        const input = query.trim().toLowerCase();
        const term = searchTerms[input] ?? input.replace(/[\s_-]+/g, "");
        return term ? names.filter((name) => name.toLowerCase().includes(term)) : names;
    }, [query]);
    const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));

    return (
        <div className="flex flex-1 min-h-0 flex-col p-3">
            <input value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} placeholder={t("sidebar.iconSearchPlaceholder")}
                aria-label={t("sidebar.iconSearch")} className="w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-paper)] px-3 py-2 text-sm text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] outline-none focus:border-[var(--color-accent)]" />
            {matches.length ? (
                <div className="grid flex-1 min-h-0 grid-cols-6 gap-1 mt-3 content-start overflow-y-auto" aria-label={t("sidebar.iconResults")}>
                    {matches.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((name) => {
                        const Icon = findFolderIcon(name);
                        const active = selected === name || (selected === "folder" && name === "Folder");
                        return Icon && <button key={name} type="button" title={name} aria-label={name} aria-pressed={active} onClick={() => onSelect(name)}
                            className={`flex h-10 items-center justify-center rounded-lg transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-accent)] ${active ? "bg-[var(--color-sidebar-active)] text-[var(--color-ink)]" : "text-[var(--color-ink-muted)] hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)]"}`}>
                            <Icon size={19} strokeWidth={1.8} aria-hidden="true" />
                        </button>;
                    })}
                </div>
            ) : <p className="flex-1 flex items-center justify-center text-sm text-[var(--color-ink-muted)]">{t("sidebar.iconNoResults")}</p>}
            <div className="flex items-center justify-between pt-3 mt-3 border-t border-[var(--color-border-warm)] text-xs text-[var(--color-ink-muted)]">
                <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} className="rounded-md px-2 py-1 hover:bg-[var(--color-sidebar-active)] disabled:opacity-40">{t("sidebar.iconPrevious")}</button>
                <span>{t("sidebar.iconPage", { page: page + 1, pages, count: matches.length })}</span>
                <button type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} className="rounded-md px-2 py-1 hover:bg-[var(--color-sidebar-active)] disabled:opacity-40">{t("sidebar.iconNext")}</button>
            </div>
        </div>
    );
}
