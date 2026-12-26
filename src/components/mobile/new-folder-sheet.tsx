import { useT } from "@/i18n";
import { motion } from "motion/react";
import { backdrop, sheet } from "@/lib/motion";
import { FolderCreateForm } from "@/components/folder-create-form";

export function NewFolderSheet({ onClose }: { onClose: () => void }) {
    const t = useT();

    return (
        <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true">
            <motion.div className="absolute inset-0 bg-black/40" variants={backdrop} initial="hidden" animate="show" onClick={onClose} />
            <motion.div
                variants={sheet}
                initial="hidden"
                animate="show"
                className="relative z-10 max-h-[90vh] overflow-y-auto bg-[var(--color-card)] rounded-t-3xl border-t border-[var(--color-border-warm)] px-5 pt-3 pb-6"
                style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 20px)" }}
            >
                <div className="mx-auto mb-4 h-1 w-9 rounded-full bg-[var(--color-border-warm)]" />
                <h2 className="font-serif text-2xl text-[var(--color-ink)] mb-4">{t("sidebar.newFolder")}</h2>

                <FolderCreateForm onClose={onClose} />
            </motion.div>
        </div>
    );
}
