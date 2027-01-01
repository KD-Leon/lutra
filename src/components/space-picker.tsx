import { useState } from "react";
import { useNavigate } from "react-router";
import { useCollaboration } from "@/context/collaboration-context";
import { Check, Layers, LockKeyhole, Plus, Share2, X } from "lucide-react";
import { useFolders } from "@/context/folders-context";
import { useT } from "@/i18n";
import type { Folder } from "@/lib/adapter";
import { Dialog } from "./dialog";
import { useNotesActions } from "@/context/notes-context";
import type { ContextMenuItem } from "./context-menu";

export function useSpaceMoves() {
    const { spaces, allFolders } = useFolders();
    const { moveNoteToFolder } = useNotesActions();
    const t = useT();
    return (id: string, folderId?: string | null): ContextMenuItem[] => {
        const folder = allFolders.find(item => item.id === folderId);
        const current = folder?.is_space ? folder.id : folder?.space_id;
        return [null, ...spaces].filter(target => target?.id !== (current ?? undefined)).map(target => {
            const name = target?.name ?? t("sidebar.workspace");
            return {
                type: "action", icon: <Layers size={14} />, label: t("sidebar.moveSpace", { name }),
                onSelect: () => {
                    if (window.confirm(t("sidebar.confirmSpace", { name }))) moveNoteToFolder(id, target?.id ?? null);
                },
            };
        });
    };
}

export function SpacePicker({ close, onChoose, share }: { close: () => void; onChoose: () => void; share: (space: Folder) => void }) {
    const t = useT();
    const { spaces, space, createSpace, switchSpace } = useFolders();
    const { folders: received } = useCollaboration();
    const navigate = useNavigate();
    const [name, setName] = useState("");
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    function choose(id: string | null) {
        switchSpace(id);
        close();
        onChoose();
    }
    async function create() {
        if (busy || !name.trim()) return;
        setBusy(true);
        setFailed(false);
        try { choose((await createSpace(name.trim())).id); }
        catch { setFailed(true); setBusy(false); }
    }
    return <Dialog open onClose={() => !busy && close()} title={t("sidebar.spaces")} panelClassName="w-full max-w-sm p-3">
        <div className="flex items-center justify-between px-2 pb-2">
            <h2 className="text-sm font-semibold">{t("sidebar.spaces")}</h2>
            <button className="ui-icon-btn" disabled={busy} aria-label={t("common.close")} onClick={close}><X size={16} /></button>
        </div>
        <div className="max-h-[45dvh] overflow-auto">
            {[null, ...spaces].map(item => <div className="flex items-center gap-1" key={item?.id ?? "personal"}>
                <button className="ui-menu-item min-w-0 flex-1" disabled={busy} onClick={() => choose(item?.id ?? null)}>
                    {item ? <Layers size={16} /> : <LockKeyhole size={16} />}
                    <span className="flex-1 truncate text-left">{item?.name ?? t("sidebar.workspace")}</span>
                    {space?.id === item?.id && <Check size={14} />}
                </button>
                {item && <button className="ui-btn ui-btn-ghost ui-btn-sm" disabled={busy} onClick={() => { close(); share(item); }}>
                    <Share2 size={13} />{t("collab.shareFolder")}
                </button>}
</div>)}
            {received.length > 0 && <p className="px-2 py-2 text-xs text-[var(--color-ink-muted)]">{t("sidebar.sharedWithMe")}</p>}
            {received.map(item => <button key={item.owner_id + ":" + item.id} className="ui-menu-item" disabled={busy} onClick={() => {
                close();
                navigate("/shared-with-me?folder=" + encodeURIComponent(item.owner_id + ":" + item.id));
            }}>
                <Layers size={16} /><span className="min-w-0 flex-1 truncate text-left">{item.name}</span>
                <span className="max-w-32 truncate text-xs text-[var(--color-ink-muted)]">{item.owner_name}</span>
            </button>)}
        </div>
        <p className="px-2 py-3 text-xs text-[var(--color-ink-muted)]">{t("sidebar.personalHint")}</p>
        <form className="flex gap-2 border-t border-line pt-3" onSubmit={event => { event.preventDefault(); void create(); }}>
            <input className="ui-input min-w-0 flex-1" value={name} disabled={busy} maxLength={100} aria-label={t("sidebar.spaceName")} placeholder={t("sidebar.spaceName")} onChange={event => setName(event.target.value)} />
            <button className="ui-btn ui-btn-primary" disabled={!name.trim() || busy}><Plus size={14} />{t("sidebar.newSpace")}</button>
        </form>
        {failed && <p role="alert">{t("sidebar.failedAction")}</p>}
    </Dialog>;
}
