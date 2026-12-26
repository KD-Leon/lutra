import type { KernAdapter, Note, NoteVersion, NoteBranch, NoteTree, User, ResolvedUser, Folder, Share, SharedNote, OutgoingShare, Profile, MediaItem, SaveResult, SessionHandle, NoteEvent } from "./adapter";
import { authClient } from "./auth-client";
import { DEFAULT_WEB_URL, WEB_API_URL } from "./cloud-config";
import { isTauri } from "./platform";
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

async function getCachedNotes(): Promise<Note[]> {
    try {
        const db = await openCache();
        return await idbGet<Note[]>(db, "notes") ?? [];
    } catch { return []; }
}

async function setCachedNotes(notes: Note[]): Promise<void> {
    try {
        const db = await openCache();
        await idbPut(db, "notes", notes);
    } catch {}
}

async function getCachedFolders(): Promise<Folder[]> {
    try {
        const db = await openCache();
        return await idbGet<Folder[]>(db, "folders") ?? [];
    } catch { return []; }
}

async function setCachedFolders(folders: Folder[]): Promise<void> {
    try {
        const db = await openCache();
        await idbPut(db, "folders", folders);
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

function idbPut(db: IDBDatabase, key: string, value: any): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction("kv", "readwrite");
        const req = tx.objectStore("kv").put(value, key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
}

export class WebAdapter implements KernAdapter {
    /**
     * Base origin for all API calls. Empty string on web means same-origin
     * (cookies flow automatically). Subclasses (e.g. the Tauri mobile adapter,
     * whose webview runs on tauri://localhost) point this at the cloud origin.
     */
    protected apiBase = WEB_API_URL;

    /**
     * Extra headers merged into every API request. Web sends none — the session
     * rides on the same-origin cookie. Token-based clients override this to add
     * `X-Session-Token`.
     */
    protected async authHeaders(): Promise<Record<string, string>> {
        return {};
    }

    /**
     * Single choke point for every REST call so subclasses can re-target the
     * origin and inject auth. Behaviour on web is identical to a bare `fetch`.
     */
    protected async request(path: string, init?: RequestInit): Promise<Response> {
        const extra = await this.authHeaders();
        const requestInit: RequestInit = { credentials: "include", ...init };
        if (Object.keys(extra).length === 0) {
            return fetch(this.apiBase + path, requestInit);
        }
        const headers = new Headers(init?.headers);
        for (const [k, v] of Object.entries(extra)) headers.set(k, v);
        return fetch(this.apiBase + path, { ...requestInit, headers });
    }

    async getSession(): Promise<User | null> {
        try {
            const session = await authClient.getSession();
            return (session.data?.user as User) ?? null;
        } catch {
            // Offline — return cached local user so the app still renders
            return { id: "offline", name: t("auth.offlineUser") };
        }
    }

    async signIn(): Promise<User | null> {
        const res = await authClient.signIn.anonymous();
        return (res.data?.user as User) ?? null;
    }

    async signOut(): Promise<void> {
        await authClient.signOut();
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
        const cached = await getCachedNotes();
        return cached.map((n) => ({ ...n, content: "" }));
    }

    async getNotesList(): Promise<Note[]> {
        try {
            const res = await this.request("/api/notes/list");
            await assertOk(res, "errors.adapter.fetchNotes");
            const list: Note[] = ((await res.json()) as Note[]).map((n) => ({ ...n, content: "" }));
            const existing = await getCachedNotes();
            const contentById = new Map(existing.map((n) => [n.id, n.content]));
            setCachedNotes(list.map((n) => ({ ...n, content: contentById.get(n.id) ?? "" })));
            return list;
        } catch {
            return this.getCachedNotesList();
        }
    }

    async getNotes(): Promise<Note[]> {
        // Notes list without content is all the UI needs; the full-content
        // endpoint is only used by the desktop cloud merge.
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
            const cached = await getCachedNotes();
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
        try { indexedDB.deleteDatabase(`kern-${id}`); } catch {}
    }

    async getCachedFolders(): Promise<Folder[]> {
        return getCachedFolders();
    }

    async getFolders(): Promise<Folder[]> {
        try {
            const res = await this.request("/api/folders");
            await assertOk(res, "errors.adapter.fetchFolders");
            const folders: Folder[] = await res.json();
            setCachedFolders(folders);
            return folders;
        } catch {
            return getCachedFolders();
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

    /**
     * Auth suffix for media URLs. `<img src>` can't send an `X-Session-Token`
     * header, so token-based clients append a short-lived stream token via
     * `?st=...`. Web returns "" and relies on the same-origin cookie.
     */
    protected mediaQuery(): string {
        return "";
    }

    getMediaUrl(id: string): string {
        return `${this.apiBase}/api/media/${id}/file${this.mediaQuery()}`;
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
        const origin = typeof window !== "undefined" && !isTauri
            ? window.location.origin
            : DEFAULT_WEB_URL;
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

    /**
     * WS query string carrying auth. Web relies on the same-origin cookie sent
     * with the handshake, so it needs nothing. Token-based clients (mobile)
     * override this to append `&st=...` since a WebSocket handshake can't set
     * an `X-Session-Token` header and the `tauri://localhost` origin has no cookie.
     */
    protected async wsAuthQuery(): Promise<string> {
        return "";
    }

    subscribeToNoteEvents(handler: (evt: NoteEvent) => void): () => void {
        let ws: WebSocket | null = null;
        let closed = false;
        let reconnectDelay = 1000;
        let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

        const connect = async () => {
            if (closed) return;
            let authQuery = "";
            try { authQuery = await this.wsAuthQuery(); } catch {}
            if (closed) return;
            // Derive the ws origin AFTER auth resolves — mobile's apiBase can be
            // set while loading the token. Empty apiBase = same-origin web.
            const wsBase = this.apiBase
                ? this.apiBase.replace(/^http/, "ws")
                : `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}`;
            const url = `${wsBase}/api/sync?noteId=__events__${authQuery}`;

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
