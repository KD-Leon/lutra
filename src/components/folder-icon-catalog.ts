import { icons } from "lucide-react";

export const folderIconNames = Object.keys(icons) as (keyof typeof icons)[];

export function findFolderIcon(name: string) {
    return Object.hasOwn(icons, name) ? icons[name as keyof typeof icons] : undefined;
}
