import { Eye, Lock, MessageSquare, Pencil } from "lucide-react";
import type { Share } from "@/lib/adapter";
import { useT } from "@/i18n";
import { Select } from "./select";

type Mode = Share["permission"];

export function LinkAccess({ mode, disabled, onChange }: { mode: Mode; disabled?: boolean; onChange: (mode: Mode) => void }) {
    const t = useT();
    const Icon = { collab: Lock, view: Eye, comment: MessageSquare, edit: Pencil }[mode];
    return (
        <div className="share-access">
            <span className="share-access-icon"><Icon size={16} aria-hidden /></span>
            <div className="min-w-0 flex-1">
                <Select value={mode} options={[
                    { value: "collab", label: t("share.access.collab"), icon: <Lock size={14} /> },
                    { value: "view", label: t("share.access.view"), icon: <Eye size={14} /> },
                    { value: "comment", label: t("share.access.comment"), icon: <MessageSquare size={14} /> },
                    { value: "edit", label: t("share.access.edit"), icon: <Pencil size={14} /> },
                ]} onChange={onChange}
                    disabled={disabled} ariaLabel={t("share.access.label")} variant="access" />
                <p className="text-xs leading-[1.5] text-[var(--color-ink-muted)] text-pretty">{t(`share.hints.${mode}`)}</p>
            </div>
        </div>
    );
}
