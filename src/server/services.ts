import Database from "better-sqlite3";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { AuthService, folderShareKey } from "./auth-service";
import type { CommentActivity } from "./comment-guard";
import { blockFingerprint } from "./note-changes";
import { UserNotesService } from "./notes-service";
import { SocketHub } from "./realtime";
import { createStorage, type ObjectStorage } from "./storage";
import { withThumbnailKeys } from "../lib/media-image";

const MAINTENANCE_INTERVAL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_ANON_CLEANUP_DAYS = 14;
const MAX_OPEN_STORES = Math.max(8, Number(process.env.MAX_OPEN_STORES) || 64);

export class Services {
    readonly auth: AuthService;
    readonly storage: ObjectStorage;
    readonly hub: SocketHub;
    readonly dataDir: string;
    private readonly stores = new Map<string, UserNotesService>();
    private readonly purging = new Set<string>();
    private maintenanceTimer: ReturnType<typeof setInterval> | undefined;

    constructor(dataDir: string) {
        this.dataDir = dataDir;
        this.storage = createStorage(dataDir);
        this.hub = new SocketHub();
        this.auth = new AuthService(join(dataDir, "auth.db"), {
            onAnonymousLink: (anonymousUserId, targetUserId) => this.linkAnonymousAccount(anonymousUserId, targetUserId),
        });
    }

    private userDbPath(userId: string) {
        const safe = userId.replace(/[^a-zA-Z0-9_-]/g, "_");
        return join(this.dataDir, "users", `${safe}.db`);
    }

    isPurging(userId: string): boolean {
        return this.purging.has(userId);
    }

    store(userId: string): UserNotesService {
        if (this.purging.has(userId)) {
            throw Object.assign(new Error("Account is being deleted"), { statusCode: 410 });
        }
        let store = this.stores.get(userId);
        if (store) {
            // Refresh LRU position.
            this.stores.delete(userId);
            this.stores.set(userId, store);
            return store;
        }
        if (this.stores.size >= MAX_OPEN_STORES) {
            for (const [id, candidate] of this.stores) {
                if (candidate.isIdle()) {
                    candidate.shutdown();
                    this.stores.delete(id);
                    break;
                }
            }
        }
        store = new UserNotesService(this.userDbPath(userId), userId, this.storage, this.hub,
            noteId => this.auth.deleteNoteShares(userId, noteId));
        const opened = store;
        for (const id of this.auth.sharedSpaceIds(userId)) opened.preserveSharedSpace(id);
        store.hooks = {
            comments: (noteId, actorId, activity) => this.notifyComments(userId, opened, noteId, actorId, activity),
            folderMoved: (noteId, from, to) => {
                if (!this.auth.hasFolderShares(userId)) return;
                const before = opened.spaceOf(from);
                const after = opened.spaceOf(to);
                if (before) this.refreshFolderAccess(userId, before, [noteId]);
                if (after && after !== before) this.refreshFolderAccess(userId, after, [noteId]);
            },
            folderChanged: (folderId) => {
                if (!this.auth.hasFolderShares(userId)) return;
                const space = opened.spaceOf(folderId);
                if (!space) return;
                for (const id of this.auth.shareRecipients(userId, folderShareKey(space))) this.hub.notifyUser(id, { type: "shares-changed" });
            },
            folderDeleted: (folderId, noteIds) => {
                const key = folderShareKey(folderId);
                const recipients = this.auth.shareRecipients(userId, key);
                this.auth.deleteNoteShares(userId, key);
                for (const id of recipients) {
                    for (const noteId of noteIds) this.recheckAccess(userId, noteId, id);
                    this.hub.notifyUser(id, { type: "shares-changed" });
                }
            },
            left: (noteId, viewerId) => {
                if (this.isPurging(userId) || this.isPurging(viewerId)) return;
                const content = opened.liveContent(noteId);
                if (content !== null) this.auth.collaboration.seen(viewerId, userId, noteId, blockFingerprint(content));
            },
        };
        this.stores.set(userId, store);
        if (this.maintenanceTimer) {
            const opened = store;
            setTimeout(() => {
                if (this.stores.get(userId) === opened) this.cleanupMedia(opened);
            }, 30_000).unref?.();
        }
        return store;
    }

