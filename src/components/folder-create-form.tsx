import { lazy, Suspense, useLayoutEffect, useRef, useState } from "react";
import { Dialog as RadixDialog } from "radix-ui";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronRight, X } from "lucide-react";
import { toast } from "sonner";
import { DEFAULT_FOLDER_COLOR, FOLDER_COLORS, useFolders } from "@/context/folders-context";
import { useT } from "@/i18n";
import { sidePanel } from "@/lib/motion";
import type { Folder } from "@/lib/adapter";
import { FolderIcon } from "./folder-icon";

const FolderIconPicker = lazy(() => import("./folder-icon-picker"));

const labelClassName = "ui-label";
const inputClassName = "ui-input";

export function FolderCreateForm({ folder, parentId, onClose }: { folder?: Folder; parentId?: string; onClose: () => void }) {
    const t = useT();
    const { createFolder, editFolder, selectFolder } = useFolders();
    const [touched, setTouched] = useState(false);
    const [name, setName] = useState(folder?.name ?? "");
    const [description, setDescription] = useState(folder?.description ?? "");
    const [icon, setIcon] = useState(folder?.icon || "folder");
    const [iconPickerOpen, setIconPickerOpen] = useState(false);
    const iconButtonRef = useRef<HTMLButtonElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const [panelPosition, setPanelPosition] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
    const [color, setColor] = useState(folder?.color || DEFAULT_FOLDER_COLOR);
    const [busy, setBusy] = useState(false);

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

    async function submit() {
        setTouched(true);
        if (!name.trim() || busy) return;
        setBusy(true);
        try {
            if (folder) {
                const saved = await editFolder(folder.id, { name: name.trim(), color, description: description.trim(), icon });
                if (!saved) return setBusy(false);
            } else {
                await createFolder(name.trim(), color, description.trim(), icon, parentId);
                if (parentId) selectFolder(parentId);
            }
            onClose();
        } catch {
            toast.error(t("errors.adapter.saveFolder"));
            setBusy(false);
        }
    }

    return (
        <form noValidate onSubmit={(event) => { event.preventDefault(); void submit(); }} >
            <div className="space-y-3 p-3.5">
            <label className="block">
                <span className={labelClassName}>{t("sidebar.folderName")}</span>
                <input autoFocus required disabled={busy} value={name} onBlur={() => setTouched(true)}
                    aria-invalid={touched && !name.trim()} aria-label={t("sidebar.folderName")}
                    onChange={(event) => setName(event.target.value)} placeholder={t("sidebar.folderName")} className={inputClassName} />
                {touched && !name.trim() && <span className="ui-field-error" role="alert">{t("sidebar.folderNameRequired")}</span>}
            </label>
            <label className="block">
                <span className={labelClassName}>{t("sidebar.folderDescription")}</span>
                <textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder={t("sidebar.folderDescriptionPlaceholder")} rows={2}
                    className={`${inputClassName} block resize-none field-sizing-content min-h-[52px] max-h-32`} />
            </label>
            <fieldset>
                <legend className={labelClassName}>{t("sidebar.folderIcon")}</legend>
                <button ref={iconButtonRef} type="button" onClick={() => setIconPickerOpen(true)} aria-haspopup="dialog" aria-expanded={iconPickerOpen} aria-label={t("sidebar.selectedIcon", { name: icon })}
                    className="ui-btn ui-btn-secondary ui-btn-field group h-8 w-full justify-start gap-2 px-1.5 font-normal aria-expanded:border-[var(--color-accent)]">
                    <span className="ui-tile size-5 rounded-[5px]" style={{ color, background: `color-mix(in srgb, ${color} 12%, transparent)` }}><FolderIcon name={icon} size={13} /></span>
                    <span className="flex-1 truncate text-left">{t("sidebar.chooseIcon")}</span>
                    <ChevronRight size={14} aria-hidden="true" className="text-[var(--color-ink-muted)] motion-safe:transition-transform group-hover:translate-x-0.5" />
                </button>
                <RadixDialog.Root open={iconPickerOpen} onOpenChange={(open) => { if (!open) setIconPickerOpen(false); }}>
                    <AnimatePresence>
                        {iconPickerOpen && panelPosition && (
                            <RadixDialog.Portal forceMount>
                                <RadixDialog.Overlay asChild forceMount>
                                    <div key="icon-overlay" className="fixed inset-0 z-[60]" />
                                </RadixDialog.Overlay>
                                <RadixDialog.Content asChild forceMount aria-describedby={undefined}
                                    onOpenAutoFocus={(event) => { event.preventDefault(); panelRef.current?.focus(); }}
                                    onCloseAutoFocus={(event) => { event.preventDefault(); iconButtonRef.current?.focus(); }}>
                                    <motion.div key="icon-panel" ref={panelRef}
                                        variants={sidePanel} initial="hidden" animate="show" exit="exit"
                                        style={{ ...panelPosition, transformOrigin: "left top" }}
                                        className="fixed z-[60] flex flex-col overflow-hidden rounded-[10px] border border-line bg-[var(--color-card)] shadow-[var(--shadow-floating)] outline-none">
                                        <div className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--color-border-warm)] pl-3 pr-1">
                                            <RadixDialog.Title className="text-xs font-medium text-[var(--color-ink-muted)]">{t("sidebar.folderIcon")}</RadixDialog.Title>
                                            <button type="button" onClick={() => setIconPickerOpen(false)} aria-label={t("common.close")}
                                                className="ui-icon-btn size-6">
                                                <X size={14} strokeWidth={1.7} />
                                            </button>
                                        </div>
                                        <Suspense fallback={<p className="px-3 py-6 text-center text-xs text-[var(--color-ink-muted)]" role="status">{t("sidebar.iconsLoading")}</p>}>
                                            <FolderIconPicker selected={icon} onSelect={(item) => { setIcon(item); setIconPickerOpen(false); }} />
                                        </Suspense>
                                    </motion.div>
                                </RadixDialog.Content>
                            </RadixDialog.Portal>
                        )}
                    </AnimatePresence>
                </RadixDialog.Root>
            </fieldset>
            <fieldset>
                <legend className={labelClassName}>{t("sidebar.folderColor")}</legend>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {FOLDER_COLORS.map((item) => {
                        const active = color === item;
                        return (
                            <button key={item} type="button" onClick={() => setColor(item)} aria-label={item === DEFAULT_FOLDER_COLOR ? t("sidebar.defaultColor") : t("sidebar.chooseColor", { color: item })} aria-pressed={active}
                                className={`flex size-6 items-center justify-center rounded-full transition-[scale,box-shadow] duration-150 focus-visible:outline-offset-4 motion-safe:active:scale-90 ${active ? "" : "motion-safe:hover:scale-110"}`}
                                style={{ backgroundColor: item, boxShadow: active ? `0 0 0 2px var(--color-card), 0 0 0 3.5px ${item}` : "inset 0 0 0 1px rgba(0,0,0,0.1)" }}>
                                {active && <Check size={12} strokeWidth={3} className="text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.2)]" aria-hidden="true" />}
                            </button>
                        );
                    })}
                </div>
            </fieldset>
            </div>
            <div className="ui-dialog-foot">
                <button type="button" onClick={onClose} className="ui-btn ui-btn-ghost">{t("common.cancel")}</button>
                <button type="submit" disabled={busy}
                    className="ui-btn ui-btn-primary">{t(folder ? "common.save" : "sidebar.create")}</button>
            </div>
        </form>
    );
}
