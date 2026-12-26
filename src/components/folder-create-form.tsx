import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronRight, X } from "lucide-react";
import { toast } from "sonner";
import { useFolders } from "@/context/folders-context";
import { useT } from "@/i18n";
import { sidePanel } from "@/lib/motion";
import { FolderIcon } from "./folder-icon";

const FolderIconPicker = lazy(() => import("./folder-icon-picker"));

const colors = ["#EF4444", "#F59E0B", "#10B981", "#3B82F6", "#8B5CF6", "#EC4899", "#F97316", "#06B6D4"];

const labelClassName = "block text-xs font-medium text-[var(--color-ink-muted)] mb-1.5";
const inputClassName = "w-full rounded-lg border border-transparent bg-[var(--color-paper)] px-3 py-1.5 text-[13px] leading-5 text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]/80 transition-[background-color,border-color,box-shadow] duration-150 hover:bg-[var(--color-sidebar-active)]/60 focus:bg-[var(--color-card)] focus:border-[var(--color-border-warm)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ink)]/5";

export function FolderCreateForm({ onClose }: { onClose: () => void }) {
    const t = useT();
    const { createFolder } = useFolders();
    const [name, setName] = useState("");
    const [description, setDescription] = useState("");
    const [icon, setIcon] = useState("folder");
    const [iconPickerOpen, setIconPickerOpen] = useState(false);
    const iconButtonRef = useRef<HTMLButtonElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const [panelPosition, setPanelPosition] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
    const [color, setColor] = useState(colors[0]);
    const [busy, setBusy] = useState(false);

    const closeIconPicker = useCallback(() => {
        setIconPickerOpen(false);
        iconButtonRef.current?.focus();
    }, []);

    useLayoutEffect(() => {
        if (!iconPickerOpen) return;
        function updatePosition() {
            const rect = iconButtonRef.current?.getBoundingClientRect();
            if (!rect) return;
            const width = Math.min(288, window.innerWidth - 16);
            const height = Math.min(360, window.innerHeight - 24);
            // Open beside the button on its right; shift inward if the viewport is narrow.
            const left = Math.max(8, Math.min(rect.right + 8, window.innerWidth - width - 8));
            const top = Math.max(8, Math.min(rect.top, window.innerHeight - height - 8));
            setPanelPosition({ left, top, width, height });
        }
        updatePosition();
        window.addEventListener("resize", updatePosition);
        return () => window.removeEventListener("resize", updatePosition);
    }, [iconPickerOpen]);

    useEffect(() => {
        if (iconPickerOpen) panelRef.current?.focus();
    }, [iconPickerOpen]);

    async function submit() {
        if (!name.trim() || busy) return;
        setBusy(true);
        try {
            await createFolder(name.trim(), color, description.trim(), icon);
            onClose();
        } catch {
            toast.error(t("errors.adapter.saveFolder"));
            setBusy(false);
        }
    }

    return (
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }} className="space-y-3">
            <label className="block">
                <span className={labelClassName}>{t("sidebar.folderName")}</span>
                <input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder={t("sidebar.folderName")} className={inputClassName} />
            </label>
            <label className="block">
                <span className={labelClassName}>{t("sidebar.folderDescription")}</span>
                <textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder={t("sidebar.folderDescriptionPlaceholder")} rows={2}
                    className={`${inputClassName} resize-none`} />
            </label>
            <fieldset>
                <legend className={labelClassName}>{t("sidebar.folderIcon")}</legend>
                <button ref={iconButtonRef} type="button" onClick={() => (iconPickerOpen ? closeIconPicker() : setIconPickerOpen(true))} aria-expanded={iconPickerOpen} aria-label={t("sidebar.selectedIcon", { name: icon })}
                    className="group flex w-full items-center gap-2 rounded-lg border border-transparent bg-[var(--color-paper)] px-3 py-1.5 text-[13px] leading-5 text-[var(--color-ink)] transition-colors hover:bg-[var(--color-sidebar-active)]/60">
                    <FolderIcon name={icon} size={16} />
                    <span className="flex-1 truncate text-left">{t("sidebar.chooseIcon")}</span>
                    <ChevronRight size={14} aria-hidden="true" className="text-[var(--color-ink-muted)] transition-transform group-hover:translate-x-0.5" />
                </button>
                {createPortal(
                    <AnimatePresence>
                        {iconPickerOpen && panelPosition && (
                            <div className="fixed inset-0 z-[60]"
                                onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); closeIconPicker(); } }}>
                                <div className="absolute inset-0" onClick={(event) => { event.stopPropagation(); closeIconPicker(); }} />
                                <motion.div ref={panelRef} tabIndex={-1}
                                    variants={sidePanel} initial="hidden" animate="show" exit="exit"
                                    style={{ ...panelPosition, transformOrigin: "left top" }}
                                    className="fixed flex flex-col rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-card)] shadow-[var(--shadow-floating)] outline-none overflow-hidden"
                                    onClick={(event) => event.stopPropagation()}>
                                    <div className="flex items-center justify-between px-3 pt-2 pb-0.5">
                                        <span className="text-xs font-medium text-[var(--color-ink-muted)]">{t("sidebar.folderIcon")}</span>
                                        <button type="button" onClick={closeIconPicker} aria-label={t("common.close")}
                                            className="p-1 -mr-1 rounded-[6px] text-[var(--color-ink-muted)] hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)] transition-colors">
                                            <X size={14} strokeWidth={1.7} />
                                        </button>
                                    </div>
                                    <Suspense fallback={<p className="px-3 py-6 text-sm text-[var(--color-ink-muted)]" role="status">{t("sidebar.iconsLoading")}</p>}>
                                        <FolderIconPicker selected={icon} onSelect={(item) => { setIcon(item); closeIconPicker(); }} />
                                    </Suspense>
                                </motion.div>
                            </div>
                        )}
                    </AnimatePresence>,
                    document.body
                )}
            </fieldset>
            <fieldset>
                <legend className={labelClassName}>{t("sidebar.folderColor")}</legend>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {colors.map((item) => {
                        const active = color === item;
                        return (
                            <button key={item} type="button" onClick={() => setColor(item)} aria-label={t("sidebar.chooseColor", { color: item })} aria-pressed={active}
                                className={`flex h-6 w-6 items-center justify-center rounded-full transition-all duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-ink)] ${active ? "scale-110" : "opacity-85 hover:scale-105 hover:opacity-100"}`}
                                style={{ backgroundColor: item }}>
                                {active && <Check size={12} strokeWidth={3} className="text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.2)]" aria-hidden="true" />}
                            </button>
                        );
                    })}
                </div>
            </fieldset>
            <div className="flex justify-end gap-1.5 pt-1">
                <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-[13px] font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)]">{t("common.cancel")}</button>
                <button type="submit" disabled={!name.trim() || busy}
                    className="rounded-lg bg-[var(--color-ink)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--color-paper)] transition-all hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-[var(--color-sidebar-active)] disabled:text-[var(--color-ink-muted)] disabled:opacity-100">{t("sidebar.create")}</button>
            </div>
        </form>
    );
}
