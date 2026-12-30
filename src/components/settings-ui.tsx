import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Group({ label, action, children }: { label?: string; action?: ReactNode; children: ReactNode }) {
    return (
        <section>
            {(label || action) && (
                <div className="flex min-h-7 items-center justify-between gap-3 border-b border-[var(--color-border-warm)] pb-1.5">
                    {label && <h3 className="text-xs font-medium text-[var(--color-ink-muted)]">{label}</h3>}
                    {action}
                </div>
            )}
            {children}
        </section>
    );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
    return (
        <div className={cn("divide-y divide-[var(--color-border-warm)]/70", className)}>
            {children}
        </div>
    );
}

export function Row({
    icon,
    iconClassName = "",
    title,
    description,
    trailing,
    className = "",
}: {
    icon?: ReactNode;
    iconClassName?: string;
    title?: ReactNode;
    description?: ReactNode;
    trailing?: ReactNode;
    className?: string;
}) {
    return (
        <div className={cn("flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2 py-2.5", className)}>
            <div className="flex min-w-[10rem] flex-1 items-center gap-2.5">
                {icon && (
                    <span aria-hidden className={cn("inline-flex shrink-0 text-[var(--color-ink-muted)] [&>svg]:size-[15px]", iconClassName)}>
                        {icon}
                    </span>
                )}
                <div className="min-w-0 flex-1">
                    {title && (
                        <div className="text-[13px] font-medium leading-snug text-[var(--color-ink)]">{title}</div>
                    )}
                    {description && (
                        <div className={cn("text-xs leading-normal text-pretty text-[var(--color-ink-muted)]", title && "mt-0.5")}>{description}</div>
                    )}
                </div>
            </div>
            {trailing && <div className="ml-auto max-w-full shrink-0">{trailing}</div>}
        </div>
    );
}

export function SecondaryButton({
    children,
    onClick,
    disabled,
}: {
    children: ReactNode;
    onClick: () => void;
    disabled?: boolean;
}) {
    return (
        <button type="button" onClick={onClick} disabled={disabled} className="ui-btn ui-btn-sm ui-btn-secondary">
            {children}
        </button>
    );
}