    private refreshFolderAccess(ownerId: string, folderId: string, noteIds: string[]) {
        for (const id of this.auth.shareRecipients(ownerId, folderShareKey(folderId))) {
            for (const noteId of noteIds) this.recheckAccess(ownerId, noteId, id);
            this.hub.notifyUser(id, { type: "shares-changed" });
        }
    }

    /** Makes live sockets reconnect when a person's access to a note changed. */
    recheckAccess(ownerId: string, noteId: string, userId: string) {
        if (userId === ownerId) return;
        for (const ws of this.hub.byNote(ownerId, noteId)) {
            const meta = this.hub.meta(ws);
            if (!meta || meta.userId !== userId || meta.permission === "revoked") continue;
            const email = this.auth.emailOf(userId);
            const store = this.store(ownerId);
            const folderId = store.spaceOf(store.getNoteMeta(noteId)?.folder_id);
            const grants = [this.auth.grantFor(noteId, ownerId, userId, email), folderId ? this.auth.grantFor(folderShareKey(folderId), ownerId, userId, email) : null].filter(Boolean);
            const link = meta.shareToken ? this.auth.shareByToken(meta.shareToken) : null;
            const linkOk = link && link.ownerId === ownerId && (link.noteId === noteId || (folderId && link.folderId === folderId));
            meta.permission = "revoked";
            try {
                if (grants.length || linkOk) ws.close(4000, "permission-changed");
                else ws.close(4403, "share-revoked");
            } catch {}
        }
    }

    private notifyComments(ownerId: string, store: UserNotesService, noteId: string, actorId: string, activity: CommentActivity[]) {
        const meta = store.getNoteMeta(noteId);
        if (!meta) return;
        const people = new Set([ownerId, ...this.auth.participants(ownerId, noteId, store.spaceOf(meta.folder_id)).map((p) => p.id)]);
        for (const item of activity) {
            const mentioned = new Set(item.mentions.filter((id) => people.has(id) && id !== actorId));
            const replied = new Set<string>();
            if (item.isNew) {
                for (const id of item.participants) if (people.has(id) && id !== actorId && !mentioned.has(id)) replied.add(id);
            }
            const send = (userId: string, kind: "mention" | "reply") => {
                const id = this.auth.collaboration.notify({ userId, kind, ownerId, noteId, actorId, threadId: item.threadId, excerpt: item.text });
                if (id) this.hub.notifyUser(userId, { type: "notification", id });
            };
            for (const id of mentioned) send(id, "mention");
            for (const id of replied) send(id, "reply");
        }
    }

    /** Test/operational visibility into the bounded store cache. */
    get openStoreCount(): number {
        return this.stores.size;
    }

    private readStorageKeys(dbPath: string): string[] {
        if (!existsSync(dbPath)) return [];
        let db: Database.Database | undefined;
        try {
            db = new Database(dbPath, { fileMustExist: true });
            const media = db.prepare("SELECT r2_key AS key FROM media").all() as { key: string }[];
            const versions = db.prepare(
                "SELECT data AS key FROM note_versions WHERE storage = 'r2'"
            ).all() as { key: string }[];
            return [...withThumbnailKeys(media.map((row) => row.key).filter(Boolean)), ...versions.map((row) => row.key).filter(Boolean)];
        } catch (e) {
            console.error(`Failed to read storage keys for ${dbPath}:`, e);
            return [];
        } finally {
            try { db?.close(); } catch {}
        }
    }

    private async linkAnonymousAccount(anonymousUserId: string, targetUserId: string): Promise<void> {
        if (!anonymousUserId || !targetUserId || anonymousUserId === targetUserId) return;
        if (this.purging.has(anonymousUserId) || this.purging.has(targetUserId)) {
            throw new Error("Account is being deleted");
        }
        const sourceDb = this.userDbPath(anonymousUserId);
        const hasSourceDb = existsSync(sourceDb);
        this.hub.closeStore(anonymousUserId, 1001, "account-linked");
        if (hasSourceDb) {
            let sourceStore = this.stores.get(anonymousUserId);
            if (!sourceStore) {
                sourceStore = new UserNotesService(sourceDb, anonymousUserId, this.storage, this.hub);
            }
            sourceStore.shutdown();
            this.stores.delete(anonymousUserId);
            this.store(targetUserId).mergeFrom(sourceDb, id => this.auth.sharesForNote(id, anonymousUserId).length > 0);
        }
        this.auth.linkAnonymousAccount(anonymousUserId, targetUserId);
        if (hasSourceDb) {
            for (const suffix of ["", "-wal", "-shm"]) {
                const file = `${sourceDb}${suffix}`;
                if (!existsSync(file)) continue;
                try {
                    rmSync(file, { force: true });
                } catch (e) {
                    console.error(`Failed to remove migrated anonymous database ${file}:`, e);
                }
            }
        }
    }

