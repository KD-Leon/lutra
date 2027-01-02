export const folderLimit = 5;
type Branch = { id: string; parent_id?: string | null };

export function folderTree<T extends Branch>(folders: T[]) {
    const children = new Map<string | null, T[]>();
    for (const folder of folders) {
        const parent = folder.parent_id ?? null;
        const group = children.get(parent) ?? [];
        group.push(folder);
        children.set(parent, group);
    }
    const paths = new Map<string, T[]>();
    const heights = new Map<string, number>();
    const ordered: T[] = [];
    function visit(folder: T, ancestors: T[]) {
        if (ancestors.length >= folderLimit || paths.has(folder.id)) return 0;
        const path = [...ancestors, folder];
        paths.set(folder.id, path);
        ordered.push(folder);
        let height = 1;
        for (const child of children.get(folder.id) ?? []) height = Math.max(height, 1 + visit(child, path));
        heights.set(folder.id, height);
        return height;
    }
    for (const folder of children.get(null) ?? []) visit(folder, []);
    function accepts(id: string, parent: string | null) {
        const path = parent === null ? [] : paths.get(parent);
        return !!path && !path.some(f => f.id === id) && path.length + (heights.get(id) ?? 1) <= folderLimit;
    }
    return { ordered, children, accepts, path: (id: string) => paths.get(id) ?? [] };
}
