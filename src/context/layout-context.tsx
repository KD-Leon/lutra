import { createContext, useContext } from "react";
import type { Folder } from "@/lib/adapter";

export interface LayoutControls {
    sidebarVisible: boolean;
    openSidebar: () => void;
    closeSidebar: () => void;
    newFolderOpen: boolean;
    setNewFolderOpen: (open: boolean, parent?: Folder) => void;
    editFolder: (folder: Folder) => void;
}

export const LayoutContext = createContext<LayoutControls | null>(null);

export function useLayoutControls() {
    return useContext(LayoutContext);
}
