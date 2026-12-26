import { createContext, useContext } from "react";

export interface LayoutControls {
    sidebarVisible: boolean;
    openSidebar: () => void;
    closeSidebar: () => void;
    newFolderOpen: boolean;
    setNewFolderOpen: (open: boolean) => void;
}

export const LayoutContext = createContext<LayoutControls | null>(null);

export function useLayoutControls() {
    return useContext(LayoutContext);
}
