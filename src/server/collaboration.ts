import type { SqliteHandle } from "./sqlite";

export type NotificationKind = "share" | "mention" | "reply" | "access_request" | "access_granted";

export type NotificationRow = {
    id: string;
    user_id: string;
    kind: NotificationKind;
    owner_id: string;
    note_id: string;
    folder_id: string | null;
    actor_id: string;
    thread_id: string | null;
    excerpt: string;
    permission: string | null;
    created_at: number;
    read_at: number | null;
};

const MAX_NOTIFICATIONS = 100;

/** In-app notifications, remembered collaborators and per-person reading positions. */
export class Collaboration {
    constructor(private readonly storage: SqliteHandle) {
        storage.sql.exec(`
            CREATE TABLE IF NOT EXISTS notification (
                id TEXT PRIMARY KEY NOT NULL,
                user_id TEXT NOT NULL,
                kind TEXT NOT NULL,
                owner_id TEXT NOT NULL,
                note_id TEXT NOT NULL DEFAULT '',
                folder_id TEXT,
                actor_id TEXT NOT NULL,
                thread_id TEXT,
                excerpt TEXT NOT NULL DEFAULT '',
                permission TEXT,
                created_at INTEGER NOT NULL DEFAULT (unixepoch()),
                read_at INTEGER
            );
            CREATE INDEX IF NOT EXISTS notification_user ON notification (user_id, created_at DESC);
            CREATE TABLE IF NOT EXISTS collaborator (
                user_id TEXT NOT NULL,
                other_id TEXT NOT NULL,
                used_at INTEGER NOT NULL DEFAULT (unixepoch()),
                PRIMARY KEY (user_id, other_id)
            );
            CREATE TABLE IF NOT EXISTS note_view (
                user_id TEXT NOT NULL,
                owner_id TEXT NOT NULL,
                note_id TEXT NOT NULL,
                seen_at INTEGER NOT NULL,
                blocks TEXT NOT NULL DEFAULT '',
                PRIMARY KEY (user_id, owner_id, note_id)
            );
            CREATE INDEX IF NOT EXISTS share_recipient ON "share" (shared_with_id);
            CREATE INDEX IF NOT EXISTS share_source ON "share" (source_token);
        `);
        storage.sql.exec(`INSERT OR IGNORE INTO collaborator (user_id, other_id, used_at)
            SELECT owner_id, shared_with_id, max(created_at) FROM "share"
            WHERE shared_with_id IS NOT NULL AND shared_with_id != owner_id GROUP BY owner_id, shared_with_id`);
    }

