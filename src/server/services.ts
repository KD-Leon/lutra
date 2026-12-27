import Database from "better-sqlite3";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { AuthService } from "./auth-service";
import { UserNotesService } from "./notes-service";
import { SocketHub } from "./realtime";
import { createStorage, type ObjectStorage } from "./storage";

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
        this.stores.set(userId, store);
        return store;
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
            return [...media, ...versions].map((row) => row.key).filter(Boolean);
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
            this.store(targetUserId).mergeFrom(sourceDb);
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

    startMaintenance(): void {
        if (this.maintenanceTimer) return;
        const run = () => {
            void this.cleanupExpiredAnonymousUsers().catch((e) => console.error("[maintenance] anonymous cleanup failed:", e));
            try {
                this.auth.connections.cleanup();
            } catch (e) {
                console.error("[maintenance] AI connection cleanup failed:", e);
            }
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
