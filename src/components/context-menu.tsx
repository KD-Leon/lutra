import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { DropdownMenu } from "radix-ui";
import { Check, ChevronRight } from "lucide-react";

export type ContextMenuItem =
    | { type: "action"; label: string; icon?: ReactNode; shortcut?: string; danger?: boolean; onSelect: () => void }
    | { type: "separator" }
    | { type: "swatches"; colors: string[]; activeColor?: string; onSelectColor: (color: string) => void }
    | { type: "submenu"; label: string; icon?: ReactNode; items: ContextMenuItem[] };

type MenuState = { x: number; y: number; items: ContextMenuItem[]; id?: string };

type ContextMenuContextValue = {
    openMenu: (state: MenuState) => void;
    closeMenu: () => void;
    activeId?: string;
};

const ContextMenuContext = createContext<ContextMenuContextValue | null>(null);

export function useContextMenu() {
    const ctx = useContext(ContextMenuContext);
    if (!ctx) throw new Error("useContextMenu must be used within ContextMenuProvider");
    return ctx;
}

export const menuClass = "ui-menu ui-pop";
const itemClass = "ui-menu-item";

export function MenuItems({ items, onClose }: { items: ContextMenuItem[]; onClose?: () => void }) {
    return (
        <>
            {items.map((item, index) => {
                if (item.type === "separator") {
                    return <DropdownMenu.Separator key={index} className="ui-menu-sep" />;
                }
                if (item.type === "swatches") {
                    return (
                        <div key={index} className="flex justify-between gap-0.5 px-1.5 py-1.5">
                            {item.colors.map((color) => (
                                <DropdownMenu.Item
                                    key={color}
                                    onSelect={() => { onClose?.(); item.onSelectColor(color); }}
                                    aria-label={color}
                                    className="grid size-4 shrink-0 cursor-pointer place-items-center rounded-full text-white shadow-[inset_0_0_0_1px_rgba(0,0,0,0.1)] outline-none transition-[scale] duration-150 data-[highlighted]:ring-2 data-[highlighted]:ring-[var(--color-accent)] data-[highlighted]:ring-offset-2 data-[highlighted]:ring-offset-[var(--color-card)] motion-safe:data-[highlighted]:scale-110"
                                    style={{ backgroundColor: color }}
                                >
                                    {item.activeColor === color && <Check size={10} strokeWidth={3} aria-hidden />}
                                </DropdownMenu.Item>
                            ))}
                        </div>
                    );
                }
                if (item.type === "submenu") {
                    return (
                        <DropdownMenu.Sub key={index}>
                            <DropdownMenu.SubTrigger className={itemClass}>
                                {item.icon && <span className="shrink-0 text-[var(--color-ink-muted)]">{item.icon}</span>}
                                <span className="flex-1 truncate">{item.label}</span>
                                <ChevronRight size={13} className="shrink-0 text-[var(--color-ink-muted)]" />
                            </DropdownMenu.SubTrigger>
                            <DropdownMenu.Portal>
                                <DropdownMenu.SubContent
                                    sideOffset={6}
                                    alignOffset={-5}
                                    collisionPadding={8}
                                    className={`${menuClass} z-[85] w-[208px] max-h-[min(320px,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto`}
                                >
                                    <MenuItems items={item.items} onClose={onClose} />
                                </DropdownMenu.SubContent>
                            </DropdownMenu.Portal>
                        </DropdownMenu.Sub>
                    );
                }
                return (
                    <DropdownMenu.Item
                        key={index}
                        onSelect={() => { onClose?.(); item.onSelect(); }}
                        className={itemClass}
                        data-danger={item.danger || undefined}
                    >
                        {item.icon && (
                            <span className={item.danger ? "shrink-0" : "shrink-0 text-[var(--color-ink-muted)]"}>{item.icon}</span>
                        )}
                        <span className="flex-1 truncate">{item.label}</span>
                        {item.shortcut && <kbd className="ui-kbd ml-auto">{item.shortcut}</kbd>}
                    </DropdownMenu.Item>
                );
            })}
        </>
    );
}

/**
 * Global context menu built on Radix DropdownMenu: the menu API stays the same
 * (openMenu({ x, y, items })), but keyboard navigation, submenu timing and
 * viewport collision handling are delegated to Radix.
 */
export function ContextMenuProvider({ children }: { children: ReactNode }) {
    const [menu, setMenu] = useState<MenuState | null>(null);

    const closeMenu = useCallback(() => setMenu(null), []);
    const openMenu = useCallback((state: MenuState) => setMenu(state), []);

    return (
        <ContextMenuContext.Provider value={{ openMenu, closeMenu, activeId: menu?.id }}>
            {children}
            <DropdownMenu.Root open={!!menu} onOpenChange={(next) => { if (!next) closeMenu(); }} modal={false}>
                <DropdownMenu.Trigger asChild>
                    <button
                        type="button"
                        aria-hidden
                        tabIndex={-1}
                        className="fixed h-px w-px p-0 opacity-0 pointer-events-none border-0"
                        style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }}
                    />
                </DropdownMenu.Trigger>
                {menu && (
                    <DropdownMenu.Portal>
                        <DropdownMenu.Content
                            align="start"
                            side="bottom"
                            sideOffset={0}
                            collisionPadding={8}
                            onCloseAutoFocus={(e) => e.preventDefault()}
                            className={`${menuClass} z-[80] w-[208px]`}
                        >
                            <MenuItems items={menu.items} onClose={closeMenu} />
                        </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                )}
            </DropdownMenu.Root>
        </ContextMenuContext.Provider>
    );
}
