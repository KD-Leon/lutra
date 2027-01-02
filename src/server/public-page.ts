// Server-side HTML rendering for public pages

import { countWords, DEFAULT_NOTE_TITLE, getEntityBlockTexts, isDefaultNoteTitle } from "../lib/note-preview";
import { lutraAvatar } from "../lib/account-profile";
import { DARK_NOTE_COLORS_CSS, renderContentHtml, resolvePublicImageSrc } from "../lib/content-html";
import { mediaThumbnailUrl } from "../lib/media-image";
import { parseFragment, serialize, type DefaultTreeAdapterMap } from "parse5";
import { artifactSource, blockedAttributes, blockedElements, readArtifact, staticDocument } from "../lib/artifact";
import { artifactSandbox, artifactDocument } from "../lib/artifact-document";
import { languageLocales, translate, type Language, type TranslationKey, type TranslationParams } from "../i18n/translate";

export function publicNoteTitle(note: { title?: string }): string {
    return note.title || DEFAULT_NOTE_TITLE;
}

export function publicDisplayTitle(title: string, language: Language): string {
    return isDefaultNoteTitle(title)
        ? translate(language, "common.untitled")
        : title.trim();
}

function escapeHtml(str: string): string {
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Only allow safe link protocols on public pages. An edit-share collaborator
// (or pasted content) can put a javascript:/data: URL in a link href; without
// this it executes on the public page origin for every reader.
function safeUrl(raw: string): string {
    const url = (raw || "").trim();
    if (/^javascript:/i.test(url) || /^data:/i.test(url) || /^vbscript:/i.test(url)) return "#";
    if (/^(https?:\/\/|mailto:|\/|#|\.)/i.test(url)) return url;
    return "#";
}

function formatDate(timestamp: number, language: Language): string {
    const d = new Date(timestamp * 1000);
    return d.toLocaleDateString(languageLocales[language], {
        day: "numeric",
        month: "long",
        year: "numeric",
    });
}

// Rewrite an editor image src to its publicly-servable URL. Images are stored
// in the doc as the authed path /api/media/{id}/file (works in the editor);
// anonymous blog readers must use the public, no-auth path instead.
function publicImageSrc(src: string, userId: string, mediaBaseUrl = ""): string {
    return mediaThumbnailUrl(resolvePublicImageSrc(src, userId, mediaBaseUrl));
}

function tiptapToHtml(content: string, userId = "", mediaBaseUrl = ""): string {
    return renderContentHtml(content, { transformImageSrc: (src) => publicImageSrc(src, userId, mediaBaseUrl) });
}

function extractExcerpt(content: string, maxLen = 160): string {
    try {
        const doc = JSON.parse(content || "null");
        if (!doc) return "";
        const texts: string[] = [];
        const walk = (node: any) => {
            if (node?.type === "text" && node.text) texts.push(node.text);
            for (const child of node?.content ?? []) walk(child);
        };
        walk(doc);
        const text = texts.join(" ").replace(/\s+/g, " ").trim();
        return escapeHtml(text.length > maxLen ? text.slice(0, maxLen) + "…" : text);
    } catch {
        return "";
    }
}

const BODY_FONTS: Record<string, string> = {
    sans: '"DM Sans", system-ui, sans-serif',
    serif: '"Source Serif 4", Georgia, "Times New Roman", serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
};

const HEADING_FONTS: Record<string, string> = {
    sans: '"DM Sans", system-ui, sans-serif',
    serif: '"Instrument Serif", Georgia, serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
};

const THEMES = {
    light: {
        paper: "#F0F2F3", ink: "#24262A", muted: "#73777E",
        border: "#E5E8EA", accent: "#52565E", card: "#FFFFFF", codeBg: "#F5F6F7",
    },
    dark: {
        paper: "#17181A", ink: "#E6E7EA", muted: "#8E9299",
        border: "#2A2C30", accent: "#B5BAC2", card: "#1E2023", codeBg: "#24262A",
    },
};

function buildStyles(font: string, colorMode: string): string {
    const body = BODY_FONTS[font] || BODY_FONTS.serif;
    const heading = HEADING_FONTS[font] || HEADING_FONTS.serif;
    const t = THEMES[colorMode as keyof typeof THEMES] || THEMES.light;
    return `
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: ${body}; color: ${t.ink}; background: ${t.paper}; line-height: 1.8; font-size: 1.05rem; }
    .container { max-width: 720px; margin: 0 auto; padding: 3rem 1.5rem; }
    header { text-align: center; margin-bottom: 2rem; }
    header h1 { font-family: ${heading}; font-size: 2.2rem; font-weight: 700; margin-bottom: 0.5rem; }
    header p { color: ${t.muted}; font-size: 1rem; }
    .rss-link { display: inline-block; margin-top: 0.75rem; color: ${t.accent}; text-decoration: none; font-size: 0.85rem; }
    .rss-link:hover { text-decoration: underline; }
    hr { border: none; border-top: 1px solid ${t.border}; margin: 2rem 0; }
    article { margin-bottom: 3rem; }
    article .date { color: ${t.muted}; font-size: 0.85rem; margin-bottom: 0.25rem; }
    article h2 { font-family: ${heading}; font-size: 1.6rem; font-weight: 700; margin-bottom: 0.75rem; }
    article h2 a { color: inherit; text-decoration: none; }
    article h2 a:hover { text-decoration: underline; }
    .content p { margin-bottom: 1em; }
    .content ul, .content ol { margin: 0.5em 0 1em 1.5em; }
    .content blockquote { border-left: 3px solid ${t.border}; padding-left: 1em; color: ${t.muted}; margin: 1em 0; }
    .content pre { background: ${t.codeBg}; padding: 1em; border-radius: 6px; overflow-x: auto; margin: 1em 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }
    .content code { background: ${t.codeBg}; padding: 0.15em 0.3em; border-radius: 3px; font-size: 0.9em; }
    .content pre code { background: none; padding: 0; }
    .content img { max-width: 100%; height: auto; border-radius: 8px; margin: 1em 0; }
    .content figure { margin: 1em 0; }
    .content figure img { margin: 0; }
    .content figcaption { color: ${t.muted}; font-size: 0.85em; margin-top: 0.4em; }
    .content h1, .content h2, .content h3, .content h4, .content h5, .content h6 { font-family: ${heading}; line-height: 1.35; margin: 1.4em 0 0.5em; }
    .content h1 { font-size: 1.6em; } .content h2 { font-size: 1.35em; } .content h3 { font-size: 1.15em; }
    .content h4, .content h5, .content h6 { font-size: 1em; }
    .content table { border-collapse: collapse; margin: 1em 0; display: block; overflow-x: auto; }
    .content th, .content td { border: 1px solid ${t.border}; padding: 0.4em 0.7em; text-align: left; vertical-align: top; }
    .content th { background: ${t.codeBg}; }
    .content td p, .content th p { margin: 0; }
    .content .task-list { list-style: none; margin-left: 0; }
    ${colorMode === "dark" ? `.content { ${DARK_NOTE_COLORS_CSS} }` : ""}
    .content a { color: ${t.accent}; }
    .back { display: inline-block; margin-top: 2rem; color: ${t.muted}; text-decoration: none; font-size: 0.85rem; }
    .back:hover { color: ${t.ink}; }
    .work { height: 100vh; height: 100dvh; display: flex; flex-direction: column; font: 0.875rem system-ui, sans-serif; }
    .work nav { display: flex; align-items: center; gap: 1rem; padding: 0.75rem 1rem; border-bottom: 1px solid ${t.border}; }
    .work .back, .work strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .work .back { margin: 0; max-width: 45%; }
    .work iframe { display: block; width: 100%; min-height: 0; flex: 1; border: 0; background: ${THEMES.light.paper}; }
`;
}

function fontLinks(font: string): string {
    if (font === "sans") return '<link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap" rel="stylesheet">';
    if (font === "serif") return `<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;0,8..60,700;1,8..60,400&display=swap" rel="stylesheet">`;
    return "";
}

export const PUBLIC_PAGE_SIZE = 30;
const ACTIVITY_WEEKS = 13;

/** CJK characters count one each; other scripts count by word. */
export { countWords };

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

function renderActivity(entries: { at: number; words: number }[], language: Language, now: Date): string {
    const locale = languageLocales[language];
    const number = new Intl.NumberFormat(locale);
    type ActivityKey = TranslationKey extends infer K ? K extends `public.activity.${infer N}` ? N : never : never;
    const t = (key: ActivityKey, params?: TranslationParams) => escapeHtml(translate(language, `public.activity.${key}`, params));
    const days = new Map<string, number>();
    let total = 0;
    for (const { at, words } of entries) {
        total += words;
        if (!at) continue;
        const key = dayKey(new Date(at * 1000));
        days.set(key, (days.get(key) ?? 0) + 1);
    }

    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const start = new Date(today);
    start.setDate(today.getDate() - today.getDay() - (ACTIVITY_WEEKS - 1) * 7);
    const cells: { date: Date; count: number }[] = [];
    for (let i = 0; i < ACTIVITY_WEEKS * 7; i++) {
        const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        if (date > today) break;
        cells.push({ date, count: days.get(dayKey(date)) ?? 0 });
    }
    const peak = Math.max(1, ...cells.map(cell => cell.count));
    const dayFormat = new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" });
    const monthFormat = new Intl.DateTimeFormat(locale, { month: "short" });
    const dots = cells.map(({ date, count }) => {
        const level = count ? Math.max(1, Math.ceil((count / peak) * 4)) : 0;
        const tip = count ? ` title="${t("day", { date: dayFormat.format(date), count: number.format(count) })}"` : "";
        return `<i class="l${level}"${tip}></i>`;
    }).join("");
    const months: string[] = [];
    let lastMonth = -1;
    for (let week = 0; week < ACTIVITY_WEEKS; week++) {
        const date = cells[week * 7].date;
        if (date.getMonth() !== lastMonth) {
            if (week > 0 && week < ACTIVITY_WEEKS - 2) months.push(`<span style="grid-column:${week + 1}">${escapeHtml(monthFormat.format(date))}</span>`);
            lastMonth = date.getMonth();
        }
    }

    const stat = (value: number, key: ActivityKey) => `<div><dt>${t(key)}</dt><dd>${number.format(value)}</dd></div>`;
    return `<section class="activity" aria-labelledby="activity-title">
        <div class="activity-head">
            <h2 id="activity-title">${t("title")}</h2>
            <dl class="stats">${stat(total, "words")}${stat(entries.length, "notes")}${stat(days.size, "days")}</dl>
        </div>
        <div class="heatmap" role="img" aria-label="${t("summary", { days: number.format(cells.filter(cell => cell.count).length) })}">
            <div class="heatmap-inner">
                <div class="months" aria-hidden="true">${months.join("")}</div>
                <div class="dots" aria-hidden="true">${dots}</div>
            </div>
        </div>
        <div class="legend" aria-hidden="true"><span>${t("scope")}</span><span class="scale">${t("less")}<i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i>${t("more")}</span></div>
    </section>`;
}

function renderPager(baseUrl: string, page: number, pages: number, language: Language): string {
    if (pages <= 1) return "";
    const href = (n: number) => escapeHtml(n === 1 ? baseUrl : baseUrl + (baseUrl.includes("?") ? "&" : "?") + "page=" + n);
    const link = (n: number, key: "public.pager.previous" | "public.pager.next", rel: string) => n >= 1 && n <= pages
        ? `<a class="chip" rel="${rel}" href="${href(n)}">${escapeHtml(translate(language, key))}</a>`
        : `<span class="chip" aria-disabled="true">${escapeHtml(translate(language, key))}</span>`;
    return `<nav class="pager" aria-label="${escapeHtml(translate(language, "public.pager.label"))}">
        ${link(page - 1, "public.pager.previous", "prev")}
        <span class="pager-count">${page} / ${pages}</span>
        ${link(page + 1, "public.pager.next", "next")}
    </nav>`;
}

function indexStyles(font: string, colorMode: string): string {
    const dark = colorMode === "dark";
    const t = dark ? THEMES.dark : THEMES.light;
    const ui = '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif';
    const body = font === "sans" ? ui : BODY_FONTS[font] || BODY_FONTS.serif;
    const heading = font === "sans" ? ui : HEADING_FONTS[font] || HEADING_FONTS.serif;
    const dot = dark ? "#6FBF8E" : "#2F8A57";
    return `
    :root { color-scheme: ${dark ? "dark" : "light"}; --paper:${t.paper}; --ink:${t.ink}; --muted:${t.muted}; --line:${t.border}; --card:${t.card}; --soft:${t.codeBg};
        --edge: color-mix(in srgb, var(--ink) 12%, transparent); --dot:${dot}; }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { background: var(--paper); color: var(--ink); font: 14px/1.5 ${ui}; -webkit-font-smoothing: antialiased; }
    .page { --small: .875em; --title: 1.35em; --radius: 1rem; --wash: color-mix(in srgb,var(--ink) 5%,transparent);
        display:grid; grid-template-columns: 16.5rem minmax(0,1fr); gap: clamp(2rem,5vw,4rem); max-width: 67rem; margin:auto; padding: 3rem 2rem 5rem; align-items:start; }
    body { background:color-mix(in srgb,var(--paper) 50%,var(--card)); }
    aside,.feed,.masthead > div { min-width:0; }
    .masthead,.toolbar,.stats,.legend,.filters a,.card footer,.toolbar form,.pager { display:flex; align-items:center; }
    .masthead { gap:.85rem; overflow-wrap:anywhere; }
    .avatar { display:grid; place-items:center; position:relative; flex:none; width:3rem; aspect-ratio:1; border-radius:50%; background:var(--ink); color:var(--card); font-size:var(--title); overflow:hidden; }
    .avatar.emoji { background:var(--card); }
    .avatar img { position:absolute; width:100%; height:100%; object-fit:cover; }
    .masthead h1 { font-size:1.5em; letter-spacing:-.025em; }
    .author,.bio,.legend,.months,.stats dt,.empty,.card footer,.pager-count { color:var(--muted); }
    .bio { margin-top:.25rem; }
    .activity { margin:1.75rem 0; }
    .activity-head { display:flex; flex-direction:column-reverse; gap:1.6rem; }
    .stats,.legend,.filters a,.toolbar { justify-content:space-between; }
    .stats div { display:flex; flex-direction:column-reverse; }
    .stats dd { font-weight:600; font-size:1.65em; letter-spacing:-.025em; font-variant-numeric:tabular-nums; }
    .stats dt,.months,.legend,.card footer { font-size:var(--small); }
    .activity h2 { font-size:1em; font-weight:600; }
    .heatmap-inner { display:flex; flex-direction:column-reverse; gap:.45rem; margin-top:.75rem; }
    .months,.dots { display:grid; grid-template-columns:repeat(${ACTIVITY_WEEKS},minmax(0,1fr)); gap:.32rem; }
    .months span { grid-row:1; white-space:nowrap; }
    .dots { grid-template-rows:repeat(7,auto); grid-auto-flow:column; }
    .dots i,.scale i { display:block; aspect-ratio:1; border-radius:22%; background:var(--wash); }
    .activity i.l1 { background:color-mix(in srgb,var(--dot) 30%,var(--card)); }
    .activity i.l2 { background:color-mix(in srgb,var(--dot) 52%,var(--card)); }
    .activity i.l3 { background:color-mix(in srgb,var(--dot) 76%,var(--card)); }
    .activity i.l4 { background:var(--dot); }
    .legend { margin-top:.75rem; }
    .scale { display:flex; align-items:center; gap:.25rem; }
    .scale i { width:.65rem; }
    .filters { display:grid; gap:.25rem; border-top:1px solid var(--line); padding-top:1.25rem; }
    .filters a,.chip,.card-link { text-decoration:none; }
    .filters a,.chip,.card-link,.empty a { color:inherit; }
    .filters a,.chip { padding:.65rem .9rem; border-radius:.65rem; }
    .filters a[aria-current] { background:color-mix(in srgb,var(--ink) 9%,transparent); font-weight:650; }
    .filters small { color:var(--muted); font-variant-numeric:tabular-nums; }
    .toolbar { min-height:3rem; margin-bottom:1.4rem; gap:.75rem; }
    .toolbar h2 { font-size:var(--title); }
    .toolbar form { border-radius:.8rem; background:var(--wash); width:min(52%,16rem); }
    .toolbar form:focus-within { outline:2px solid var(--dot); }
    .toolbar input,.toolbar button { border:0; background:none; color:inherit; font:inherit; min-height:2.6rem; }
    .toolbar input { width:100%; min-width:0; padding-right:.75rem; outline:none; }
    .toolbar button { display:grid; place-items:center; padding:0 .65rem 0 .85rem; cursor:pointer; color:var(--muted); }
    .grid { list-style:none; display:grid; gap:1rem; grid-template-columns:minmax(0,1fr); }
    .card { position:relative; border-radius:var(--radius); border:1px solid var(--line); background:var(--card); padding:1.45rem; transition:border-color 150ms ease; overflow-wrap:anywhere; }
    .card footer { gap:.75rem; margin-bottom:.75rem; }
    .folder { color:var(--dot); background:color-mix(in srgb,var(--dot) 9%,transparent); padding:.12rem .5rem; border-radius:.45rem; }
    .card h2 { font-family:${font === 'serif' ? body : heading}; font-size:var(--title); line-height:1.55; font-weight:600; text-wrap:pretty; }
    .card-link::after { content:''; position:absolute; inset:0; z-index:1; }
    .card:focus-within { outline:2px solid var(--dot); }
    .preview { margin-top:.75rem; font-family:${body}; font-size:1.05em; line-height:1.85; display:-webkit-box; -webkit-line-clamp:5; -webkit-box-orient:vertical; overflow:hidden; color:color-mix(in srgb,var(--ink) 76%,var(--muted)); }
    .preview .strong { font-weight:600; }
    .cover { margin-top:1rem; border-radius:.7rem; overflow:hidden; aspect-ratio:3.2; pointer-events:none; background:var(--soft); }
    .cover iframe { width:200%; height:200%; transform:scale(.5); transform-origin:top left; display:block; border:0; }
    .empty,.pager { margin:3rem auto; text-align:center; }
    .pager { justify-content:center; gap:1rem; }
    .chip { border:1px solid var(--edge); }
    .chip[aria-disabled] { opacity:.45; }
    @media (hover:hover) { .card:hover { border-color:color-mix(in srgb,var(--ink) 22%,transparent); } .filters a:not([aria-current]):hover,a.chip:hover { background:var(--wash); } }
    @media (min-width:761px) {
        aside { position:sticky; top:2rem; max-height:calc(100dvh - 4rem); overflow-y:auto; }
    }
    @media (max-width:760px) {
        .page { display:block; padding:1.5rem 1rem 3rem; --title:1.2em; }
        .heatmap,.legend,.activity h2 { display:none; }
        .activity { margin:1rem 0; }
        .stats { justify-content:start; gap:2rem; }
        .stats div { flex-direction:row-reverse; align-items:baseline; gap:.3rem; }
        .stats dd { font-size:1.2em; }
        .filters { display:flex; flex-wrap:wrap; padding-top:.8rem; }
        .filters a { gap:.45rem; padding:.55rem .65rem; }
        .toolbar { margin:1.2rem 0 .65rem; }
        .card { padding:1rem; }
        .cover { aspect-ratio:2; }
    }
    @media (forced-colors:active) { .dots i,.scale i { forced-color-adjust:none; } .filters a[aria-current] { text-decoration:underline; } }
`;
}

function renderAvatar(name: string, image: unknown): string {
    const emoji = typeof image === "string" ? lutraAvatar(image) : null;
    if (emoji) return `<span class="avatar emoji" aria-hidden="true">${emoji}</span>`;
    const initial = escapeHtml((Array.from(name)[0] || "").toUpperCase());
    const photo = typeof image === "string" && image.startsWith("https://")
        ? `<img src="${escapeHtml(image)}" alt="" width="56" height="56" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
    return `<span class="avatar" aria-hidden="true">${initial}${photo}</span>`;
}

export function publicPageHeading(profile: any, language: Language): string {
    const author = String(profile.name || "").trim();
    const customTitle = String(profile.page_title || "").trim();
    const isDefaultTitle = !customTitle || customTitle === translate("en", "public.myNotes") || customTitle === translate("zh", "public.myNotes");
    return author && isDefaultTitle ? author : customTitle || translate(language, "public.myNotes");
}

/** The lines shown on an author page's preview image. */
export function publicPageSummary(profile: any, notes: any[], language: Language): string[] {
    const bio = String(profile.page_description || "").trim();
    return [...(bio ? [bio] : []), ...notes.slice(0, 6).map((note) => publicDisplayTitle(publicNoteTitle(note), language))];
}

export function renderPublicPage(profile: any, notes: any[], baseUrl: string, language: Language = "en", mediaBaseUrl = "", requestedPage = 1, now = new Date(), { kind, q } = { kind: "all", q: "" }): string {
    const author = String(profile.name || "").trim();
    const heading = publicPageHeading(profile, language);
    const ogImage = profile.user_id ? escapeHtml(`${mediaBaseUrl.replace(/\/$/, "")}/api/public/${profile.user_id}/og-image.png`) : "";
    const title = escapeHtml(heading);
    const byline = author && author !== heading ? `<p class="author">${escapeHtml(author)}</p>` : "";
    const description = escapeHtml(profile.page_description || "");
    const font = profile.font || "serif";
    const colorMode = profile.color_mode === "dark" ? "dark" : "light";
    const locale = languageLocales[language];

    const entries = notes.map((note: any) => {
        const lines = note.kind === "artifact" ? [] : getEntityBlockTexts(note.content);
        return { note, lines, at: Number(note.published_at) || 0, words: countWords(lines.join("\n")) };
    });
    const label = (key: "all" | "note" | "artifact" | "search" | "empty" | "reset") => escapeHtml(translate(language, `public.feed.${key}`));
    const types = ["all", "note", "artifact"] as const;
    const active = types.find(type => type === kind) ?? "all";
    const link = (type: string, query = q) => {
        const params = new URLSearchParams();
        if (type !== "all") params.set("kind", type);
        if (query) params.set("q", query);
        return baseUrl + (params.size ? "?" + params : "");
    };
    const query = q.toLowerCase();
    const matches = entries.filter(({ note }) => !query || publicDisplayTitle(publicNoteTitle(note), language).toLowerCase().includes(query));
    const lists = { all: matches, note: matches.filter(({ note }) => note.kind !== "artifact"), artifact: matches.filter(({ note }) => note.kind === "artifact") };
    const navigation = types.map(type => `<a href="${escapeHtml(link(type))}"${type === active ? ' aria-current="page"' : ""}><span>${label(type)}</span><small>${lists[type].length}</small></a>`).join("");
    const pages = Math.max(1, Math.ceil(lists[active].length / PUBLIC_PAGE_SIZE));
    const page = Math.min(Math.max(1, Math.trunc(requestedPage) || 1), pages);
    const cards = lists[active].slice((page - 1) * PUBLIC_PAGE_SIZE, page * PUBLIC_PAGE_SIZE).map(({ note, lines, at }) => {
        const noteTitle = escapeHtml(publicDisplayTitle(publicNoteTitle(note), language));
        let budget = 320;
        const preview: string[] = [];
        for (const line of lines.slice(0, 12)) {
            if (budget <= 0) break;
            const text = line.slice(0, budget);
            budget -= text.length;
            const strong = line.length <= 14 && !/[，。！？,;:.、：]$/.test(line);
            preview.push(`<p${strong ? ' class="strong"' : ""}>${escapeHtml(text)}</p>`);
        }
        const date = at ? new Date(at * 1000) : null;
        const time = date ? `<time datetime="${date.toISOString()}" title="${escapeHtml(formatDate(at, language))}">${escapeHtml(date.toLocaleDateString(locale, { month: "short", day: "numeric", ...(date.getFullYear() !== now.getFullYear() && { year: "numeric" }) }))}</time>` : "";
        return `<li><article class="card">
            <footer>${time}<span class="folder">${note.kind === "artifact" ? label("artifact") : escapeHtml(note.folder_name || label("note"))}</span></footer>
            <h2><a class="card-link" href="${escapeHtml(baseUrl)}/${escapeHtml(String(note.id))}"><span>${noteTitle}</span></a></h2>
            ${preview.length ? `<div class="preview">${preview.join("")}</div>` : ""}
            ${note.kind === "artifact" && note.content?.length < 100000 ? renderArtifactCover(note.content, noteTitle) : ""}
        </article></li>`;
    }).join("\n");

    return `<!DOCTYPE html>
<html lang="${locale}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="${colorMode}">
    <title>${title}</title>
    <meta name="description" content="${description}">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta property="og:type" content="profile">
    <meta property="og:url" content="${escapeHtml(baseUrl)}">
    ${ogImage ? `<meta property="og:image" content="${ogImage}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:image" content="${ogImage}">` : ""}
    <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
    <link rel="alternate" type="application/rss+xml" title="${title}" href="${baseUrl}/rss">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    ${fontLinks(font)}
    <style>${indexStyles(font, colorMode)}</style>
</head>
<body>
    <main class="page">
        <aside>
        <header class="masthead">
            ${author ? renderAvatar(author, profile.image) : ""}
            <div>
                <h1>${title}</h1>
                ${byline}
                ${description ? `<p class="bio">${description}</p>` : ""}
            </div>
        </header>
        ${entries.length ? renderActivity(entries, language, now) : ""}
        <nav class="filters">${navigation}</nav>
        </aside>
        <section class="feed">
        <div class="toolbar"><h2>${label(active)}</h2><form role="search" action="${escapeHtml(baseUrl)}">
            ${active === "all" ? "" : `<input type="hidden" name="kind" value="${active}">`}
            <button aria-label="${label("search")}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg></button>
            <input type="search" name="q" maxlength="100" aria-label="${label("search")}" placeholder="${label("search")}" value="${escapeHtml(q)}">
        </form></div>
        ${cards ? `<ul class="grid">${cards}</ul>` : `<p class="empty">${entries.length ? `${label("empty")} <a href="${escapeHtml(baseUrl)}">${label("reset")}</a>` : escapeHtml(translate(language, "public.noPublishedNotes"))}</p>`}
        ${renderPager(link(active), page, pages, language)}
        </section>
    </main>
</body>
</html>`;
}

function renderArtifactCover(content: string, escapedTitle: string) {
    const source = artifactSource(content);
    if (source === null) return "";
    const fragment = parseFragment(source);
    const pending: DefaultTreeAdapterMap["parentNode"][] = [fragment];
    while (pending.length) {
        const parent = pending.pop()!;
        parent.childNodes = parent.childNodes.filter(node => {
            if (!("tagName" in node)) return true;
            if (blockedElements.includes(node.tagName)) return false;
            node.attrs = node.attrs.filter(attr => !blockedAttributes.includes(attr.name) && !attr.name.startsWith("on"));
            pending.push(node);
            return true;
        });
    }
    const document = staticDocument(serialize(fragment));
    return `<div class="cover" inert aria-hidden="true"><iframe loading="lazy" title="${escapedTitle}" sandbox="" referrerpolicy="no-referrer" srcdoc="${escapeHtml(document)}"></iframe></div>`;
}

export function renderPublicNote(profile: any, note: any, baseUrl: string, language: Language = "en", mediaBaseUrl = ""): string {
    const pageTitle = escapeHtml(publicPageHeading(profile, language));
    const noteTitle = escapeHtml(publicDisplayTitle(publicNoteTitle(note), language));
    const date = note.published_at ? formatDate(note.published_at, language) : "";
    const artifact = note.kind === "artifact";
    const file = artifact ? readArtifact(note.content) : null;
    const html = artifact ? file ? `<div class="work-view"><iframe title="${noteTitle}" sandbox="${artifactSandbox}" referrerpolicy="no-referrer" srcdoc="${escapeHtml(artifactDocument(file, baseUrl, language))}"></iframe></div>
        <script type="application/json" id="artifact-file">${JSON.stringify(file).replaceAll("<", "\\u003c")}</script>
        <script defer src="/lutra-runtime/public.js"></script>` : "" : tiptapToHtml(note.content, profile.user_id || "", mediaBaseUrl);
    const font = profile.font || "serif";
    const colorMode = profile.color_mode || "light";

    const excerpt = artifact ? noteTitle : extractExcerpt(note.content);
    const ogImage = profile.user_id && note.id
        ? escapeHtml(`${mediaBaseUrl.replace(/\/$/, "")}/api/public/${profile.user_id}/notes/${note.id}/og-image.png`) : "";

    return `<!DOCTYPE html>
<html lang="${languageLocales[language]}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${noteTitle} — ${pageTitle}</title>
    <meta name="description" content="${excerpt}">
    <meta property="og:title" content="${noteTitle}">
    <meta property="og:description" content="${excerpt}">
    <meta property="og:type" content="article">
    <meta property="og:url" content="${escapeHtml(`${baseUrl}/${note.id}`)}">
    ${ogImage ? `<meta property="og:image" content="${ogImage}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta name="twitter:image" content="${ogImage}">` : ""}
    <meta name="twitter:card" content="${ogImage ? "summary_large_image" : "summary"}">
    <meta name="twitter:title" content="${noteTitle}">
    <meta name="twitter:description" content="${excerpt}">
    <link rel="alternate" type="application/rss+xml" title="${pageTitle}" href="${baseUrl}/rss">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    ${fontLinks(font)}
    <style>${buildStyles(font, colorMode)}</style>
    ${artifact ? '<link rel="stylesheet" href="/lutra-runtime/public.css">' : ""}
</head>
<body>
    ${artifact ? `<main class="work">
        <nav><a href="${escapeHtml(baseUrl)}" class="back">&larr; ${pageTitle}</a><strong>${noteTitle}</strong></nav>
        ${html}
    </main>` : `<div class="container">
        <a href="${escapeHtml(baseUrl)}" class="back">&larr; ${pageTitle}</a>
        <article style="margin-top: 2rem;">
            ${date ? `<div class="date">${date}</div>` : ""}
            <h2>${noteTitle}</h2>
            <div class="content">${html}</div>
        </article>
    </div>`}
</body>
</html>`;
}

/** Shown when a public link no longer leads anywhere, such as after unpublishing. */
export function renderUnavailablePage(language: Language = "en", author?: { profile: any; baseUrl: string }): string {
    const t = (key: "title" | "body" | "author" | "home") => escapeHtml(translate(language, `public.unavailable.${key}`));
    const mode = author ? (author.profile.color_mode === "dark" ? "dark" : "light") : null;
    const scheme = mode ?? "light dark";
    const tokens = (name: keyof typeof THEMES) => {
        const c = THEMES[name];
        return `--paper:${c.paper};--ink:${c.ink};--muted:${c.muted};--line:${c.border};--card:${c.card};--soft:${c.codeBg};`;
    };
    const colors = mode ? tokens(mode) : `${tokens("light")} @media (prefers-color-scheme: dark) { ${tokens("dark")} }`;
    const action = author
        ? `<a class="btn primary" href="${escapeHtml(author.baseUrl)}">${t("author")}</a><a class="btn" href="/">${t("home")}</a>`
        : `<a class="btn primary" href="/">${t("home")}</a>`;

    return `<!DOCTYPE html>
<html lang="${languageLocales[language]}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="${scheme}">
    <meta name="robots" content="noindex">
    <title>${t("title")} — Lutra</title>
    <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
    <style>
    :root { color-scheme: ${scheme}; ${colors} }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; background: var(--paper); color: var(--ink);
        font: 14px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
        -webkit-font-smoothing: antialiased; }
    body::before { content: ""; position: fixed; inset: 0; pointer-events: none;
        background-image: radial-gradient(color-mix(in srgb, var(--ink) 10%, transparent) 1px, transparent 1px); background-size: 18px 18px;
        -webkit-mask-image: radial-gradient(ellipse 46% 42% at 50% 46%, #000 10%, transparent 75%);
        mask-image: radial-gradient(ellipse 46% 42% at 50% 46%, #000 10%, transparent 75%); }
    header { position: relative; padding: 18px 22px; }
    .brand { display: inline-flex; align-items: center; gap: 8px; color: var(--ink); text-decoration: none; font-weight: 600; font-size: 14px; }
    .brand span { width: 20px; height: 20px; background: currentColor; -webkit-mask: url(/logo.svg) center / contain no-repeat; mask: url(/logo.svg) center / contain no-repeat; }
    main { position: relative; flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px 24px 96px; text-align: center; }
    .art { position: relative; width: 92px; height: 108px; margin-bottom: 28px; }
    .sheet { position: absolute; inset: 0; border-radius: 10px; background: var(--card);
        box-shadow: 0 0 0 1px color-mix(in srgb, var(--ink) 9%, transparent), 0 1px 2px rgb(0 0 0 / .06), 0 12px 28px -12px rgb(0 0 0 / .22); }
    .sheet.back { transform: translate(12px, 4px) rotate(7deg); opacity: .7; }
    .sheet.front { padding: 16px 14px; display: flex; flex-direction: column; gap: 8px; transform: rotate(-3deg); }
    .sheet i { display: block; height: 5px; border-radius: 3px; background: color-mix(in srgb, var(--ink) 10%, transparent); }
    .sheet i:first-child { width: 58%; height: 7px; margin-bottom: 4px; background: color-mix(in srgb, var(--ink) 18%, transparent); }
    .badge { position: absolute; right: -14px; bottom: -10px; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center;
        background: var(--ink); color: var(--paper); box-shadow: 0 0 0 4px var(--paper); }
    h1 { font-size: 20px; line-height: 1.35; font-weight: 600; letter-spacing: -0.01em; text-wrap: balance; }
    p { max-width: 22rem; margin-top: 8px; color: var(--muted); text-wrap: pretty; }
    .actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 22px; }
    .btn { display: inline-flex; align-items: center; justify-content: center; min-height: 34px; padding: 0 14px; border-radius: 8px;
        font-size: 13px; font-weight: 500; text-decoration: none; color: var(--ink); background: var(--card);
        box-shadow: 0 0 0 1px color-mix(in srgb, var(--ink) 12%, transparent), 0 1px 2px rgb(0 0 0 / .06);
        transition: background-color 120ms ease, opacity 120ms ease, scale 140ms cubic-bezier(.2, .8, .2, 1); }
    .btn.primary { background: var(--ink); color: var(--paper); box-shadow: 0 1px 2px rgb(0 0 0 / .18); }
    .btn:active { scale: .97; }
    @media (hover: hover) { .btn:hover { background: var(--soft); } .btn.primary:hover { background: var(--ink); opacity: .88; } }
    @media (pointer: coarse) { .btn { min-height: 42px; } }
    a:focus-visible { outline: 2px solid var(--ink); outline-offset: 3px; border-radius: 8px; }
    @media (prefers-reduced-motion: no-preference) {
        main > * { animation: rise 360ms cubic-bezier(.2, .8, .2, 1) both; }
        main > :nth-child(2) { animation-delay: 40ms; } main > :nth-child(3) { animation-delay: 70ms; } main > :nth-child(4) { animation-delay: 100ms; }
        @keyframes rise { from { opacity: 0; transform: translateY(6px); } }
    }
    @media (forced-colors: active) { .btn, .sheet, .badge { border: 1px solid CanvasText; } .badge { color: CanvasText; } }
    </style>
</head>
<body>
    <header><a class="brand" href="/"><span aria-hidden="true"></span>Lutra</a></header>
    <main>
        <div class="art" aria-hidden="true">
            <div class="sheet back"></div>
            <div class="sheet front"><i></i><i></i><i style="width:86%"></i><i style="width:94%"></i><i style="width:62%"></i></div>
            <div class="badge"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17H7A5 5 0 0 1 7 7"/><path d="M15 7h2a5 5 0 0 1 4 8"/><path d="M8 12h4"/><path d="m2 2 20 20"/></svg></div>
        </div>
        <h1>${t("title")}</h1>
        <p>${t("body")}</p>
        <div class="actions">${action}</div>
    </main>
</body>
</html>`;
}
