import { useEffect, useState, type ComponentType } from "react";
import { BookOpen, BriefcaseBusiness, Folder, Globe, Heart, Lightbulb, Palette, Star, type LucideProps } from "lucide-react";

export const folderIcons = { folder: Folder, briefcase: BriefcaseBusiness, book: BookOpen, lightbulb: Lightbulb, heart: Heart, star: Star, palette: Palette, globe: Globe };
export type FolderIconName = keyof typeof folderIcons;

export function FolderIcon({ name, size = 16 }: { name?: string; size?: number }) {
    const knownIcon = name && Object.hasOwn(folderIcons, name) ? folderIcons[name as FolderIconName] : undefined;
    const [loaded, setLoaded] = useState<{ name: string; Icon: ComponentType<LucideProps> } | null>(null);
    useEffect(() => {
        if (!name || knownIcon) return;
        let cancelled = false;
        import("./folder-icon-catalog").then(({ findFolderIcon }) => {
            const Icon = findFolderIcon(name);
            if (!cancelled && Icon) setLoaded({ name, Icon });
        }).catch(() => {});
        return () => { cancelled = true; };
    }, [name, knownIcon]);
    const Icon = knownIcon ?? (loaded && loaded.name === name ? loaded.Icon : Folder);
    return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />;
}