    notify(input: { userId: string; kind: NotificationKind; ownerId: string; noteId?: string; folderId?: string | null; actorId: string; threadId?: string | null; excerpt?: string; permission?: string | null }) {
        if (input.userId === input.actorId) return null;
        const { sql } = this.storage;
        const id = crypto.randomUUID();
        // Repeated activity on the same thread replaces the unread notice.
        if (input.threadId && (input.kind === "reply" || input.kind === "mention")) {
            sql.exec(`DELETE FROM notification WHERE user_id = ? AND owner_id = ? AND note_id = ? AND thread_id = ? AND read_at IS NULL AND kind IN ('reply', 'mention')`,
                input.userId, input.ownerId, input.noteId ?? "", input.threadId);
        }
        sql.exec(`INSERT INTO notification (id, user_id, kind, owner_id, note_id, folder_id, actor_id, thread_id, excerpt, permission)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            id, input.userId, input.kind, input.ownerId, input.noteId ?? "", input.folderId ?? null, input.actorId,
            input.threadId ?? null, (input.excerpt ?? "").slice(0, 160), input.permission ?? null);
        sql.exec(`DELETE FROM notification WHERE user_id = ? AND kind != 'access_request' AND id NOT IN
            (SELECT id FROM notification WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ${MAX_NOTIFICATIONS})`, input.userId, input.userId);
        return id;
    }

    list(userId: string): (NotificationRow & { actor_name: string | null; actor_image: string | null })[] {
        return this.storage.sql.exec(`SELECT n.*, u.name AS actor_name, u.image AS actor_image FROM notification n
            LEFT JOIN "user" u ON u.id = n.actor_id WHERE n.user_id = ?
            ORDER BY n.created_at DESC, n.rowid DESC LIMIT ${MAX_NOTIFICATIONS}`, userId).toArray();
    }

    get(id: string, userId: string): NotificationRow | null {
        return this.storage.sql.exec(`SELECT * FROM notification WHERE id = ? AND user_id = ?`, id, userId).toArray()[0] ?? null;
    }

    markRead(userId: string, id?: string) {
        if (id) this.storage.sql.exec(`UPDATE notification SET read_at = unixepoch() WHERE user_id = ? AND id = ? AND read_at IS NULL`, userId, id);
        else this.storage.sql.exec(`UPDATE notification SET read_at = unixepoch() WHERE user_id = ? AND read_at IS NULL`, userId);
    }

    markNoteRead(userId: string, ownerId: string, noteId: string) {
        this.storage.sql.exec(`UPDATE notification SET read_at = unixepoch() WHERE user_id = ? AND owner_id = ? AND note_id = ?
            AND read_at IS NULL AND kind != 'access_request'`, userId, ownerId, noteId);
    }

    remove(id: string) {
        this.storage.sql.exec(`DELETE FROM notification WHERE id = ?`, id);
    }

    pendingRequest(ownerId: string, noteId: string, actorId: string): NotificationRow | null {
        return this.storage.sql.exec(`SELECT * FROM notification WHERE user_id = ? AND kind = 'access_request' AND note_id = ? AND actor_id = ?`,
            ownerId, noteId, actorId).toArray()[0] ?? null;
    }

    requestsFor(ownerId: string, noteId: string) {
        return this.storage.sql.exec(`SELECT n.id, n.actor_id, n.permission, n.created_at, u.name AS actor_name, u.image AS actor_image
            FROM notification n JOIN "user" u ON u.id = n.actor_id
            WHERE n.user_id = ? AND n.kind = 'access_request' AND n.note_id = ? ORDER BY n.created_at`, ownerId, noteId).toArray();
    }

    pendingRequestCount(actorId: string): number {
        return (this.storage.sql.exec(`SELECT count(*) AS n FROM notification WHERE kind = 'access_request' AND actor_id = ?`, actorId).toArray()[0] as { n: number }).n;
    }

    remember(userId: string, otherId: string) {
        if (!userId || !otherId || userId === otherId) return;
        this.storage.sql.exec(`INSERT INTO collaborator (user_id, other_id, used_at) VALUES (?, ?, unixepoch())
            ON CONFLICT(user_id, other_id) DO UPDATE SET used_at = excluded.used_at`, userId, otherId);
    }

    recent(userId: string): { id: string; name: string; image: string | null }[] {
        return this.storage.sql.exec(`SELECT u.id, u.name, u.image FROM collaborator c JOIN "user" u ON u.id = c.other_id
            WHERE c.user_id = ? AND u.is_anonymous = 0 ORDER BY c.used_at DESC LIMIT 12`, userId).toArray();
    }

    knows(userId: string, otherId: string): boolean {
        return this.storage.sql.exec(`SELECT 1 FROM collaborator c JOIN "user" u ON u.id = c.other_id
            WHERE c.user_id = ? AND c.other_id = ? AND u.is_anonymous = 0`, userId, otherId).toArray().length > 0;
    }

    /** Records a visit and returns when this person last saw the note. */
    visit(userId: string, ownerId: string, noteId: string, blocks: string): { seen_at: number; blocks: string } | null {
        const previous = this.storage.sql.exec(`SELECT seen_at, blocks FROM note_view WHERE user_id = ? AND owner_id = ? AND note_id = ?`, userId, ownerId, noteId).toArray()[0] as { seen_at: number; blocks: string } | undefined;
        this.seen(userId, ownerId, noteId, blocks);
        return previous ?? null;
    }

    seen(userId: string, ownerId: string, noteId: string, blocks: string) {
        this.storage.sql.exec(`INSERT INTO note_view (user_id, owner_id, note_id, seen_at, blocks) VALUES (?, ?, ?, unixepoch(), ?)
            ON CONFLICT(user_id, owner_id, note_id) DO UPDATE SET seen_at = excluded.seen_at, blocks = excluded.blocks`, userId, ownerId, noteId, blocks);
    }

    forgetNote(ownerId: string, noteId: string) {
        this.storage.sql.exec(`DELETE FROM notification WHERE owner_id = ? AND note_id = ?`, ownerId, noteId);
        this.storage.sql.exec(`DELETE FROM note_view WHERE owner_id = ? AND note_id = ?`, ownerId, noteId);
    }

    forgetUser(userId: string) {
        const { sql } = this.storage;
        sql.exec(`DELETE FROM notification WHERE user_id = ? OR owner_id = ? OR actor_id = ?`, userId, userId, userId);
        sql.exec(`DELETE FROM collaborator WHERE user_id = ? OR other_id = ?`, userId, userId);
        sql.exec(`DELETE FROM note_view WHERE user_id = ? OR owner_id = ?`, userId, userId);
    }
}
