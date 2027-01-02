import { clearDocumentCaches, documentCacheName, setDocumentUnsynced, unsyncedDocuments } from "./account-cache";
import { recentKey } from "./recent-notes";
import type { KernAdapter, Note, NoteVersion, User, ResolvedUser, Folder, Share, SharedNote, OutgoingShare, Profile, MediaItem, SaveResult, SessionHandle, NoteEvent, ShareOptions, SharedFolder, AppNotification, AccessRequest, AccessLevel, NoteVisit, NotePerson } from "./adapter";
import { authClient } from "./auth-client";
import { WEB_API_URL } from "./cloud-config";
import { getLanguage, t, type TranslationKey } from "@/i18n";

function shareTarget(id: string): Record<string, string> {
    return id.startsWith("folder:") ? { spaceId: id.slice(7) } : { noteId: id };
}

function shareQuery(shareToken?: string) {
    return shareToken ? `?share=${encodeURIComponent(shareToken)}` : "";
}

async function assertOk(res: Response, key: TranslationKey) {
    if (!res.ok) {
        // A 401 mid-session means the session cookie died under us. Tell the
        // auth layer to recover instead of letting every save silently loop.
        if (res.status === 401) {
            try { window.dispatchEvent(new CustomEvent("kern:auth-expired")); } catch {}
        }
        const err = new Error(`${t(key)}: ${res.status} ${res.statusText}`);
        (err as any).status = res.status;
        if (res.status === 429) (err as any).retryAfter = Number(res.headers.get("Retry-After")) || 0;
        throw err;
    }
}

// IndexedDB-backed cache for the notes list so the PWA works offline
const IDB_STORE = "kern-pwa-cache";
const OFFLINE_OWNER = "lutra-offline-owner";
const clearedOwners = new Set<string>();

async function getCachedNotes(owner: string): Promise<Note[]> {
    if (!owner) return [];
    try {
        const db = await openCache();
        return await idbGet<Note[]>(db, `notes:${owner}`) ?? [];
    } catch { return []; }
}

async function setCachedNotes(owner: string, notes: Note[]): Promise<void> {
    if (!owner || clearedOwners.has(owner)) return;
    try {
        const db = await openCache();
        await idbPut(db, `notes:${owner}`, notes);
    } catch {}
}

async function getCachedFolders(owner: string): Promise<Folder[]> {
    if (!owner) return [];
    try {
        const db = await openCache();
        return await idbGet<Folder[]>(db, `folders:${owner}`) ?? [];
    } catch { return []; }
}

async function setCachedFolders(owner: string, folders: Folder[]): Promise<void> {
    if (!owner || clearedOwners.has(owner)) return;
    try {
        const db = await openCache();
        await idbPut(db, `folders:${owner}`, folders);
    } catch {}
}

async function clearAccountCache(owner: string, keepUnsynced: boolean) {
    if (!owner) return;
    clearedOwners.add(owner);
    try { localStorage.removeItem(recentKey(owner)); } catch {}
    try {
        const db = await openCache();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction("kv", "readwrite");
            const store = tx.objectStore("kv");
            store.delete(`notes:${owner}`);
            store.delete(`folders:${owner}`);
            tx.oncomplete = () => resolve();
            tx.onerror = tx.onabort = () => reject(tx.error);
        });
        db.close();
    } catch {}
    await clearDocumentCaches(owner, { keepUnsynced });
}

