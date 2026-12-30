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
    variant = "default",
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
    variant?: "default" | "inline" | "expired" | "access";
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
                    "group h-8 min-w-0 inline-flex items-center gap-2 px-2.5 rounded-[7px] border border-line bg-[var(--color-card)] text-[13px] text-[var(--color-ink)] shadow-control cursor-pointer transition-colors duration-100 hover:bg-[color-mix(in_srgb,var(--color-ink)_4%,var(--color-card))] data-[state=open]:border-[var(--color-accent)] data-[placeholder]:text-[var(--color-ink-muted)] disabled:opacity-50 disabled:cursor-default",
                    variant !== "default" && "h-7 gap-1 rounded-md border-0 bg-transparent px-1.5 text-xs shadow-none hover:bg-hover",
                    variant === "access" && "h-auto min-h-6 w-full px-0 text-left text-sidebar-row font-medium whitespace-normal",
                    variant === "expired" && "text-[var(--color-danger)]",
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
                    sideOffset={4}
                    align={menuAlign === "end" ? "end" : "start"}
                    collisionPadding={8}
                    style={menuWidth ? { minWidth: menuWidth } : undefined}
                    className="ui-menu ui-pop z-[90] min-w-[var(--radix-select-trigger-width)] max-w-[320px] max-h-[var(--radix-select-content-available-height)]"
                >
                    <RadixSelect.Viewport>
                        {options.map((option) => (
                            <RadixSelect.Item
                                key={option.value}
                                value={option.value}
                                className="ui-menu-item pr-7 relative"
                            >
                                {option.icon && (
                                    <span className="shrink-0 text-[var(--color-ink-muted)] inline-flex">{option.icon}</span>
                                )}
                                <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
                                <RadixSelect.ItemIndicator className="absolute right-2 inline-flex">
                                    <Check size={13} strokeWidth={2.2} className="text-[var(--color-ink)]" />
                                </RadixSelect.ItemIndicator>
                            </RadixSelect.Item>
                        ))}
                    </RadixSelect.Viewport>
                </RadixSelect.Content>
            </RadixSelect.Portal>
        </RadixSelect.Root>
    );
}
