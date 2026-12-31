import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useNotes } from "@/context/notes-context";
import { useT } from "@/i18n";
import { Dialog } from "./dialog";

export function TemplateMenu({ folder }: { folder?: string }) {
    const t = useT();
    const navigate = useNavigate();
    const { saveNote } = useNotes();
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    async function create(title: string, sections: string[]) {
        setBusy(true);
        try {
            const { markdownToNoteContent } = await import("@/lib/markdown-note");
            const id = crypto.randomUUID();
            const body = sections.map(section => "## " + section).join("\n\n");
            await saveNote(id, title, markdownToNoteContent(title, body), folder ?? null);
            navigate("/note/" + id);
        } catch { toast.error(t("sidebar.failedAction")); }
        finally { setBusy(false); }
    }
    return <>
        <button className="ui-btn" onClick={() => setOpen(true)}>{t("sidebar.templates")}</button>
        {open && <Dialog open title={t("sidebar.templates")} onClose={() => !busy && setOpen(false)} panelClassName="w-full max-w-md p-4">
            <h2 className="ui-page-title mb-3">{t("sidebar.templates")}</h2>
            {(["meeting", "project", "weekly"] as const).map(key => {
                const title = t(`sidebar.${key}`);
                const sections = t(`sidebar.${key}Body`).split("|");
                return <button key={key} className="ui-btn w-full justify-between" disabled={busy} onClick={() => create(title, sections)}>
                    {title}<span className="truncate text-xs">{sections.join(" · ")}</span>
                </button>;
            })}
            <button className="ui-btn mt-3" disabled={busy} onClick={() => setOpen(false)}>{t("common.close")}</button>
        </Dialog>}
    </>;
}
