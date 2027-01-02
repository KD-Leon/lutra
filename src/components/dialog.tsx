import type { ReactNode } from "react";
import { Dialog as RadixDialog } from "radix-ui";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { backdrop, dialogPanel } from "@/lib/motion";

/**
 * App-styled modal dialog built on Radix Dialog (focus trap, scroll lock,
 * Escape/outside-click dismissal, ARIA wiring) while preserving Kern's
 * theme tokens and motion variants.
 */
export function Dialog({
    open,
    onClose,
    onCloseAutoFocus,
    panelClassName = "",
    align = "center",
    instant = false,
    variant = "default",
    title,
    children,
}: {
    open: boolean;
    onClose: () => void;
    onCloseAutoFocus?: () => void;
    panelClassName?: string;
    align?: "center" | "top" | "bottom";
    instant?: boolean;
    variant?: "default" | "preview" | "signin";
    title?: string;
    children: ReactNode;
}) {
    const reducedMotion = useReducedMotion();
    return (
        <RadixDialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
            <AnimatePresence>
                {open && (
                    <RadixDialog.Portal forceMount>
                        <RadixDialog.Overlay asChild forceMount>
                            <motion.div
                                key="overlay"
                                className={`fixed inset-0 z-50 overflow-hidden overscroll-contain bg-black/20 dark:bg-black/45 ${variant === "signin" ? "backdrop-blur-sm" : ""}`}
                                variants={instant || reducedMotion ? undefined : backdrop}
                                initial="hidden"
                                animate="show"
                                exit="exit"
                            />
                        </RadixDialog.Overlay>
                        <div
                            className={`fixed inset-0 z-50 flex justify-center px-4 pointer-events-none ${
                                align === "top" ? "items-start pt-[14vh]" : align === "bottom" ? "items-end pb-[max(1rem,env(safe-area-inset-bottom))]" : "items-center"
                            }`}
                        >
                            <RadixDialog.Content asChild forceMount onCloseAutoFocus={onCloseAutoFocus}
                                onOpenAutoFocus={variant === "preview" ? event => {
                                    if (event.target instanceof HTMLElement) {
                                        event.preventDefault();
                                        event.target.focus({ preventScroll: true });
                                    }
                                } : undefined}>
                                <motion.div
                                    key="panel"
                                    className={`pointer-events-auto outline-none ${variant === "preview" ? "overflow-hidden rounded-2xl bg-white" : "bg-[var(--color-card)] border border-line rounded-xl shadow-floating"} ${panelClassName}`}
                                    variants={instant || reducedMotion ? undefined : dialogPanel}
                                    initial="hidden"
                                    animate="show"
                                    exit="exit"
                                >
                                    <RadixDialog.Title className="sr-only">{title || ""}</RadixDialog.Title>
                                    {children}
                                </motion.div>
                            </RadixDialog.Content>
                        </div>
                    </RadixDialog.Portal>
                )}
            </AnimatePresence>
        </RadixDialog.Root>
    );
}
