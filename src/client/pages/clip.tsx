import { useState } from "react";
import { useNavigate } from "react-router";
import { useNotes } from "@/context/notes-context";
import { useT } from "@/i18n";

function readClip() {
    const params = new URLSearchParams(window.location.hash.slice(1));
    try {
        const url = new URL(params.get("url") ?? "");
        if (!["https:", "http:"].includes(url.protocol) || url.href.length > 4096) return null;
        return { href: url.origin + url.pathname, title: params.get("title")?.trim().slice(0, 500) || url.hostname, text: params.get("text")?.slice(0, 16000) ?? "" };
    } catch { return null; }
}

export function ClipPage() {
    const [clip] = useState(readClip);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const { saveNote } = useNotes();
    const navigate = useNavigate();
    const t = useT();
    async function save() {
        if (!clip || busy) return;
        setBusy(true);
        try {
            const { clippingContent } = await import("@/lib/markdown-note");
            const id = crypto.randomUUID();
            await saveNote(id, clip.title, clippingContent(clip.text, clip.href), null);
            navigate("/note/" + id, { replace: true });
        } catch { setFailed(true); setBusy(false); }
    }
    return <main className="mx-auto w-full max-w-2xl space-y-4 overflow-auto p-6">
        <h1 className="ui-page-title">{t("sidebar.clip")}</h1>
        {clip && <article className="space-y-3 break-words">
            <h2 className="font-semibold">{clip.title}</h2><p className="text-sm">{clip.href}</p>
            <p className="max-h-[50dvh] overflow-auto whitespace-pre-wrap">{clip.text}</p>
        </article>}
        {(!clip || failed) && <p role="alert">{t("sidebar.failedAction")}</p>}
        <button className="ui-btn" disabled={busy} onClick={() => navigate("/", { replace: true })}>{t("common.cancel")}</button>
        {clip && <button className="ui-btn ui-btn-primary" disabled={busy} onClick={save}>{t("common.save")}</button>}
    </main>;
}