function openCache(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(IDB_STORE, 1);
        req.onupgradeneeded = () => req.result.createObjectStore("kv");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function idbGet<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction("kv", "readonly");
        const req = tx.objectStore("kv").get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function idbPut(db: IDBDatabase, key: string, value: unknown): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction("kv", "readwrite");
        const req = tx.objectStore("kv").put(value, key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
}

export class WebAdapter implements KernAdapter {
    private cacheOwner = "";

    private rememberOwner(user: (Omit<User, "isAnonymous"> & { isAnonymous?: boolean | null }) | null) {
        this.cacheOwner = user?.id ?? "";
        if (user) clearedOwners.delete(user.id);
        try {
            if (user) localStorage.setItem(OFFLINE_OWNER, user.id);
            else localStorage.removeItem(OFFLINE_OWNER);
        } catch {}
        return user ? { ...user, isAnonymous: user.isAnonymous ?? false } : null;
    }

    private offlineUser(): User {
        try { this.cacheOwner = localStorage.getItem(OFFLINE_OWNER) ?? ""; } catch {}
        return { id: this.cacheOwner || "offline", name: t("auth.offlineUser") };
    }

    private request(path: string, init?: RequestInit) {
        return fetch(WEB_API_URL + path, { credentials: "include", ...init });
    }

    async getSession(): Promise<User | null> {
        try {
            const session = await authClient.getSession();
            if (session.error) return session.error.status === 401 ? this.rememberOwner(null) : this.offlineUser();
            return this.rememberOwner(session.data?.user ?? null);
        } catch {
            // Offline — return cached local user so the app still renders
            return this.offlineUser();
        }
    }

    async signIn(): Promise<User | null> {
        const res = await authClient.signIn.anonymous();
        return this.rememberOwner(res.data?.user ?? null);
    }

    async signOut(): Promise<void> {
        const owner = this.cacheOwner;
        if (owner && unsyncedDocuments(owner).length) {
            const { syncCachedDocuments } = await import("./yjs-provider");
            await syncCachedDocuments(owner).catch(() => {});
        }
        const { error } = await authClient.signOut();
        if (error) throw new Error("Sign out failed");
        this.rememberOwner(null);
        await clearAccountCache(owner, true);
    }

    async resolveUsers(ids: string[]): Promise<ResolvedUser[]> {
        if (ids.length === 0) return [];
        try {
            const res = await this.request(`/api/users?ids=${encodeURIComponent(ids.join(","))}`);
            if (!res.ok) return [];
            return (await res.json()) as ResolvedUser[];
        } catch {
            return [];
        }
    }

    async deleteAccount(): Promise<void> {
        const res = await this.request("/api/auth/delete-account", { method: "DELETE" });
        await assertOk(res, "errors.adapter.deleteAccount");
        const owner = this.cacheOwner;
        this.rememberOwner(null);
        await clearAccountCache(owner, false);
        const { clearAiProviderConfig } = await import("./ai-provider-config");
        clearAiProviderConfig(owner);
        for (const storage of [localStorage, sessionStorage]) {
            try { storage.removeItem(`kern-ai-api-credential-v1:${encodeURIComponent(owner)}`); } catch {}
        }
    }

    async getCachedNotesList(): Promise<Note[]> {
        const cached = await getCachedNotes(this.cacheOwner);
        return cached.map((n) => ({ ...n, content: "" }));
    }

    async backlinks(title: string): Promise<string[]> {
        const res = await this.request("/api/notes/backlinks", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }),
        });
        await assertOk(res, "errors.adapter.fetchNotes");
        return res.json();
    }

    async getNotesList(): Promise<Note[]> {
        const owner = this.cacheOwner;
        const res = await this.request("/api/notes/list");
        await assertOk(res, "errors.adapter.fetchNotes");
        let rows: Note[] = await res.json();
        if (res.headers.get("X-Lutra-Tutorials") === "pending") {
            const shelf = await this.request("/api/notes/initialize", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ language: getLanguage() }),
            });
            await assertOk(shelf, "errors.adapter.fetchNotes");
            rows = await shelf.json();
        }
        const list = rows.map(note => ({ ...note, content: "" }));
        const existing = await getCachedNotes(owner);
        const contentById = new Map(existing.map((n) => [n.id, n.content]));
        setCachedNotes(owner, list.map((n) => ({ ...n, content: contentById.get(n.id) ?? "" })));
        return list;
    }

    async getNotesWithContent(): Promise<Note[]> {
        const res = await this.request("/api/notes");
        await assertOk(res, "errors.adapter.fetchNotes");
        return res.json();
    }

    async getNotes(): Promise<Note[]> {
        return this.getNotesList();
    }

    async searchNotes(query: string, limit = 50, scope?: "shared"): Promise<Note[]> {
        const q = query.trim();
        if (!q) return [];
        const params = new URLSearchParams({ q, limit: String(limit) });
        if (scope) params.set("scope", scope);
        try {
            const res = await this.request(`/api/search?${params}`);
            await assertOk(res, "errors.adapter.search");
            return (await res.json()) as Note[];
        } catch (e) {
            console.error("Search failed:", e);
            return [];
        }
    }

    async getNote(id: string, shareToken?: string): Promise<Note | null> {
        try {
            const params = shareToken ? `?share=${encodeURIComponent(shareToken)}` : "";
            const res = await this.request(`/api/notes/${id}${params}`);
            if (res.status === 404) return null;
            await assertOk(res, "errors.adapter.fetchNote");
            return res.json();
        } catch {
            const cached = await getCachedNotes(this.cacheOwner);
            return cached.find((n) => n.id === id) ?? null;
        }
    }

    async getNoteMeta(id: string, shareToken?: string): Promise<Partial<Note> | null> {
        const params = shareToken ? `?share=${encodeURIComponent(shareToken)}` : "";
        const res = await this.request(`/api/notes/${id}/meta${params}`);
        if (res.status === 404 || res.status === 403) return null;
        await assertOk(res, "editor.note.loadFailed");
        return res.json();
    }

    async saveNote(id: string, title: string, content: string, folderId?: string | null, kind?: Note["kind"]): Promise<SaveResult> {
        const body: Record<string, unknown> = { id, title, content, kind, fromEditor: true };
        if (folderId !== undefined) body.folder_id = folderId;
        const res = await this.request("/api/notes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        await assertOk(res, "errors.adapter.saveNote");
        return { ok: true, note: await res.json() };
    }

    async flushNote(): Promise<SaveResult> {
        return { ok: true };
    }

    async deleteNote(id: string): Promise<void> {
        const res = await this.request(`/api/notes/${id}`, { method: "DELETE" });
        await assertOk(res, "errors.adapter.deleteNote");
    }

    async getTrash(): Promise<Note[]> {
        const res = await this.request("/api/notes-trash");
        await assertOk(res, "errors.adapter.fetchTrash");
        return res.json();
    }

    async restoreNote(id: string): Promise<Note | null> {
        const res = await this.request(`/api/notes/${id}/restore`, { method: "POST" });
        await assertOk(res, "errors.adapter.restoreNote");
        return res.json();
    }

    async permanentlyDeleteNote(id: string): Promise<void> {
        const res = await this.request(`/api/notes/${id}/permanent`, { method: "DELETE" });
        await assertOk(res, "errors.adapter.permanentDeleteNote");
        try { indexedDB.deleteDatabase(documentCacheName(this.cacheOwner, id)); } catch {}
        if (this.cacheOwner) setDocumentUnsynced(this.cacheOwner, id, false);
    }

    async getCachedFolders(): Promise<Folder[]> {
        return getCachedFolders(this.cacheOwner);
    }

    async getFolders(options?: { strict?: boolean }): Promise<Folder[]> {
        const owner = this.cacheOwner;
        try {
            const res = await this.request("/api/folders");
            await assertOk(res, "errors.adapter.fetchFolders");
            const folders: Folder[] = await res.json();
            setCachedFolders(owner, folders);
            return folders;
        } catch (error) {
            if (options?.strict) throw error;
            return getCachedFolders(this.cacheOwner);
        }
    }

    async saveFolder(folder: Partial<Folder> & { id: string; name: string }): Promise<void> {
        const res = await this.request("/api/folders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(folder),
        });
        await assertOk(res, "errors.adapter.saveFolder");
    }

    async reorderFolders(ids: string[]): Promise<void> {
        const res = await this.request("/api/folders/order", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids }),
        });
        await assertOk(res, "errors.adapter.saveFolder");
    }

    async deleteFolder(id: string): Promise<void> {
        const res = await this.request(`/api/folders/${id}`, { method: "DELETE" });
        await assertOk(res, "errors.adapter.deleteFolder");
    }

    async moveNoteToFolder(noteId: string, folderId: string | null): Promise<void> {
        const res = await this.request(`/api/notes/${noteId}/folder`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ folder_id: folderId }),
        });
        await assertOk(res, "errors.adapter.moveNote");
    }

    async setNoteSyncMode(noteId: string, mode: "cloud" | "local"): Promise<void> {
        const res = await this.request(`/api/notes/${noteId}/sync-mode`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sync_mode: mode }),
        });
        await assertOk(res, "errors.adapter.setSyncMode");
    }

    async setNoteFavorite(noteId: string, favorite: boolean): Promise<void> {
        const res = await this.request(`/api/notes/${noteId}/favorite`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ favorite }),
        });
        await assertOk(res, "errors.adapter.setFavorite");
    }

    // Sharing
    async createShare(noteId: string, opts: ShareOptions): Promise<{ id: string; shareToken: string }> {
        const res = await this.request("/api/shares", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...shareTarget(noteId), ...opts }),
        });
        await assertOk(res, "errors.adapter.createShare");
        return res.json();
    }

    async listShares(noteId: string): Promise<Share[]> {
        const res = await this.request(`/api/shares?${new URLSearchParams(shareTarget(noteId))}`);
        await assertOk(res, "errors.adapter.listShares");
        return res.json();
    }

    private async collab<T>(path: string, method = "GET", body?: unknown, error: TranslationKey = "errors.adapter.createShare"): Promise<T> {
        const res = await this.request(path, body === undefined ? { method } : {
            method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        await assertOk(res, error);
        return res.json() as Promise<T>;
    }

    async changeLinkExpiry(id: string, expiresIn: number | null) { await this.collab(`/api/shares/${id}`, "PATCH", { expiresIn }); }
    recentCollaborators() { return this.collab<ResolvedUser[]>("/api/collaborators", "GET", undefined, "errors.adapter.listShares"); }
    getSharedFolders() { return this.collab<SharedFolder[]>("/api/shared-folders", "GET", undefined, "errors.adapter.listShares"); }
    async leaveSharedFolder(ownerId: string, folderId: string) {
        await this.collab(`/api/shared-folders/${encodeURIComponent(ownerId)}/${encodeURIComponent(folderId)}`, "DELETE", undefined, "errors.adapter.deleteShare");
    }
    async seeSharedFolder(ownerId: string, folderId: string) {
        await this.collab(`/api/shared-folders/${encodeURIComponent(ownerId)}/${encodeURIComponent(folderId)}/seen`, "POST", {});
    }
    getNotifications() { return this.collab<AppNotification[]>("/api/notifications", "GET", undefined, "errors.adapter.listShares"); }
    async markNotificationsRead(id?: string) { await this.collab("/api/notifications/read", "POST", id ? { id } : {}); }
    accessRequestStatus(target: { token?: string; noteId?: string }) {
        return this.collab<{ available: boolean; pending: boolean }>(`/api/access-requests?${new URLSearchParams(target as Record<string, string>)}`);
    }
    requestAccess(target: { token?: string; noteId?: string }, permission: AccessLevel) {
        return this.collab<{ pending?: boolean; granted?: boolean }>("/api/access-requests", "POST", { ...target, permission });
    }
    accessRequestsFor(noteId: string) {
        return this.collab<AccessRequest[]>(`/api/access-requests?${new URLSearchParams({ ...shareTarget(noteId), mine: "1" })}`, "GET", undefined, "errors.adapter.listShares");
    }
    async answerAccessRequest(id: string, approve: boolean, permission?: AccessLevel) {
        await this.collab(`/api/access-requests/${id}`, "POST", { approve, permission });
    }
    visitNote(noteId: string, shareToken?: string) {
        return this.collab<NoteVisit>(`/api/notes/${noteId}/visit${shareQuery(shareToken)}`, "POST", {}, "errors.adapter.fetchHistory");
    }
    notePeople(noteId: string, shareToken?: string) {
        return this.collab<NotePerson[]>(`/api/notes/${noteId}/people${shareQuery(shareToken)}`, "GET", undefined, "errors.adapter.listShares");
    }

    async changeLinkPermission(id: string, permission: Share["permission"]): Promise<void> {
        const res = await this.request(`/api/shares/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ permission }),
        });
        await assertOk(res, "errors.adapter.createShare");
    }

    async deleteShare(id: string): Promise<void> {
        const res = await this.request(`/api/shares/${id}`, { method: "DELETE" });
        await assertOk(res, "errors.adapter.deleteShare");
    }

    async getSharedWithMe(): Promise<SharedNote[]> {
        const res = await this.request("/api/shared-with-me");
        await assertOk(res, "errors.adapter.listShares");
        return res.json();
    }

    async leaveSharedNote(noteId: string): Promise<void> {
        const res = await this.request(`/api/shared-with-me/${encodeURIComponent(noteId)}`, { method: "DELETE" });
        await assertOk(res, "errors.adapter.deleteShare");
    }

    async getSharedByMe(): Promise<OutgoingShare[]> {
        const res = await this.request("/api/shared-by-me");
        await assertOk(res, "errors.adapter.listShares");
        return res.json();
    }

    // History (server reconstructs content from patches)
    async getNoteHistory(noteId: string, shareToken?: string): Promise<NoteVersion[]> {
        const res = await this.request(`/api/notes/${noteId}/history${shareQuery(shareToken)}`);
        await assertOk(res, "errors.adapter.fetchHistory");
        return res.json();
    }

    async getVersion(noteId: string, versionId: string): Promise<NoteVersion | null> {
        const res = await this.request(`/api/notes/${noteId}/history/${versionId}`);
        if (res.status === 404) return null;
        await assertOk(res, "errors.adapter.fetchVersion");
        return res.json();
    }

    async restoreVersion(noteId: string, versionId: string): Promise<Note | null> {
        const res = await this.request(`/api/notes/${noteId}/history/restore`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ version_id: versionId }),
        });
        await assertOk(res, "errors.adapter.restoreVersion");
        return res.json();
    }

    async beginEditSession(noteId: string): Promise<SessionHandle> {
        const res = await this.request(`/api/notes/${noteId}/sessions`, { method: "POST" });
        await assertOk(res, "errors.adapter.beginSession");
        return res.json();
    }

    async finalizeEditSession(noteId: string, sessionId: string, reason: string): Promise<{ versionId?: string }> {
        const res = await this.request(`/api/notes/${noteId}/sessions/${sessionId}/finalize`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reason }),
        });
        await assertOk(res, "errors.adapter.finalizeSession");
        return res.json();
    }

    // Media
    async getStorageUsage(): Promise<{ used: number; quota: number }> {
        const res = await this.request("/api/media/usage");
        await assertOk(res, "errors.adapter.fetchMedia");
        return res.json();
    }

    async getStorageCleanup(): Promise<{ unused: number; history: number; versions: number }> {
        const res = await this.request("/api/media/cleanup");
        await assertOk(res, "errors.adapter.fetchMedia");
        return res.json();
    }

    async freeStorage(includeHistory: boolean): Promise<{ freed: number; used: number; quota: number }> {
        const res = await this.request("/api/media/cleanup", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ includeHistory }),
        });
        await assertOk(res, "errors.adapter.deleteMedia");
        return res.json();
    }

    async getMedia(): Promise<MediaItem[]> {
        const res = await this.request("/api/media");
        await assertOk(res, "errors.adapter.fetchMedia");
        return res.json();
    }

    async uploadMedia(file: File, dimensions?: { width: number; height: number }, noteId?: string, shareToken?: string): Promise<MediaItem> {
        const form = new FormData();
        if (noteId) form.append("noteId", noteId);
        if (shareToken) form.append("share", shareToken);
        form.append("file", file);
        if (dimensions) {
            form.append("width", String(dimensions.width));
            form.append("height", String(dimensions.height));
        }
        const res = await this.request("/api/media", { method: "POST", body: form });
        if (!res.ok) {
            const detail = await res.clone().text().catch(() => "");
            await assertOk(res, "errors.adapter.uploadMedia").catch((e) => { throw Object.assign(e, { detail }); });
        }
        return res.json();
    }

    async deleteMedia(id: string): Promise<void> {
        const res = await this.request(`/api/media/${id}`, { method: "DELETE" });
        await assertOk(res, "errors.adapter.deleteMedia");
    }

    async publishMedia(id: string, published: boolean): Promise<void> {
        const res = await this.request(`/api/media/${id}/publish`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ published }),
        });
        await assertOk(res, "errors.adapter.publishMedia");
    }

    async updateMediaCaption(id: string, caption: string): Promise<void> {
        const res = await this.request(`/api/media/${id}/caption`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ caption }),
        });
        await assertOk(res, "errors.adapter.updateCaption");
    }

    getMediaUrl(id: string): string {
        return `${WEB_API_URL}/api/media/${id}/file`;
    }

    // Publishing
    async publishNote(noteId: string, published: boolean): Promise<void> {
        const res = await this.request(`/api/notes/${noteId}/publish`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ published }),
        });
        await assertOk(res, "errors.adapter.publishNote");
    }

    // Profile
    getPublicPageUrl(username: string, noteId?: string): string {
        const origin = window.location.origin;
        const base = `${origin}/u/${encodeURIComponent(username)}`;
        return noteId ? `${base}/${noteId}` : base;
    }

    async getProfile(): Promise<Profile> {
        const res = await this.request("/api/profile");
        await assertOk(res, "settings.publicSection.loadFailed");
        return res.json();
    }

    async updateProfile(data: Partial<Profile>): Promise<void> {
        const res = await this.request("/api/profile", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
        });
        await assertOk(res, "errors.adapter.updateProfile");
    }

    subscribeToNoteEvents(handler: (evt: NoteEvent) => void): () => void {
        let ws: WebSocket | null = null;
        let closed = false;
        let reconnectDelay = 1000;
        let connectedBefore = false;
        let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

        const connect = () => {
            if (closed) return;
            const wsBase = WEB_API_URL
                ? WEB_API_URL.replace(/^http/, "ws")
                : `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}`;
            const url = `${wsBase}/api/sync?noteId=__events__`;

            let sock: WebSocket;
            try { sock = new WebSocket(url); } catch { scheduleReconnect(); return; }
            ws = sock;
            sock.onopen = () => {
                reconnectDelay = 1000;
                if (connectedBefore) handler({ type: "reconnected" });
                connectedBefore = true;
            };
            sock.onmessage = (event) => {
                // Only string control frames (broadcastJson) matter here. The DO
                // also sends a binary yjs syncStep1 on connect — ignore it.
                if (typeof event.data !== "string") return;
                let msg: any;
                try { msg = JSON.parse(event.data); } catch { return; }
                if (msg && typeof msg.type === "string") handler(msg as NoteEvent);
            };
            sock.onclose = () => { ws = null; if (!closed) scheduleReconnect(); };
            sock.onerror = () => { try { sock.close(); } catch {} };
        };

        const scheduleReconnect = () => {
            if (closed) return;
            reconnectDelay = Math.min(reconnectDelay * 2, 30000);
            reconnectTimer = setTimeout(connect, reconnectDelay);
        };

        connect();

        return () => {
            closed = true;
            clearTimeout(reconnectTimer);
            try { ws?.close(); } catch {}
            ws = null;
        };
    }
}
