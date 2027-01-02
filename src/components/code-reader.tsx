import { useState } from "react";
import { X } from "lucide-react";
import { useT } from "@/i18n";
import { Dialog } from "./dialog";
import { codeLanguageId } from "./code-block";
import { isImeComposing } from "@/lib/hotkeys";

export function CodeLanguagePicker({ trigger, onClose }: { trigger: HTMLElement; onClose: () => void }) {
    const t = useT();
    const [query, setQuery] = useState("");
    const select = trigger.parentElement?.querySelector("select");
    const match = codeLanguageId(query);
    const options = Array.from(select?.options ?? []).filter(option => option.value === match || option.text.toLowerCase().includes(query.trim().toLowerCase()));
    function choose(value: string) {
        if (select?.isConnected && !select.disabled && value !== select.value) {
            select.value = value;
            select.dispatchEvent(new Event("change"));
        }
        onClose();
    }
    return (
        <Dialog open title={t("editor.codeLanguage")} onClose={onClose} panelClassName="w-full max-w-xs">
            <div className="ui-dialog-head">
                <span className="flex-1">{t("editor.codeLanguage")}</span>
                <button className="ui-icon-btn" onClick={onClose} aria-label={t("common.close")}><X size={16} /></button>
            </div>
            <div className="p-2">
                <input autoFocus className="ui-input w-full" type="search" value={query} aria-label={t("editor.codeLanguage")}
                    onChange={e => setQuery(e.target.value)} onKeyDown={e => {
                        if (!isImeComposing(e) && e.key === "Enter" && options[0]) choose(match ?? options[0].value);
                    }} />
                <div className="mt-2 h-64 max-h-[45dvh] overflow-y-auto">
                    {options.map(option => <button key={option.value} className="ui-menu-item" onClick={() => choose(option.value)}>
                        <span className="flex-1 text-left">{option.text}</span>{option.selected && "✓"}
                    </button>)}
                    {!options.length && <p className="p-3 text-sm">{t("editor.noResults")}</p>}
                </div>
            </div>
        </Dialog>
    );
}

export function CodeReader({ source, trigger, onClose }: { source: string; trigger: HTMLElement; onClose: () => void }) {
    const t = useT();
    const [numbers, setNumbers] = useState(false);
    const [wrap, setWrap] = useState(true);
    return (
        <Dialog open title={t("editor.code")} onClose={onClose} onCloseAutoFocus={() => trigger.focus({ preventScroll: true })}
            panelClassName="flex h-[92dvh] w-full max-w-6xl flex-col overflow-hidden">
            <div className="ui-dialog-head">
                <span className="flex-1">{t("editor.code")}</span>
                <button className="ui-btn ui-btn-sm ui-btn-ghost ui-btn-toggle" aria-pressed={numbers} onClick={() => setNumbers(!numbers)}>{t("editor.codeNumbers")}</button>
                <button className="ui-btn ui-btn-sm ui-btn-ghost ui-btn-toggle" aria-pressed={wrap} onClick={() => setWrap(!wrap)}>{t("editor.codeWrap")}</button>
                <button className="ui-icon-btn" aria-label={t("common.close")} onClick={onClose}><X size={16} /></button>
            </div>
            <pre className="kern-code-reader" data-wrap={wrap} tabIndex={0}>{numbers ? source.split("\n").map((line, i) => (
                <span key={i} data-line={i + 1}>{line}</span>
            )) : source}</pre>
        </Dialog>
    );
}
