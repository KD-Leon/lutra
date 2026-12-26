import { Suspense, useMemo, useState } from "react";
import { Outlet, useLocation } from "react-router";
import { FilePlus, FolderPlus, Moon, X } from "lucide-react";
import { Sidebar } from "./sidebar";
import { TabBar } from "./tab-bar";
import { Dialog } from "./dialog";
import { FolderCreateForm } from "./folder-create-form";
import { CommandPalette } from "./command-palette";
import { ShortcutsHelp } from "./shortcuts-help";
import { QuickNoteCornerSetup } from "./quick-note-corner-setup";
import { ContextMenuProvider, useContextMenu } from "./context-menu";
import { useHotkeys } from "@/lib/hotkeys";
import { toggleDarkMode } from "@/lib/dark-mode";
import { isTauri } from "@/lib/platform";
import { useT } from "@/i18n";
import { LayoutContext } from "@/context/layout-context";
import { useTabNavigate } from "@/context/tabs-context";

export function AppLayout() {
    return (
        <ContextMenuProvider>
            <AppLayoutContent />
        </ContextMenuProvider>
    );
}

function AppLayoutContent() {
    const t = useT();
    const location = useLocation();
    const tabNavigate = useTabNavigate();
    const { openMenu } = useContextMenu();
    const isNoteRoute = location.pathname.startsWith("/note/");
    const [sidebarVisible, setSidebarVisible] = useState(() => window.innerWidth >= 768);
    const [newFolderOpen, setNewFolderOpen] = useState(false);

    useHotkeys([
        { key: "mod+\\", handler: () => setSidebarVisible((v) => !v), allowInInput: true },
        { key: "mod+d", handler: toggleDarkMode, allowInInput: true },
    ]);

    const controls = useMemo(
        () => ({
            sidebarVisible,
            openSidebar: () => setSidebarVisible(true),
            closeSidebar: () => setSidebarVisible(false),
            newFolderOpen,
            setNewFolderOpen,
        }),
        [sidebarVisible, newFolderOpen]
    );

    function createAndOpenNote() {
        const id = crypto.randomUUID();
        tabNavigate(`/note/${id}`, { titleKey: "common.newNote" });
    }

    function handleGlobalContextMenu(e: React.MouseEvent) {
        const target = e.target as HTMLElement | null;
        // Keep the native menu for text editing (copy / paste / spellcheck).
        if (e.defaultPrevented || target?.closest("input, textarea, [contenteditable='true'], .ProseMirror")) return;
        e.preventDefault();
        openMenu({
            x: e.clientX,
            y: e.clientY,
            items: [
                { type: "action", label: t("sidebar.newNote"), icon: <FilePlus size={14} />, shortcut: "N", onSelect: createAndOpenNote },
                { type: "action", label: t("sidebar.newFolder"), icon: <FolderPlus size={14} />, onSelect: () => setNewFolderOpen(true) },
                { type: "separator" },
                { type: "action", label: t("settings.mobile.darkMode"), icon: <Moon size={14} />, onSelect: () => toggleDarkMode() },
            ],
        });
    }

    return (
        <LayoutContext.Provider value={controls}>
        <div className="flex h-screen overflow-hidden transition-colors duration-300" onContextMenu={handleGlobalContextMenu}>
            {sidebarVisible && (
                <>
                    <div className="md:hidden fixed inset-0 z-40 bg-black/30" onClick={() => setSidebarVisible(false)} />
                    <div className="fixed md:static z-50 md:z-auto h-screen">
                        <Sidebar onClose={() => setSidebarVisible(false)} />
                    </div>
                </>
            )}
            <main
                className="flex-1 flex flex-col min-w-0 bg-[var(--color-paper)] transition-colors duration-300"
            >
                {isTauri && <TabBar />}
                {!sidebarVisible && !isNoteRoute && (
                    <div className="shrink-0 px-4 pt-4 sm:px-5">
                        <button
                            onClick={() => setSidebarVisible(true)}
                            className="p-2 rounded-lg bg-[var(--color-card)] border border-[var(--color-border-warm)] shadow-sm text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] transition-colors"
                            aria-label={t("sidebar.expand")}
                        >
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
                        </button>
                    </div>
                )}
                <div className="flex-1 min-h-0 overflow-y-auto">
                    <Suspense fallback={<div className="min-h-full" aria-busy="true" />}>
                        <Outlet />
                    </Suspense>
                </div>
            </main>
            <CommandPalette />
            <ShortcutsHelp />
            <QuickNoteCornerSetup />
            <Dialog open={newFolderOpen} onClose={() => setNewFolderOpen(false)} title={t("sidebar.newFolder")} panelClassName="w-full max-w-[336px] max-h-[90vh] overflow-y-auto p-4 rounded-[16px]!">
                <div className="flex items-center justify-between mb-3">
                    <h2 className="text-[15px] font-semibold tracking-tight text-[var(--color-ink)]">{t("sidebar.newFolder")}</h2>
                    <button
                        onClick={() => setNewFolderOpen(false)}
                        aria-label={t("common.close")}
                        className="p-1 -mr-1 rounded-[6px] text-[var(--color-ink-muted)] hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)] transition-colors"
                    >
                        <X size={15} strokeWidth={1.7} />
                    </button>
                </div>
                <FolderCreateForm onClose={() => setNewFolderOpen(false)} />
            </Dialog>
        </div>
        </LayoutContext.Provider>
    );
}
