import { documentCacheName } from "./account-cache";
import type { KernAdapter, Note, NoteVersion, NoteBranch, NoteTree, User, ResolvedUser, Folder, Share, SharedNote, OutgoingShare, Profile, MediaItem, SaveResult, SessionHandle, NoteEvent } from "./adapter";
import { authClient } from "./auth-client";
import { WEB_API_URL } from "./cloud-config";
import { t, type TranslationKey } from "@/i18n";

async function assertOk(res: Response, key: TranslationKey) {
    if (!res.ok) {
        // A 401 mid-session means the session cookie died under us. Tell the
        // auth layer to recover instead of letting every save silently loop.
        if (res.status === 401) {
            try { window.dispatchEvent(new CustomEvent("kern:auth-expired")); } catch {}
        }
        const err = new Error(`${t(key)}: ${res.status} ${res.statusText}`);
        (err as any).status = res.status;
        throw err;
    }
}

// IndexedDB-backed cache for the notes list so the PWA works offline
const IDB_STORE = "kern-pwa-cache";
const OFFLINE_OWNER = "lutra-offline-owner";

async function getCachedNotes(owner: string): Promise<Note[]> {
    if (!owner) return [];
    try {
        const db = await openCache();
        return await idbGet<Note[]>(db, `notes:${owner}`) ?? [];
    } catch { return []; }
}

async function setCachedNotes(owner: string, notes: Note[]): Promise<void> {
    if (!owner) return;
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
    if (!owner) return;
    try {
        const db = await openCache();
        await idbPut(db, `folders:${owner}`, folders);
    } catch {}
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
        const { error } = await authClient.signOut();
        if (error) throw new Error("Sign out failed");
        this.rememberOwner(null);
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
    }

    async getCachedNotesList(): Promise<Note[]> {
        const cached = await getCachedNotes(this.cacheOwner);
        return cached.map((n) => ({ ...n, content: "" }));
    }

    async getNotesList(): Promise<Note[]> {
        const owner = this.cacheOwner;
        try {
            const res = await this.request("/api/notes/list");
            await assertOk(res, "errors.adapter.fetchNotes");
            const list: Note[] = ((await res.json()) as Note[]).map((n) => ({ ...n, content: "" }));
            const existing = await getCachedNotes(owner);
            const contentById = new Map(existing.map((n) => [n.id, n.content]));
            setCachedNotes(owner, list.map((n) => ({ ...n, content: contentById.get(n.id) ?? "" })));
            return list;
        } catch {
            return this.getCachedNotesList();
        }
    }

    async getNotes(): Promise<Note[]> {
        return this.getNotesList();
    }

    async searchNotes(query: string, limit = 50): Promise<Note[]> {
        const q = query.trim();
        if (!q) return [];
        const params = new URLSearchParams({ q, limit: String(limit) });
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

    async saveNote(id: string, title: string, content: string, folderId?: string | null): Promise<SaveResult> {
        const body: Record<string, unknown> = { id, title, content, fromEditor: true };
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
    }

    async getCachedFolders(): Promise<Folder[]> {
        return getCachedFolders(this.cacheOwner);
    }

    async getFolders(): Promise<Folder[]> {
        const owner = this.cacheOwner;
        try {
            const res = await this.request("/api/folders");
            await assertOk(res, "errors.adapter.fetchFolders");
            const folders: Folder[] = await res.json();
            setCachedFolders(owner, folders);
            return folders;
        } catch {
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
    async createShare(noteId: string, opts: { email?: string; permission?: string }): Promise<{ id: string; shareToken: string }> {
        const res = await this.request("/api/shares", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ noteId, ...opts }),
        });
        await assertOk(res, "errors.adapter.createShare");
        return res.json();
    }

    async listShares(noteId: string): Promise<Share[]> {
        const res = await this.request(`/api/shares?noteId=${encodeURIComponent(noteId)}`);
        await assertOk(res, "errors.adapter.listShares");
        return res.json();
    }

    async changeLinkPermission(id: string, permission: "collab" | "view" | "edit"): Promise<void> {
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

    async getSharedByMe(): Promise<OutgoingShare[]> {
        const res = await this.request("/api/shared-by-me");
        await assertOk(res, "errors.adapter.listShares");
        return res.json();
    }

    // History (git-style versioning — server reconstructs content from patches)
    async getNoteHistory(noteId: string): Promise<NoteVersion[]> {
        const res = await this.request(`/api/notes/${noteId}/history`);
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

    // Branches
    async getBranches(noteId: string): Promise<NoteBranch[]> {
        const res = await this.request(`/api/notes/${noteId}/branches`);
        await assertOk(res, "errors.adapter.fetchBranches");
        return res.json();
    }

    async createBranch(noteId: string, name: string): Promise<NoteBranch> {
        const res = await this.request(`/api/notes/${noteId}/branches`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name }),
        });
        await assertOk(res, "errors.adapter.createBranch");
        return res.json();
    }

    async checkoutBranch(noteId: string, branchId: string): Promise<{ branch: string; content: string }> {
        const res = await this.request(`/api/notes/${noteId}/branches/checkout`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ branch_id: branchId }),
        });
        await assertOk(res, "errors.adapter.checkoutBranch");
        return res.json();
    }

    async deleteBranch(noteId: string, branchId: string): Promise<void> {
        const res = await this.request(`/api/notes/${noteId}/branches/${branchId}`, { method: "DELETE" });
        await assertOk(res, "errors.adapter.deleteBranch");
    }

    async mergeBranch(noteId: string, sourceBranchId: string): Promise<{ ok: boolean; source_branch: string }> {
        const res = await this.request(`/api/notes/${noteId}/branches/merge`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ source_branch_id: sourceBranchId }),
        });
        await assertOk(res, "errors.adapter.mergeBranch");
        return res.json();
    }

    async getNoteTree(noteId: string): Promise<NoteTree> {
        const res = await this.request(`/api/notes/${noteId}/tree`);
        await assertOk(res, "errors.adapter.fetchTree");
        return res.json();
    }

    // Media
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
        await assertOk(res, "errors.adapter.uploadMedia");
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
            sock.onopen = () => { reconnectDelay = 1000; };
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
