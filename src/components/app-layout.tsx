import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import type { Folder } from "@/lib/adapter";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router";
import { useFolders } from "@/context/folders-context";
import { FilePlus, FolderPlus, Moon, PanelLeft, X } from "lucide-react";
import { Sidebar } from "./sidebar";
import { LoadingSkeleton } from "./loading-skeleton";
import { Dialog } from "./dialog";
import { FolderCreateForm } from "./folder-create-form";
import { CommandPalette } from "./command-palette";
import { ShortcutsHelp } from "./shortcuts-help";
import { ContextMenuProvider, useContextMenu } from "./context-menu";
import { isMac, useHotkeys } from "@/lib/hotkeys";
import { toggleDarkMode } from "@/lib/dark-mode";
import { useT } from "@/i18n";
import { LayoutContext } from "@/context/layout-context";

export function AppLayout() {
    const { pathname, search } = useLocation();
    const token = pathname.startsWith("/note/") && new URLSearchParams(search).get("share");
    if (token) return <Navigate to={`/shared/${encodeURIComponent(token)}`} replace />;

    return (
        <ContextMenuProvider>
            <AppLayoutContent />
        </ContextMenuProvider>
    );
}

function AppLayoutContent() {
    const t = useT();
    const location = useLocation();
    const navigate = useNavigate();
    const { destination } = useFolders();
    const { openMenu } = useContextMenu();
    const isNoteRoute = location.pathname.startsWith("/note/") || location.pathname.startsWith("/artifact/");
    const [sidebarVisible, setSidebarVisible] = useState(() => window.innerWidth >= 768);
    useEffect(() => {
        const desktop = window.matchMedia("(min-width: 768px)");
        const collapse = () => { if (!desktop.matches) setSidebarVisible(false); };
        desktop.addEventListener("change", collapse);
        return () => desktop.removeEventListener("change", collapse);
    }, []);
    const [newFolderOpen, setFolderOpen] = useState(false);
    const [editedFolder, setEditedFolder] = useState<Folder | undefined>();
    const [parentFolder, setParentFolder] = useState<Folder>();
    const setNewFolderOpen = useCallback((open: boolean, parent?: Folder) => {
        setParentFolder(parent);
        if (open) setEditedFolder(undefined);
        setFolderOpen(open);
    }, []);
    const editFolder = useCallback((folder: Folder) => {
        setParentFolder(undefined);
        setEditedFolder(folder);
        setFolderOpen(true);
    }, []);
    const folderTitle = parentFolder ? t("sidebar.createIn", { name: parentFolder.name }) : t(editedFolder ? "sidebar.editFolder" : "sidebar.newFolder");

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
            editFolder,
        }),
        [sidebarVisible, newFolderOpen, setNewFolderOpen, editFolder]
    );

    function createAndOpenNote() {
        const id = crypto.randomUUID();
        navigate(`/note/${id}${destination ? `?folder=${destination}` : ""}`, { state: { newNoteId: id } });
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
                { type: "action", label: t("settings.mobile.darkMode"), icon: <Moon size={14} />, shortcut: isMac ? "⌘D" : "Ctrl+D", onSelect: () => toggleDarkMode() },
            ],
        });
    }

    return (
        <LayoutContext.Provider value={controls}>
        <div className="workspace-ground flex h-dvh overflow-hidden" onContextMenu={handleGlobalContextMenu}>
            {sidebarVisible && (
                <>
                    <div className="md:hidden fixed inset-0 z-40 bg-black/25" onClick={() => setSidebarVisible(false)} />
                    <div data-workspace-sidebar className="fixed md:static z-50 md:z-auto h-dvh max-md:border-r max-md:border-line max-md:shadow-floating">
                        <Sidebar onClose={() => setSidebarVisible(false)} />
                    </div>
                </>
            )}
            <main
                className="workspace-sheet flex min-w-0 flex-1 flex-col bg-[var(--color-card)]"
            >
                {!sidebarVisible && !isNoteRoute && (
                    <div className="flex h-11 shrink-0 items-center px-2.5">
                        <button
                            onClick={() => setSidebarVisible(true)}
                            className="ui-icon-btn"
                            aria-label={t("sidebar.expand")}
                            data-tip={t("sidebar.expand")}
                            data-tip-keys={isMac ? "⌘\\" : "Ctrl+\\"}
                        >
                            <PanelLeft size={16} strokeWidth={1.7} />
                        </button>
                    </div>
                )}
                <div data-workspace-scroll className="flex-1 min-h-0 overflow-y-auto">
                    <Suspense fallback={<LoadingSkeleton variant={isNoteRoute ? "page" : "list"} />}>
                        <Outlet />
                    </Suspense>
                </div>
            </main>
            <CommandPalette />
            <ShortcutsHelp />
            <Dialog open={newFolderOpen} onClose={() => setNewFolderOpen(false)} title={folderTitle} panelClassName="w-full max-w-[340px] max-h-[90vh] overflow-y-auto overflow-x-hidden">
                <div className="ui-dialog-head">
                    <h2>{folderTitle}</h2>
                    <button
                        onClick={() => setNewFolderOpen(false)}
                        aria-label={t("common.close")}
                        className="ui-icon-btn"
                    >
                        <X size={15} strokeWidth={1.7} />
                    </button>
                </div>
                <FolderCreateForm parentId={parentFolder?.id} key={editedFolder?.id ?? "new"} folder={editedFolder} onClose={() => setNewFolderOpen(false)} />
            </Dialog>
        </div>
        </LayoutContext.Provider>
    );
}
