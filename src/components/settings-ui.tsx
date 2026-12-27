import type { ReactNode } from "react";

export function Group({ label, children }: { label: string; children: ReactNode }) {
    return (
        <section className="space-y-2">
            <h2 className="px-2 text-[12px] font-medium text-[var(--color-ink-muted)]">{label}</h2>
            {children}
        </section>
    );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
    return (
        <div
            className={`overflow-hidden rounded-2xl border border-[var(--color-border-warm)]/60 bg-[var(--color-card)] shadow-hairline ${className}`}
        >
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
        <div className={`flex items-center gap-3 px-4 py-3.5 sm:px-5 ${className}`}>
            <div className="flex min-w-0 flex-1 items-center gap-3">
                {icon && (
                    <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--color-paper)] text-[var(--color-ink-muted)] ${iconClassName}`}
                    >
                        {icon}
                    </span>
                )}
                <div className="min-w-0 flex-1">
                    {title && (
                        <div className="text-[13.5px] font-medium leading-snug text-[var(--color-ink)]">{title}</div>
                    )}
                    {description && (
                        <div className="mt-0.5 text-[12px] leading-relaxed text-[var(--color-ink-muted)]">{description}</div>
                    )}
                </div>
            </div>
            {trailing && <div className="shrink-0">{trailing}</div>}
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
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-card)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-sidebar-active)] disabled:cursor-not-allowed disabled:opacity-50"
        >
            {children}
        </button>
    );
}
