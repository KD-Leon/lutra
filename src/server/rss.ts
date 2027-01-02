import { publicDisplayTitle, publicNoteTitle, publicPageHeading } from "./public-page";
import { renderContentHtml, resolvePublicImageSrc } from "../lib/content-html";
import { languageLocales, type Language } from "../i18n/translate";

function escapeXml(str: string): string {
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function toRfc822(timestamp: number): string {
    return new Date(timestamp * 1000).toUTCString();
}

export function renderRSS(profile: any, notes: any[], baseUrl: string, language: Language = "en", mediaBaseUrl = ""): string {
    const title = escapeXml(publicPageHeading(profile, language));
    const description = escapeXml(profile.page_description || "");

    const items = notes.map((note: any) => {
        const noteTitle = escapeXml(publicDisplayTitle(publicNoteTitle(note), language));
        const html = note.kind === "artifact" ? noteTitle : renderContentHtml(note.content, { transformImageSrc: (src) => resolvePublicImageSrc(src, profile.user_id || "", mediaBaseUrl) })
            .replace(/var\(--note-[a-z-]+, (#[0-9a-f]+)\)/g, "$1");
        const pubDate = note.published_at ? toRfc822(note.published_at) : "";
        return `    <item>
      <title>${noteTitle}</title>
      <link>${baseUrl}/${escapeXml(String(note.id))}</link>
      <guid isPermaLink="true">${baseUrl}/${escapeXml(String(note.id))}</guid>
      ${pubDate ? `<pubDate>${pubDate}</pubDate>` : ""}
      <description><![CDATA[${html}]]></description>
    </item>`;
    }).join("\n");

    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${title}</title>
    <link>${baseUrl}</link>
    <description>${description}</description>
    <language>${languageLocales[language]}</language>
    <atom:link href="${baseUrl}/rss" rel="self" type="application/rss+xml"/>
${items}
  </channel>
</rss>`;
}
