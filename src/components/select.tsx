import type { ReactNode } from "react";
import { Select as RadixSelect } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SelectOption<T extends string = string> {
    value: T;
    label: string;
    icon?: ReactNode;
}

/**
 * App-styled dropdown built on Radix Select (keyboard navigation, typeahead,
 * focus management, collision-aware popper) while keeping Kern's paper theme.
 * The portal is tagged `data-select-menu` so parent popovers ignore clicks
 * inside it instead of treating them as outside clicks.
 */
export function Select<T extends string>({
    value,
    options,
    onChange,
    ariaLabel,
    leftIcon,
    disabled,
    className = "",
    menuAlign = "start",
    menuWidth,
}: {
    value: T;
    options: SelectOption<T>[];
    onChange: (value: T) => void;
    ariaLabel?: string;
    leftIcon?: ReactNode;
    disabled?: boolean;
    className?: string;
    menuAlign?: "start" | "end";
    menuWidth?: number;
}) {
    const selected = options.find((o) => o.value === value) ?? options[0];

    return (
        <RadixSelect.Root value={value} onValueChange={(next) => onChange(next as T)} disabled={disabled}>
            <RadixSelect.Trigger
                aria-label={ariaLabel}
                className={cn(
                    "group h-9 min-w-0 inline-flex items-center gap-2 px-2.5 rounded-[9px] border border-[var(--color-border-warm)]/80 bg-[var(--color-card)] text-[12.5px] text-[var(--color-ink)] cursor-pointer outline-none transition-colors hover:border-[var(--color-border-warm)] focus-visible:border-[var(--color-ink)]/25 data-[placeholder]:text-[var(--color-ink-muted)] disabled:opacity-55 disabled:cursor-default",
                    className,
                )}
            >
                {leftIcon && <span className="shrink-0 text-[var(--color-ink-muted)] inline-flex">{leftIcon}</span>}
                <RadixSelect.Value className="flex-1 min-w-0 text-left truncate">
                    {selected?.label ?? ""}
                </RadixSelect.Value>
                <RadixSelect.Icon asChild>
                    <ChevronDown
                        size={12}
                        className="ml-auto shrink-0 text-[var(--color-ink-muted)] motion-safe:transition-transform duration-150 group-data-[state=open]:rotate-180"
                    />
                </RadixSelect.Icon>
            </RadixSelect.Trigger>

            <RadixSelect.Portal>
                <RadixSelect.Content
                    data-select-menu
                    position="popper"
                    side="bottom"
                    sideOffset={6}
                    align={menuAlign === "end" ? "end" : "start"}
                    collisionPadding={8}
                    style={menuWidth ? { minWidth: menuWidth } : undefined}
                    className="z-[90] max-w-[320px] rounded-[12px] border border-[var(--color-border-warm)] bg-[var(--color-card)] p-1 shadow-[var(--shadow-floating)] outline-none"
                >
                    <RadixSelect.Viewport>
                        {options.map((option) => (
                            <RadixSelect.Item
                                key={option.value}
                                value={option.value}
                                className="flex w-full cursor-pointer select-none items-center gap-2 rounded-[8px] px-2.5 py-2 text-[12.5px] text-left text-[var(--color-ink)] outline-none transition-colors data-[highlighted]:bg-[var(--color-sidebar-active)]"
                            >
                                {option.icon && (
                                    <span className="shrink-0 text-[var(--color-ink-muted)] inline-flex">{option.icon}</span>
                                )}
                                <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
                                <RadixSelect.ItemIndicator className="ml-auto shrink-0 inline-flex">
                                    <Check size={13} className="text-[var(--color-ink)]" />
                                </RadixSelect.ItemIndicator>
                            </RadixSelect.Item>
                        ))}
                    </RadixSelect.Viewport>
                </RadixSelect.Content>
            </RadixSelect.Portal>
        </RadixSelect.Root>
    );
}
