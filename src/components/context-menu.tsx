import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { DropdownMenu } from "radix-ui";
import { ChevronRight } from "lucide-react";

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

const itemClass = "flex w-full cursor-pointer select-none items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-[13px] text-left outline-none transition-colors data-[highlighted]:bg-[var(--color-sidebar-active)]";

export function MenuItems({ items, onClose }: { items: ContextMenuItem[]; onClose?: () => void }) {
    return (
        <>
            {items.map((item, index) => {
                if (item.type === "separator") {
                    return <DropdownMenu.Separator key={index} className="my-1 mx-1.5 h-px bg-[var(--color-border-warm)]" />;
                }
                if (item.type === "swatches") {
                    return (
                        <div key={index} className="flex flex-wrap gap-1.5 px-2.5 py-1.5">
                            {item.colors.map((color) => (
                                <DropdownMenu.Item
                                    key={color}
                                    onSelect={() => { onClose?.(); item.onSelectColor(color); }}
                                    aria-label={color}
                                    className={`p-0.5 cursor-pointer rounded-full outline-none transition-transform data-[highlighted]:ring-2 data-[highlighted]:ring-[var(--color-ink-muted)] data-[highlighted]:ring-offset-1 data-[highlighted]:ring-offset-[var(--color-card)] ${item.activeColor === color ? "ring-2 ring-[var(--color-ink-muted)] ring-offset-1 ring-offset-[var(--color-card)]" : ""}`}
                                >
                                    <span className="block h-[18px] w-[18px] rounded-full" style={{ backgroundColor: color }} />
                                </DropdownMenu.Item>
                            ))}
                        </div>
                    );
                }
                if (item.type === "submenu") {
                    return (
                        <DropdownMenu.Sub key={index}>
                            <DropdownMenu.SubTrigger className={`${itemClass} text-[var(--color-ink)] data-[state=open]:bg-[var(--color-sidebar-active)]`}>
                                {item.icon && <span className="shrink-0 text-[var(--color-ink-muted)]">{item.icon}</span>}
                                <span className="flex-1 truncate">{item.label}</span>
                                <ChevronRight size={13} className="shrink-0 text-[var(--color-ink-muted)]" />
                            </DropdownMenu.SubTrigger>
                            <DropdownMenu.Portal>
                                <DropdownMenu.SubContent
                                    sideOffset={4}
                                    alignOffset={-4}
                                    collisionPadding={8}
                                    className="z-[85] w-[208px] rounded-[10px] border border-[var(--color-border-warm)] bg-[var(--color-card)] p-1 shadow-[var(--shadow-floating)] outline-none"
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
                        className={`${itemClass} ${item.danger ? "text-red-500" : "text-[var(--color-ink)]"}`}
                    >
                        {item.icon && (
                            <span className={item.danger ? "shrink-0 text-red-500" : "shrink-0 text-[var(--color-ink-muted)]"}>{item.icon}</span>
                        )}
                        <span className="flex-1 truncate">{item.label}</span>
                        {item.shortcut && <span className="ml-auto text-[11px] text-[var(--color-ink-muted)]">{item.shortcut}</span>}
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
                            className="z-[80] w-[208px] rounded-[10px] border border-[var(--color-border-warm)] bg-[var(--color-card)] p-1 shadow-[var(--shadow-floating)] outline-none"
                        >
                            <MenuItems items={menu.items} onClose={closeMenu} />
                        </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                )}
            </DropdownMenu.Root>
        </ContextMenuContext.Provider>
    );
}
