export function documentCacheName(userId: string, noteId: string) {
    return `kern-doc:${encodeURIComponent(userId)}:${encodeURIComponent(noteId)}`;
}

const prefix = (userId: string) => `kern-doc:${encodeURIComponent(userId)}:`;
const indexKey = (userId: string) => `kern-docs:${encodeURIComponent(userId)}`;
const unsyncedKey = (userId: string) => `kern-unsynced:${encodeURIComponent(userId)}`;

function readList(key: string): string[] {
    try {
        const list: unknown = JSON.parse(localStorage.getItem(key) || "[]");
        return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
    } catch {
        return [];
    }
}

function writeList(key: string, list: string[]) {
    try {
        if (list.length) localStorage.setItem(key, JSON.stringify(list));
        else localStorage.removeItem(key);
    } catch {}
}

export function rememberDocumentCache(userId: string, noteId: string) {
    const list = readList(indexKey(userId));
    if (!list.includes(noteId)) writeList(indexKey(userId), [...list, noteId]);
}

export function unsyncedDocuments(userId: string): string[] {
    return readList(unsyncedKey(userId));
}

export function setDocumentUnsynced(userId: string, noteId: string, unsynced: boolean) {
    const list = unsyncedDocuments(userId);
    if (list.includes(noteId) === unsynced) return;
    writeList(unsyncedKey(userId), unsynced ? [...list, noteId] : list.filter((id) => id !== noteId));
}

function deleteDatabase(name: string) {
    return new Promise<void>((resolve) => {
        try {
            const req = indexedDB.deleteDatabase(name);
            req.onsuccess = req.onerror = req.onblocked = () => resolve();
        } catch {
            resolve();
        }
    });
}

/** Removes this account's cached documents, keeping those whose edits never reached the server. */
export async function clearDocumentCaches(userId: string, { keepUnsynced = true } = {}) {
    if (!userId || typeof indexedDB === "undefined") return;
    const keep = new Set(keepUnsynced ? unsyncedDocuments(userId) : []);
    const names = new Set(readList(indexKey(userId)).map((id) => documentCacheName(userId, id)));
    try {
        for (const db of (await indexedDB.databases?.()) ?? []) {
            if (db.name?.startsWith(prefix(userId))) names.add(db.name);
        }
    } catch {}
    for (const id of keep) names.delete(documentCacheName(userId, id));
    await Promise.all([...names].map(deleteDatabase));
    writeList(indexKey(userId), [...keep]);
    writeList(unsyncedKey(userId), [...keep]);
}
