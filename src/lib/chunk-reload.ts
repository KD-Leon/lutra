const KEY = "lutra-chunk-reload";
let reloading = false;

export function isChunkError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error ?? "");
    return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|Failed to fetch dynamically/i.test(message);
}

/** Reloads once after a deploy removed the chunks this page expects. */
export function reloadForNewVersion(): boolean {
    if (reloading) return true;
    if (!navigator.onLine) return false;
    try {
        const last = Number(sessionStorage.getItem(KEY)) || 0;
        if (Date.now() - last < 60_000) return false;
        sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
        return false;
    }
    reloading = true;
    window.location.reload();
    return true;
}
