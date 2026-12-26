// Server-side HTML rendering for public pages — no React, no JS needed for readers

import { DEFAULT_NOTE_TITLE, deriveTitleAndPreview, getEntityBlockTexts, isDefaultNoteTitle } from "../lib/note-preview";
import { renderContentHtml, resolvePublicImageSrc } from "../lib/content-html";
import { languageLocales, translate, type Language } from "../i18n/translate";

// Last line of defense against publishing a stale "Untitled": prefer the stored
// title, but if it's missing/default, derive it from the note content itself.
export function publicNoteTitle(note: { title?: string; content?: string }): string {
    if (!isDefaultNoteTitle(note.title)) return note.title!;
    return deriveTitleAndPreview(note.content).title || note.title || DEFAULT_NOTE_TITLE;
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
    return resolvePublicImageSrc(src, userId, mediaBaseUrl);
}

// Convert note content (BlockNote ProseMirror JSON) to HTML for the public page.
function tiptapToHtml(content: string, skipFirst = false, userId = "", mediaBaseUrl = ""): string {
    return renderContentHtml(content, { skipFirst, transformImageSrc: (src) => publicImageSrc(src, userId, mediaBaseUrl) });
}

function extractExcerpt(content: string, skipFirst = false, maxLen = 160): string {
    try {
        const lines = getEntityBlockTexts(content).slice(skipFirst ? 1 : 0);
        const text = lines.join(" ").replace(/\s+/g, " ").trim();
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
    .content img { max-width: 100%; border-radius: 8px; margin: 1em 0; }
    .content a { color: ${t.accent}; }
    .back { display: inline-block; margin-top: 2rem; color: ${t.muted}; text-decoration: none; font-size: 0.85rem; }
    .back:hover { color: ${t.ink}; }
`;
}

function fontLinks(font: string): string {
    if (font === "sans") return '<link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap" rel="stylesheet">';
    if (font === "serif") return `<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;0,8..60,700;1,8..60,400&display=swap" rel="stylesheet">`;
    return "";
}

export function renderPublicPage(profile: any, notes: any[], baseUrl: string, language: Language = "en", mediaBaseUrl = ""): string {
    const title = escapeHtml(profile.page_title || translate(language, "public.myNotes"));
    const description = escapeHtml(profile.page_description || "");
    const font = profile.font || "serif";
    const colorMode = profile.color_mode || "light";
    const t = THEMES[colorMode as keyof typeof THEMES] || THEMES.light;

    const userId = profile.user_id || "";
    const entries = notes.map((note: any) => {
        const date = note.published_at ? formatDate(note.published_at, language) : "";
        const noteTitle = escapeHtml(publicDisplayTitle(publicNoteTitle(note), language));
        const html = tiptapToHtml(note.content, true, userId, mediaBaseUrl);
        const folderName = note.folder_name ? escapeHtml(note.folder_name) : "";
        return `
            <article>
                <div class="date">${[date, folderName].filter(Boolean).join(" · ")}</div>
                <h2><a href="${baseUrl}/${escapeHtml(String(note.id))}">${noteTitle}</a></h2>
                <div class="content">${html}</div>
            </article>`;
    }).join("\n<hr>\n");

    return `<!DOCTYPE html>
<html lang="${languageLocales[language]}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title>
    <meta name="description" content="${description}">
    <link rel="alternate" type="application/rss+xml" title="${title}" href="${baseUrl}/rss">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    ${fontLinks(font)}
    <style>${buildStyles(font, colorMode)}</style>
</head>
<body>
    <div class="container">
        <header>
            <h1>${title}</h1>
            ${description ? `<p>${description}</p>` : ""}
            <a href="${baseUrl}/rss" class="rss-link">${escapeHtml(translate(language, "public.rssFeed"))}</a>
        </header>
        <hr>
        ${entries || `<p style="color:${t.muted};text-align:center;">${escapeHtml(translate(language, "public.noPublishedNotes"))}</p>`}
    </div>
</body>
</html>`;
}

export function renderPublicNote(profile: any, note: any, baseUrl: string, language: Language = "en", mediaBaseUrl = ""): string {
    const pageTitle = escapeHtml(profile.page_title || translate(language, "public.myNotes"));
    const noteTitle = escapeHtml(publicDisplayTitle(publicNoteTitle(note), language));
    const date = note.published_at ? formatDate(note.published_at, language) : "";
    const html = tiptapToHtml(note.content, true, profile.user_id || "", mediaBaseUrl);
    const font = profile.font || "serif";
    const colorMode = profile.color_mode || "light";

    const excerpt = extractExcerpt(note.content, true);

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
    <meta name="twitter:card" content="summary">
    <meta name="twitter:title" content="${noteTitle}">
    <meta name="twitter:description" content="${excerpt}">
    <link rel="alternate" type="application/rss+xml" title="${pageTitle}" href="${baseUrl}/rss">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    ${fontLinks(font)}
    <style>${buildStyles(font, colorMode)}</style>
</head>
<body>
    <div class="container">
        <a href="${baseUrl}" class="back">&larr; ${pageTitle}</a>
        <article style="margin-top: 2rem;">
            ${date ? `<div class="date">${date}</div>` : ""}
            <h2>${noteTitle}</h2>
            <div class="content">${html}</div>
        </article>
    </div>
</body>
</html>`;
}