    private async removeUserData(userId: string): Promise<void> {
        const dbPath = this.userDbPath(userId);
        this.hub.closeStore(userId, 1001, "account-deleted");
        const store = this.stores.get(userId);
        let keys: string[];
        if (store) {
            keys = store.storageKeys();
            store.shutdown();
            this.stores.delete(userId);
        } else {
            keys = this.readStorageKeys(dbPath);
        }
        if (keys.length > 0) {
            for (let i = 0; i < keys.length; i += 1000) {
                try {
                    await this.storage.delete(keys.slice(i, i + 1000));
                } catch (e) {
                    console.error(`Failed to delete media objects for user ${userId}:`, e);
                }
            }
        }
        for (const suffix of ["", "-wal", "-shm"]) {
            const file = `${dbPath}${suffix}`;
            if (existsSync(file)) rmSync(file, { force: true });
        }
    }

    /** Delete a user's notes database and all media/version objects. */
    async purgeUserData(userId: string): Promise<void> {
        if (this.purging.has(userId)) return;
        this.purging.add(userId);
        try {
            await this.removeUserData(userId);
        } finally {
            this.purging.delete(userId);
        }
    }

    /** Atomically purge data and remove the account while blocking store re-creation. */
    async deleteUserAccount(userId: string): Promise<void> {
        if (this.purging.has(userId)) return;
        this.purging.add(userId);
        try {
            await this.removeUserData(userId);
            this.auth.deleteUser(userId);
        } finally {
            this.purging.delete(userId);
        }
    }

    async cleanupExpiredAnonymousUsers(): Promise<number> {
        const days = Number(process.env.ANON_CLEANUP_DAYS ?? DEFAULT_ANON_CLEANUP_DAYS);
        if (!Number.isFinite(days) || days <= 0) return 0;
        const now = Math.floor(Date.now() / 1000);
        const cutoff = now - Math.floor(days * 86_400);
        const ids = this.auth.purgeableAnonymousUsers(cutoff, now);
        let purged = 0;
        for (const id of ids) {
            try {
                await this.deleteUserAccount(id);
                purged++;
            } catch (e) {
                console.error(`Failed to purge expired anonymous user ${id}:`, e);
            }
        }
        if (purged > 0) console.log(`[maintenance] purged ${purged} expired anonymous account(s)`);
        return purged;
    }

    private cleanupMedia(store: UserNotesService) {
        void store.purgeExpiredTrash()
            .then(() => store.cleanupUnusedMedia())
            .catch((e) => console.error("[maintenance] cleanup failed:", e));
    }

    startMaintenance(): void {
        if (this.maintenanceTimer) return;
        const run = () => {
            void this.cleanupExpiredAnonymousUsers().catch((e) => console.error("[maintenance] anonymous cleanup failed:", e));
            try {
                this.auth.connections.cleanup();
            } catch (e) {
                console.error("[maintenance] AI connection cleanup failed:", e);
            }
            for (const store of this.stores.values()) this.cleanupMedia(store);
        };
        run();
        this.maintenanceTimer = setInterval(run, MAINTENANCE_INTERVAL_MS);
        this.maintenanceTimer.unref?.();
    }

    close(): void {
        if (this.maintenanceTimer) {
            clearInterval(this.maintenanceTimer);
            this.maintenanceTimer = undefined;
        }
        this.hub.closeAll(1001, "server-shutdown");
        for (const store of this.stores.values()) store.shutdown();
        this.stores.clear();
        this.auth.close();
    }
}
