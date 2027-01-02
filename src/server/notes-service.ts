import { folderTree } from "../lib/folder-tree";
import { TRASH_RETENTION_DAYS } from "../lib/trash-retention";
import { tutorialBooks } from "./tutorials";
import { createHash } from "node:crypto";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import type { RawData, WebSocket as NodeWebSocket } from "ws";
import { applyPatch } from "../lib/diff";
import { DEFAULT_NOTE_TITLE, deriveNoteFields, isEmptyDoc, normalizeNoteTitle, withoutDuplicateTitleHeading } from "../lib/note-preview";
import { openSqlite, type SqliteHandle, type SqliteSql } from "./sqlite";
import type { ObjectStorage } from "./storage";
import { withThumbnailKeys } from "../lib/media-image";
import { SocketHub } from "./realtime";
import { commentActivity, commentSnapshot, touchesThreads, updateAllowed, type CommentActivity } from "./comment-guard";

export interface NoteHooks {
    comments?: (noteId: string, actorId: string, activity: CommentActivity[]) => void;
    folderMoved?: (noteId: string, from: string | null, to: string | null) => void;
    folderDeleted?: (folderId: string, noteIds: string[]) => void;
    folderChanged?: (folderId: string) => void;
    left?: (noteId: string, userId: string) => void;
}
import { bodyGroup, markDocTitleInitialized, readDocTitle, seedDocument, setDocTitle, spliceBlocks, stateSnapshot, syncDocTitleFromMeta } from "./note-document";

export class NoteChangedError extends Error {}

const MAX_NOTE_TITLE = 500;
export const UNUSED_MEDIA_GRACE_S = 7 * 24 * 60 * 60;

function mediaRefs(content: string): string[] {
    const ids = new Set<string>();
    for (const match of content.matchAll(/\/api\/media\/([a-zA-Z0-9_-]+)\/file/g)) ids.add(match[1]!.toLowerCase());
    return [...ids];
}

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

function rawToUint8Array(raw: RawData): Uint8Array {
    if (Buffer.isBuffer(raw)) return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    if (Array.isArray(raw)) {
        const buf = Buffer.concat(raw);
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    return new Uint8Array(raw as ArrayBuffer);
}

// Convert Yjs XML nodes to TipTap JSON format
function yNodeToTiptap(ynode: Y.XmlElement | Y.XmlText | Y.AbstractType<any>): any {
    if (ynode instanceof Y.XmlText) {
        return ynode.toDelta().map((op: any) => {
            if (typeof op.insert !== "string") return null;
            const node: any = { type: "text", text: op.insert };
            if (op.attributes && Object.keys(op.attributes).length > 0) {
                node.marks = Object.entries(op.attributes).map(([type, attrs]) => {
                    const mark: any = { type };
                    if (attrs && typeof attrs === "object" && Object.keys(attrs as object).length > 0) mark.attrs = attrs;
                    return mark;
                });
            }
            return node;
        }).filter(Boolean);
    }

    if (ynode instanceof Y.XmlElement) {
        const attrs = ynode.getAttributes();
        // NOTE: Y.XmlElement is NOT iterable — Array.from(ynode) yields
        // undefineds and silently serializes every node as empty. toArray()
        // is the real child accessor.
        const children = ynode.toArray().flatMap(child => {
            const result = yNodeToTiptap(child);
            return Array.isArray(result) ? result : [result];
        }).filter(Boolean);

        const node: any = { type: ynode.nodeName };
        if (Object.keys(attrs).length > 0) node.attrs = attrs;
        if (children.length > 0) node.content = children;
        return node;
    }

    return null;
}

export class UserNotesService {
    private readonly handle: SqliteHandle;
    private readonly sql: SqliteSql;
    private readonly docs = new Map<string, Y.Doc>();
    private readonly pendingBodyDeletions = new WeakSet<Y.Doc>();
    private readonly saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
    private readonly noteLocks = new Map<string, Promise<void>>();
    private readonly resettingNotes = new Set<string>();
    private readonly hub: SocketHub;
    private readonly bucket: ObjectStorage;
    private readonly awarenessMap = new Map<string, awarenessProtocol.Awareness>();
    private readonly clientIdsByWs = new Map<NodeWebSocket, Set<number>>();
    private readonly userId: string;
    private mediaCleanup: Promise<number> | null = null;
    private closed = false;
    hooks: NoteHooks = {};
    private readonly editors = new Map<string, Set<string>>();
    private readonly versionTimers = new Map<string, ReturnType<typeof setTimeout>>();

    constructor(dbPath: string, userId: string, storage: ObjectStorage, hub: SocketHub,
        private readonly deleteShares?: (noteId: string) => void) {
        this.userId = userId;
        this.bucket = storage;
        this.hub = hub;
        this.handle = openSqlite(dbPath);
        this.sql = this.handle.sql;
        {
            this.sql.exec(`
                CREATE TABLE IF NOT EXISTS notes (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL DEFAULT 'Untitled',
                    content TEXT NOT NULL DEFAULT '',
                    yjs_state BLOB,
                    folder_id TEXT,
                    sync_mode TEXT NOT NULL DEFAULT 'cloud',
                    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
                    updated_at INTEGER NOT NULL DEFAULT (unixepoch())
                )
            `);
            this.sql.exec(`
                CREATE TABLE IF NOT EXISTS folders (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    color TEXT NOT NULL DEFAULT '#8A8473',
                    description TEXT NOT NULL DEFAULT '',
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at INTEGER DEFAULT (unixepoch()),
                    updated_at INTEGER DEFAULT (unixepoch())
                )
            `);
            // Migrations for existing tables — only suppress "duplicate column" errors
            const migrate = (sql: string): boolean => {
                try { this.sql.exec(sql); return true; } catch (e: any) {
                    if (!e.message?.includes("duplicate column")) throw e;
                    return false;
                }
            };
            migrate("ALTER TABLE notes ADD COLUMN kind TEXT NOT NULL DEFAULT 'note'");
            const previewAdded = migrate("ALTER TABLE notes ADD COLUMN preview TEXT NOT NULL DEFAULT ''");
            // Flattened body text backing the full-text index. Kept as a plain
            // column (not derived at query time) so search never has to parse
            // TipTap JSON for every note.
            const searchTextAdded = migrate("ALTER TABLE notes ADD COLUMN search_text TEXT NOT NULL DEFAULT ''");
            if (previewAdded || searchTextAdded) {
                const rows = this.sql.exec("SELECT id, content FROM notes WHERE content != ''").toArray() as any[];
                for (const row of rows) {
                    const { preview, searchText } = deriveNoteFields(row.content as string);
                    this.sql.exec("UPDATE notes SET preview = ?, search_text = ? WHERE id = ?", preview, searchText, row.id);
                }
            }
            migrate("ALTER TABLE notes ADD COLUMN yjs_state BLOB");
            migrate("ALTER TABLE notes ADD COLUMN folder_id TEXT");
            migrate("ALTER TABLE notes ADD COLUMN sync_mode TEXT NOT NULL DEFAULT 'cloud'");
            migrate("ALTER TABLE notes ADD COLUMN published INTEGER NOT NULL DEFAULT 0");
            migrate("ALTER TABLE notes ADD COLUMN published_at INTEGER");
            migrate("ALTER TABLE notes ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0");
            migrate("ALTER TABLE notes ADD COLUMN favorite_at INTEGER");
            migrate("ALTER TABLE folders ADD COLUMN description TEXT NOT NULL DEFAULT ''");
            migrate("ALTER TABLE folders ADD COLUMN icon TEXT NOT NULL DEFAULT 'folder'");
            migrate("ALTER TABLE folders ADD COLUMN is_space INTEGER NOT NULL DEFAULT 0");
            migrate("ALTER TABLE folders ADD COLUMN space_id TEXT");
            migrate("ALTER TABLE folders ADD COLUMN parent_id TEXT");
            this.sql.exec("CREATE INDEX IF NOT EXISTS folders_space ON folders(space_id)");

            // Version history: checkpoints (full content) + patches (diffs)
            this.sql.exec(`
                CREATE TABLE IF NOT EXISTS note_versions (
                    id TEXT PRIMARY KEY,
                    note_id TEXT NOT NULL,
                    parent_id TEXT,
                    title TEXT NOT NULL,
                    is_checkpoint INTEGER NOT NULL DEFAULT 0,
                    data TEXT NOT NULL DEFAULT '',
                    created_by TEXT NOT NULL DEFAULT 'system',
                    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
                    FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
                )
            `);
            this.sql.exec(`CREATE INDEX IF NOT EXISTS idx_versions_note_time ON note_versions(note_id, created_at DESC)`);
            this.sql.exec(`CREATE INDEX IF NOT EXISTS idx_versions_parent ON note_versions(parent_id)`);
            migrate("ALTER TABLE note_versions ADD COLUMN kind TEXT NOT NULL DEFAULT 'manual'");
            migrate("ALTER TABLE note_versions ADD COLUMN summary TEXT");
            // 'sqlite' = legacy checkpoint/patch chain stored in `data`;
            // 'r2' = full snapshot in R2, `data` holds the object key
            migrate("ALTER TABLE note_versions ADD COLUMN storage TEXT NOT NULL DEFAULT 'sqlite'");
            migrate("ALTER TABLE note_versions ADD COLUMN content_hash TEXT");
            migrate("ALTER TABLE note_versions ADD COLUMN threads BLOB");
            migrate("ALTER TABLE note_versions ADD COLUMN authors TEXT");

            // Keep the last saved copy of each legacy draft out of autosave and retention cleanup.
            this.handle.db.transaction(() => {
                if (!migrate("ALTER TABLE note_versions ADD COLUMN archived INTEGER NOT NULL DEFAULT 0")) return;
                if (this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'note_branches'").toArray().length) {
                    this.sql.exec(`UPDATE note_versions SET archived = 1 WHERE id IN
                        (SELECT head_version_id FROM note_branches WHERE head_version_id IS NOT NULL)`);
                }
            })();
            migrate("ALTER TABLE notes ADD COLUMN deleted_at INTEGER");
            this.sql.exec("CREATE INDEX IF NOT EXISTS idx_active_artifacts ON notes(updated_at DESC, id DESC) WHERE deleted_at IS NULL AND kind = 'artifact'");
            this.sql.exec("CREATE INDEX IF NOT EXISTS idx_active_notes_recent ON notes(updated_at DESC, id DESC) WHERE deleted_at IS NULL");
            this.sql.exec("CREATE INDEX IF NOT EXISTS idx_active_notes_folder ON notes(folder_id, updated_at DESC, id DESC) WHERE deleted_at IS NULL");
            migrate("ALTER TABLE notes ADD COLUMN yjs_initialized_at INTEGER");
            migrate("ALTER TABLE notes ADD COLUMN published_content TEXT");
            migrate("ALTER TABLE notes ADD COLUMN published_title TEXT");
            migrate("ALTER TABLE notes ADD COLUMN published_folder TEXT");
            migrate("ALTER TABLE notes ADD COLUMN publication_id TEXT");
            this.sql.exec(`UPDATE notes SET published_content = content, published_title = title,
                published_folder = (SELECT name FROM folders WHERE id = notes.folder_id), publication_id = hex(randomblob(16))
                WHERE published = 1 AND deleted_at IS NULL AND publication_id IS NULL`);
            this.sql.exec("UPDATE notes SET published_title = title WHERE published = 1 AND deleted_at IS NULL AND published_title IS NULL");

            this.sql.exec(`
                CREATE TABLE IF NOT EXISTS edit_sessions (
                    id TEXT PRIMARY KEY,
                    note_id TEXT NOT NULL,
                    base_content TEXT NOT NULL DEFAULT '',
                    started_at INTEGER NOT NULL DEFAULT (unixepoch()),
                    last_edit_at INTEGER NOT NULL DEFAULT (unixepoch()),
                    finalized_at INTEGER
                )
            `);
            this.sql.exec(`CREATE INDEX IF NOT EXISTS idx_edit_sessions_note ON edit_sessions(note_id, finalized_at)`);

            this.sql.exec(`
                CREATE TABLE IF NOT EXISTS media (
                    id TEXT PRIMARY KEY,
                    type TEXT NOT NULL DEFAULT 'image',
                    filename TEXT NOT NULL,
                    r2_key TEXT NOT NULL,
                    mime_type TEXT NOT NULL,
                    size INTEGER NOT NULL DEFAULT 0,
                    width INTEGER,
                    height INTEGER,
                    published INTEGER NOT NULL DEFAULT 0,
                    caption TEXT,
                    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
                    updated_at INTEGER NOT NULL DEFAULT (unixepoch())
                )
            `);
            migrate("ALTER TABLE media ADD COLUMN caption TEXT");
            migrate("ALTER TABLE media ADD COLUMN orphaned_at INTEGER");
            // Notes trashed before retention existed get a full period from its start.
            this.sql.exec("CREATE TABLE IF NOT EXISTS store_meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL)");
            this.sql.exec("INSERT OR IGNORE INTO store_meta (key, value) VALUES ('trash_retention_since', unixepoch())");
            migrate("ALTER TABLE note_versions ADD COLUMN media_ids TEXT");
            // Full-text index over note bodies. `trigram` is the only tokenizer
            // that splits CJK (unicode61 treats a whole Chinese sentence as one
            // token), at the cost of ignoring queries shorter than 3 chars —
            // those fall back to LIKE in searchNotes().
            this.sql.exec("DROP TRIGGER IF EXISTS notes_fts_ai");
            this.sql.exec("DROP TRIGGER IF EXISTS notes_fts_au");
            this.sql.exec("DROP TRIGGER IF EXISTS notes_fts_ad");
            try {
                this.sql.exec("ALTER TABLE notes DROP COLUMN locked");
            } catch (e: any) {
                if (!e.message?.includes("no such column")) throw e;
            }
            const oldFts = this.sql.exec(
                "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'notes_fts'"
            ).toArray()[0] as { sql?: string } | undefined;
            if (oldFts?.sql && /UNINDEXED/i.test(oldFts.sql)) {
                this.sql.exec("DROP TABLE notes_fts");
            }
            this.sql.exec(`
                CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
                    title, body, tokenize='trigram'
                )
            `);
            // Rowid-aligned triggers: FTS deletes by primary key avoid scanning
            // an UNINDEXED column, and the UPDATE guard skips no-op rewrites.
            this.sql.exec(`
                CREATE TRIGGER IF NOT EXISTS notes_fts_ai AFTER INSERT ON notes BEGIN
                    INSERT INTO notes_fts(rowid, title, body)
                    VALUES (new.rowid, new.title, new.search_text);
                END
            `);
            this.sql.exec(`
                CREATE TRIGGER IF NOT EXISTS notes_fts_au AFTER UPDATE OF title, search_text ON notes
                WHEN old.title IS NOT new.title OR old.search_text IS NOT new.search_text
                BEGIN
                    DELETE FROM notes_fts WHERE rowid = old.rowid;
                    INSERT INTO notes_fts(rowid, title, body)
                    VALUES (new.rowid, new.title, new.search_text);
                END
            `);
            this.sql.exec(`
                CREATE TRIGGER IF NOT EXISTS notes_fts_ad AFTER DELETE ON notes BEGIN
                    DELETE FROM notes_fts WHERE rowid = old.rowid;
                END
            `);
            this.backfillSearchIndex();
        }
    }

    /**
     * Rebuilds the index when it is empty but rows exist — the state after the
     * FTS table is first created on a database that already holds notes, and
     * the state after a crash between a row write and its trigger. Cheap to
     * call on every boot: the counts match on the steady-state path.
     */
    private backfillSearchIndex() {
        const counts = this.sql.exec(
            "SELECT (SELECT count(*) FROM notes) AS rows, (SELECT count(*) FROM notes_fts) AS indexed"
        ).toArray()[0] as { rows: number; indexed: number } | undefined;
        if (!counts || counts.rows === counts.indexed) return;
        this.sql.exec("DELETE FROM notes_fts");
        this.sql.exec(`
            INSERT INTO notes_fts(rowid, title, body)
            SELECT rowid, title, search_text FROM notes
        `);
    }

    private getYDoc(noteId: string): Y.Doc {
        let doc = this.docs.get(noteId);
        if (doc) return doc;

        doc = new Y.Doc();
        const rows = this.sql.exec("SELECT title, yjs_state, content FROM notes WHERE id = ?", noteId).toArray();
        if (rows[0]?.yjs_state) {
            Y.applyUpdate(doc, new Uint8Array(rows[0].yjs_state as ArrayBuffer));
        }
        const content = rows[0]?.content;
        let seeded = false;
        if (content && (!doc.getXmlFragment("default").length ||
            (!isEmptyDoc(content) && isEmptyDoc(this.documentContent(doc) || "")))) {
            if (seedDocument(doc, content)) {
                seeded = true;
            }
        }

        const synced = syncDocTitleFromMeta(doc, rows[0]?.title as string | undefined);
        if (seeded || synced.changed) {
            const nextContent = this.documentContent(doc) ?? content ?? "";
            this.sql.exec("UPDATE notes SET title = ?, preview = ?, search_text = ?, content = ?, yjs_state = ?, yjs_initialized_at = unixepoch() WHERE id = ?",
                normalizeNoteTitle(synced.title) || DEFAULT_NOTE_TITLE,
                deriveNoteFields(nextContent).preview, deriveNoteFields(nextContent).searchText,
                nextContent, Y.encodeStateAsUpdate(doc), noteId);
        }

        doc.getXmlFragment("default").observeDeep((_, transaction) => {
            if (transaction.deleteSet.clients.size) this.pendingBodyDeletions.add(transaction.doc);
        });
        doc.on("afterTransaction", (transaction: Y.Transaction) => {
            const meta = transaction.origin && this.hub.meta(transaction.origin);
            if (!meta?.userId || meta.permission === "comment") return;
            const threads = doc!.share.get("threads");
            for (const type of transaction.changed.keys()) {
                let root: any = type;
                while (root._item) root = root._item.parent;
                if (root === threads) continue;
                this.trackEditor(noteId, meta.userId);
                return;
            }
        });
        doc.on("update", (update: Uint8Array, origin: any) => {
            // Broadcast to all connected clients except the sender.
            // origin is the WebSocket that caused this update (null for DB loads).
            if (origin) {
                const encoder = encoding.createEncoder();
                encoding.writeVarUint(encoder, MSG_SYNC);
                syncProtocol.writeUpdate(encoder, update);
                const msg = encoding.toUint8Array(encoder);
                for (const other of this.hub.byNote(this.userId, noteId)) {
                    if (other !== origin) {
                        try { other.send(msg); } catch { other.close(); }
                    }
                }
            }

            this.scheduleDocPersist(noteId, doc!, 500);
        });

        this.docs.set(noteId, doc);
        return doc;
    }

    private persistDocNow(noteId: string, doc: Y.Doc) {
        const state = Y.encodeStateAsUpdate(doc);
        const content = this.documentContent(doc);
        const title = normalizeNoteTitle(readDocTitle(doc)) || DEFAULT_NOTE_TITLE;
        const prevTitle = this.sql.exec("SELECT title FROM notes WHERE id = ?", noteId).toArray()[0]?.title as string | undefined;
        if (content && (!isEmptyDoc(content) || !prevTitle)) {
            // Real content: UPSERT so a brand-new note persists even when the HTTP
            // autosave never created the row (or failed, e.g. a transient 503).
            const fields = deriveNoteFields(content);
            this.sql.exec(
                `INSERT INTO notes (id, title, preview, search_text, content, yjs_state, yjs_initialized_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, unixepoch(), unixepoch())
                 ON CONFLICT(id) DO UPDATE SET
                   yjs_state = excluded.yjs_state,
                   content = excluded.content,
                   title = excluded.title,
                   preview = excluded.preview,
                   search_text = excluded.search_text,
                   yjs_initialized_at = COALESCE(notes.yjs_initialized_at, unixepoch()),
                   updated_at = unixepoch() WHERE notes.deleted_at IS NULL`,
                noteId, title, fields.preview, fields.searchText, content, state
            );
        } else if (content && this.pendingBodyDeletions.has(doc)) {
            // An empty starter document cannot clear stored text. Only a deletion
            // in the synchronized body can clear an existing draft and its index.
            this.sql.exec(
                `UPDATE notes SET title = ?, preview = '', search_text = '', content = ?, yjs_state = ?,
                 updated_at = unixepoch() WHERE id = ? AND deleted_at IS NULL AND yjs_initialized_at IS NOT NULL`,
                title, content, state, noteId
            );
        } else {
            this.sql.exec(
                "UPDATE notes SET title = ?, yjs_state = ?, yjs_initialized_at = COALESCE(yjs_initialized_at, unixepoch()), updated_at = unixepoch() WHERE id = ? AND deleted_at IS NULL",
                title, state, noteId
            );
        }
        this.pendingBodyDeletions.delete(doc);
        if (prevTitle !== title) {
            const row = this.getNote(noteId);
            if (row) this.broadcastNoteUpdate(row);
        }
    }

    private scheduleDocPersist(noteId: string, doc: Y.Doc, delayMs: number, attempt = 0) {
        const existing = this.saveTimers.get(noteId);
        if (existing) clearTimeout(existing);
        this.saveTimers.set(noteId, setTimeout(() => {
            this.saveTimers.delete(noteId);
            try {
                this.persistDocNow(noteId, doc);
            } catch (e) {
                console.error(`Failed to persist Yjs state for note ${noteId} (attempt ${attempt + 1}):`, e);
                // Don't drop the only copy of the user's edits on a transient
                // failure — re-arm with backoff. The in-memory doc is the sole
                // holder of this content until a persist succeeds.
                if (attempt < 5) this.scheduleDocPersist(noteId, doc, Math.min(500 * 2 ** attempt, 30000), attempt + 1);
            }
        }, delayMs));
    }

    // Consecutive autosave-session versions inside this window are amended in
    // place instead of appended, so tab-switch/idle churn doesn't flood history.
    private readonly SESSION_AMEND_WINDOW_S = 15 * 60;
    private readonly MAX_VERSIONS_PER_NOTE = 1000;

    private versionKey(noteId: string, versionId: string): string {
        return `versions/${this.userId}/${noteId}/${versionId}.json`;
    }

    private contentHash(content: string, threads: Uint8Array | null, title = ""): string {
        const hash = createHash("sha256").update(title).update("\0").update(content);
        if (threads) {
            const snapshot = new Y.Doc();
            Y.applyUpdate(snapshot, threads);
            const map = snapshot.getMap("threads").toJSON();
            if (Object.keys(map).length) hash.update("\0").update(JSON.stringify(map));
        }
        return hash.digest("hex");
    }

    private docTitleForNote(noteId: string): string {
        const live = this.docs.get(noteId);
        if (live) return readDocTitle(live);
        const row = this.getNote(noteId);
        return row?.title || DEFAULT_NOTE_TITLE;
    }

    private currentThreads(noteId: string) {
        const live = this.docs.get(noteId);
        if (live) return stateSnapshot(live);
        const row = this.sql.exec("SELECT title, yjs_state FROM notes WHERE id = ?", noteId).toArray()[0] as { title?: string; yjs_state?: ArrayBuffer } | undefined;
        if (!row?.yjs_state) return null;
        const doc = new Y.Doc();
        Y.applyUpdate(doc, new Uint8Array(row.yjs_state));
        if (readDocTitle(doc) !== (row.title ?? DEFAULT_NOTE_TITLE)) setDocTitle(doc, row.title ?? DEFAULT_NOTE_TITLE);
        return stateSnapshot(doc);
    }

    private async createVersion(noteId: string, title: string, content: string, createdBy = "system", kind = "manual", summary: string | null = null, threads = this.currentThreads(noteId)): Promise<string | null> {
        const hash = this.contentHash(content, threads, title);
        const head = this.sql.exec(
            `SELECT id, kind, storage, data, content_hash, created_at, archived, authors FROM note_versions
             WHERE note_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`, noteId
        ).toArray()[0];

        // Identical to head → nothing to record
        if (head?.content_hash && head.content_hash === hash) {
            if (kind === "session") this.editors.delete(noteId);
            return null;
        }
        const tracked = [...(this.editors.get(noteId) ?? [])];
        this.editors.delete(noteId);
        const authors = kind === "restore" ? [this.userId] : tracked.length ? tracked : kind === "session" ? [this.userId] : [];
        const previousAuthors: string[] = head?.authors ? JSON.parse(head.authors) : [];
        const sameAuthors = !previousAuthors.length || authors.every((id) => previousAuthors.includes(id));

        // Never amend a nonempty session snapshot with a blank autosave.
        if (kind === "session" && head && isEmptyDoc(content)) {
            let prevContent: string;
            try {
                prevContent = await this.reconstructVersion(head.id, noteId, { strict: true });
            } catch {
                return null;
            }
            if (!isEmptyDoc(prevContent)) return null;
        }

        const now = Math.floor(Date.now() / 1000);
        if (
            kind === "session" && head?.kind === "session" && head.storage === "r2" &&
            !head.archived && sameAuthors &&
            now - head.created_at < this.SESSION_AMEND_WINDOW_S
        ) {
            await this.bucket.put(head.data, content, { httpMetadata: { contentType: "application/json" } });
            this.sql.exec(
                "UPDATE note_versions SET title = ?, summary = ?, content_hash = ?, threads = ?, media_ids = ?, authors = ?, created_at = unixepoch() WHERE id = ?",
                title, summary, hash, threads, mediaRefs(content).join(","), JSON.stringify([...new Set([...previousAuthors, ...authors])]), head.id
            );
            return head.id;
        }

        const id = crypto.randomUUID();
        const key = this.versionKey(noteId, id);
        await this.bucket.put(key, content, { httpMetadata: { contentType: "application/json" } });
        try {
            this.sql.exec(
                "INSERT INTO note_versions (id, note_id, parent_id, title, is_checkpoint, data, created_by, kind, summary, storage, content_hash, threads, media_ids, authors) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, 'r2', ?, ?, ?, ?)",
                id, noteId, head?.id ?? null, title, key, createdBy, kind, summary, hash, threads, mediaRefs(content).join(","), authors.length ? JSON.stringify(authors) : null
            );
        } catch (e) {
            try { await this.bucket.delete(key); } catch {}
            throw e;
        }

        await this.pruneVersions(noteId);
        return id;
    }

    private trackEditor(noteId: string, author: string) {
        let editors = this.editors.get(noteId);
        if (!editors) this.editors.set(noteId, editors = new Set());
        editors.add(author);
        // Collaborators have no edit session of their own, so the server records their work.
        if (author === this.userId) return;
        clearTimeout(this.versionTimers.get(noteId));
        const timer = setTimeout(() => void this.recordCollaboratorVersion(noteId), 60_000);
        timer.unref?.();
        this.versionTimers.set(noteId, timer);
    }

    private async recordCollaboratorVersion(noteId: string) {
        const timer = this.versionTimers.get(noteId);
        if (!timer) return;
        clearTimeout(timer);
        this.versionTimers.delete(noteId);
        if (this.closed) return;
        try {
            await this.withNoteLock(noteId, async () => {
                if (this.closed) return;
                this.flushPendingSave(noteId);
                const note = this.getNote(noteId);
                if (!note || note.deleted_at) return;
                await this.createVersion(noteId, (note.title as string) || DEFAULT_NOTE_TITLE, (note.content as string) || "", "session", "session", "Editing session (collaborator)");
            });
        } catch (e) {
            console.error(`Failed to record a collaborator version for note ${noteId}:`, e);
        }
    }

    private async pruneVersions(noteId: string) {
        const stale = this.sql.exec(
            `SELECT id, data FROM note_versions WHERE note_id = ? AND archived = 0 AND storage = 'r2'
             ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ${this.MAX_VERSIONS_PER_NOTE}`, noteId
        ).toArray() as { id: string; data: string }[];
        if (stale.length === 0) return;
        for (let i = 0; i < stale.length; i += 500) {
            const batch = stale.slice(i, i + 500);
            this.sql.exec(
                `DELETE FROM note_versions WHERE id IN (${batch.map(() => "?").join(",")})`,
                ...batch.map((r) => r.id)
            );
            try {
                await this.bucket.delete(batch.map(row => row.data));
            } catch (e) {
                console.error(`Failed to delete pruned version objects for note ${noteId}:`, e);
            }
        }
    }

    // Delete all version data (rows + R2 objects) for a note. Used on permanent delete.
    private async deleteAllVersions(noteId: string) {
        const rows = this.sql.exec(
            "SELECT data FROM note_versions WHERE note_id = ? AND storage = 'r2'", noteId
        ).toArray() as any[];
        this.sql.exec("DELETE FROM note_versions WHERE note_id = ?", noteId);
        for (let i = 0; i < rows.length; i += 1000) {
            const keys = rows.slice(i, i + 1000).map((r) => r.data as string);
            try { await this.bucket.delete(keys); } catch (e) {
                console.error(`Failed to delete version objects for note ${noteId}:`, e);
            }
        }
    }

    private beginEditSession(noteId: string): { sessionId: string } {
        const note = this.getNote(noteId);
        const sessionId = crypto.randomUUID();
        // base_content only needs to answer "did the note change?", so keep a
        // hash instead of a full snapshot. Finalized rows are dead weight; prune
        // them (and abandoned sessions older than 30 days) whenever a new
        // session starts instead of letting the table grow forever.
        this.sql.exec(
            "DELETE FROM edit_sessions WHERE note_id = ? AND (finalized_at IS NOT NULL OR started_at < unixepoch() - 2592000)",
            noteId
        );
        this.sql.exec(
            "INSERT INTO edit_sessions (id, note_id, base_content) VALUES (?, ?, ?)",
            sessionId, noteId, this.contentHash(note?.content || "", this.currentThreads(noteId), note?.title || "")
        );
        return { sessionId };
    }

    private async finalizeEditSession(noteId: string, sessionId: string, reason = "finalize"): Promise<{ versionId?: string }> {
        const session = this.sql.exec(
            "SELECT id, base_content FROM edit_sessions WHERE id = ? AND note_id = ? AND finalized_at IS NULL",
            sessionId, noteId
        ).toArray()[0] as any;
        if (!session) return {};

        const note = this.getNote(noteId);
        const currentContent = (note?.content as string) || "";
        const currentTitle = (note?.title as string) || DEFAULT_NOTE_TITLE;
        if (!note || this.contentHash(currentContent, this.currentThreads(noteId), currentTitle) === (session.base_content || "")) {
            this.sql.exec("DELETE FROM edit_sessions WHERE id = ?", sessionId);
            return {};
        }

        const versionId = await this.createVersion(
            noteId,
            currentTitle,
            currentContent,
            "session",
            "session",
            `Editing session (${reason})`
        ) || undefined;
        this.sql.exec("DELETE FROM edit_sessions WHERE id = ?", sessionId);
        return { versionId };
    }

    // strict: throw on R2 read errors instead of degrading to "" — used where
    // the caller must distinguish "genuinely empty" from "couldn't read".
    private async reconstructVersion(versionId: string, noteId: string, opts?: { strict?: boolean }): Promise<string> {
        // New-style versions are full snapshots in R2
        const head = this.sql.exec(
            "SELECT storage, data FROM note_versions WHERE id = ?", versionId
        ).toArray()[0] as any;
        if (head?.storage === "r2") {
            try {
                const obj = await this.bucket.get(head.data);
                if (obj) return await obj.text();
                if (opts?.strict) throw new Error(`Version object missing: ${head.data}`);
            } catch (e) {
                console.error(`Failed to read version object ${head.data}:`, e);
                if (opts?.strict) throw e;
            }
            return "";
        }

        // Legacy versions: walk the checkpoint + patch chain in SQLite
        const chain: { id: string; data: string; is_checkpoint: number; parent_id: string | null }[] = [];
        let currentId: string | null = versionId;

        while (currentId) {
            const row = this.sql.exec(
                "SELECT id, data, is_checkpoint, parent_id, storage FROM note_versions WHERE id = ?", currentId
            ).toArray()[0] as any;
            if (!row || row.storage === "r2") break;
            chain.unshift(row);
            if (row.is_checkpoint) break;
            currentId = row.parent_id;
        }

        if (chain.length === 0) return '';
        if (!chain[0].is_checkpoint) {
            const note = this.getNote(noteId);
            return (note?.content as string) || '';
        }

        let content = chain[0].data;
        for (let i = 1; i < chain.length; i++) {
            content = applyPatch(content, chain[i].data);
        }
        return content;
    }

    /** Serialize read-modify-write mutations for one note. */
    private async withNoteLock<T>(noteId: string, fn: () => Promise<T>): Promise<T> {
        const previous = this.noteLocks.get(noteId) || Promise.resolve();
        let release!: () => void;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        const tail = previous.catch(() => {}).then(() => gate);
        this.noteLocks.set(noteId, tail);
        await previous.catch(() => {});
        try {
            return await fn();
        } finally {
            release();
            if (this.noteLocks.get(noteId) === tail) this.noteLocks.delete(noteId);
        }
    }

    /** Flush live edits and fence off sockets while a destructive mutation runs. */
    private beginNoteMutation(noteId: string, reason: "content-reset" | "deleted" = "content-reset") {
        this.flushPendingSave(noteId);
        this.resettingNotes.add(noteId);
        this.resetNoteSync(noteId, reason);
    }

    private endNoteMutation(noteId: string) {
        this.resettingNotes.delete(noteId);
    }

    /** Evict Yjs doc, cancel save timer, and close all WS connections for a note. */
    private resetNoteSync(noteId: string, reason: "content-reset" | "deleted" = "content-reset") {
        const doc = this.docs.get(noteId);
        if (doc) this.docs.delete(noteId);
        const timer = this.saveTimers.get(noteId);
        if (timer) { clearTimeout(timer); this.saveTimers.delete(noteId); }
        // Close all WebSocket connections for this note so clients can't
        // push stale Yjs state back into a freshly created doc
        this.hub.closeNote(this.userId, noteId, reason === "deleted" ? 4403 : 4000, reason);
        const awareness = this.awarenessMap.get(noteId);
        if (awareness) {
            awareness.destroy();
            this.awarenessMap.delete(noteId);
        }
    }

    /** Whether this store can be closed without losing pending work. */
    isIdle(): boolean {
        return this.hub.byStore(this.userId).length === 0
            && this.saveTimers.size === 0
            && this.noteLocks.size === 0
            && this.versionTimers.size === 0
            && this.resettingNotes.size === 0;
    }

    isNoteResetting(noteId: string): boolean {
        return this.resettingNotes.has(noteId);
    }

    private extractMediaIds(content: string): string[] {
        const ids = new Set<string>();
        const re = /\/api\/media\/([a-f0-9-]+)\/file/gi;
        let match: RegExpExecArray | null;
        while ((match = re.exec(content)) !== null) ids.add(match[1].toLowerCase());
        return [...ids];
    }

    private purgeTrashedNote(id: string): Promise<boolean> {
        return this.withNoteLock(id, async () => {
            if (!this.isTrashed(id)) return false;
            this.beginNoteMutation(id, "deleted");
            try {
                this.deleteShares?.(id);
                this.sql.exec("DELETE FROM notes WHERE id = ?", id);
                this.syncPublishedMediaFlags();
            } finally {
                this.endNoteMutation(id);
            }
            await this.deleteAllVersions(id);
            return true;
        });
    }

    /** Permanently deletes notes that have been in the trash longer than the retention period. */
    async purgeExpiredTrash(now = Math.floor(Date.now() / 1000)): Promise<number> {
        const since = (this.sql.exec("SELECT value FROM store_meta WHERE key = 'trash_retention_since'").toArray()[0] as { value: number }).value;
        const cutoff = now - TRASH_RETENTION_DAYS * 86_400;
        if (since > cutoff) return 0;
        const expired = this.sql.exec("SELECT id FROM notes WHERE deleted_at IS NOT NULL AND deleted_at <= ?", cutoff).toArray() as { id: string }[];
        let purged = 0;
        for (const { id } of expired) {
            if (this.closed) break;
            if (await this.purgeTrashedNote(id)) purged++;
        }
        return purged;
    }

    mediaUsage(): number {
        return (this.sql.exec("SELECT COALESCE(SUM(size), 0) AS used FROM media").toArray()[0] as { used: number }).used;
    }

    /**
     * Removes media that no note, trash entry or saved version uses any more.
     * Unused media is kept for a grace period so undo and offline edits can bring it back.
     */
    cleanupUnusedMedia(now = Math.floor(Date.now() / 1000)): Promise<number> {
        this.mediaCleanup ??= this.runMediaCleanup(now).finally(() => { this.mediaCleanup = null; });
        return this.mediaCleanup;
    }

    private async indexVersionMedia(): Promise<boolean> {
        const unindexed = this.sql.exec("SELECT id, note_id FROM note_versions WHERE media_ids IS NULL").toArray() as { id: string; note_id: string }[];
        for (const version of unindexed) {
            // An unreadable snapshot might hold an image, so nothing is removed this round.
            const content = await this.reconstructVersion(version.id, version.note_id, { strict: true });
            if (this.closed) return false;
            this.sql.exec("UPDATE note_versions SET media_ids = ? WHERE id = ? AND media_ids IS NULL", mediaRefs(content).join(","), version.id);
        }
        return true;
    }

    private mediaUsedByNotes(): Set<string> {
        const used = new Set<string>();
        const collect = (content: string | null | undefined) => {
            if (content) for (const id of mediaRefs(content)) used.add(id);
        };
        for (const row of this.sql.exec("SELECT content, published_content, yjs_state FROM notes").toArray() as { content: string; published_content: string | null; yjs_state: Uint8Array | null }[]) {
            collect(row.content);
            collect(row.published_content);
            // Yjs keeps attribute strings as plain UTF-8, so the saved state is checked as well.
            if (row.yjs_state) collect(Buffer.from(row.yjs_state.buffer, row.yjs_state.byteOffset, row.yjs_state.byteLength).toString("latin1"));
        }
        for (const doc of this.docs.values()) collect(this.documentContent(doc));
        return used;
    }

    /** What a manual cleanup can free: unused media, and media only history versions still hold. */
    private reclaimableMedia(now: number) {
        const used = this.mediaUsedByNotes();
        const media = this.sql.exec("SELECT id, r2_key, size, published, created_at FROM media").toArray() as
            { id: string; r2_key: string; size: number; published: number; created_at: number }[];
        const candidates = new Map<string, typeof media[number]>();
        for (const item of media) {
            const id = item.id.toLowerCase();
            // A fresh upload may not have reached its note yet.
            if (item.published || used.has(id) || now - item.created_at < 60) continue;
            candidates.set(id, item);
        }
        const versions = this.sql.exec("SELECT id, note_id, data, storage, media_ids FROM note_versions WHERE media_ids != ''").toArray() as
            { id: string; note_id: string; data: string; storage: string; media_ids: string }[];
        const pinned = new Set<string>();
        for (const version of versions) {
            // Legacy patch chains cannot be removed one by one.
            if (version.storage !== "r2") for (const id of version.media_ids.split(",")) pinned.add(id);
        }
        for (const id of pinned) candidates.delete(id);
        const held = new Set<string>();
        const staleVersions = versions.filter((version) => {
            const ids = version.media_ids.split(",").filter((id) => candidates.has(id));
            for (const id of ids) held.add(id);
            return ids.length > 0;
        });
        const unused = [...candidates].filter(([id]) => !held.has(id)).map(([, item]) => item);
        const history = [...held].map((id) => candidates.get(id)!);
        return { unused, history, staleVersions };
    }

    async storageBreakdown(now = Math.floor(Date.now() / 1000)) {
        for (const noteId of [...this.saveTimers.keys()]) this.flushPendingSave(noteId);
        if (!(await this.indexVersionMedia())) return { unused: 0, history: 0, versions: 0 };
        const { unused, history, staleVersions } = this.reclaimableMedia(now);
        const total = (items: { size: number }[]) => items.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
        return { unused: total(unused), history: total(history), versions: staleVersions.length };
    }

    /** Frees storage right away. With `includeHistory`, versions holding otherwise unused media go too. */
    async freeStorage(includeHistory: boolean, now = Math.floor(Date.now() / 1000)): Promise<number> {
        while (this.mediaCleanup) await this.mediaCleanup.catch(() => 0);
        for (const noteId of [...this.saveTimers.keys()]) this.flushPendingSave(noteId);
        if (!(await this.indexVersionMedia())) return 0;
        const { unused, history, staleVersions } = this.reclaimableMedia(now);
        const removed = includeHistory ? [...unused, ...history] : unused;
        const versions = includeHistory ? staleVersions : [];
        this.handle.db.transaction(() => {
            for (const version of versions) this.sql.exec("DELETE FROM note_versions WHERE id = ?", version.id);
            for (const item of removed) this.sql.exec("DELETE FROM media WHERE id = ?", item.id);
        })();
        for (const item of removed) this.broadcastJson({ type: "media-deleted", id: item.id });
        const keys = [...withThumbnailKeys(removed.map((item) => item.r2_key)), ...versions.map((version) => version.data)];
        for (let i = 0; i < keys.length; i += 1000) {
            await this.bucket.delete(keys.slice(i, i + 1000)).catch((e) => console.error("Failed to delete freed storage objects:", e));
        }
        return removed.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
    }

    private async runMediaCleanup(now: number): Promise<number> {
        if (!this.sql.exec("SELECT 1 FROM media LIMIT 1").toArray().length) return 0;
        if (!(await this.indexVersionMedia())) return 0;
        const used = this.mediaUsedByNotes();
        for (const row of this.sql.exec("SELECT media_ids FROM note_versions WHERE media_ids != ''").toArray() as { media_ids: string }[]) {
            for (const id of row.media_ids.split(",")) used.add(id);
        }

        const media = this.sql.exec("SELECT id, r2_key, published, orphaned_at FROM media").toArray() as { id: string; r2_key: string; published: number; orphaned_at: number | null }[];
        const removed: typeof media = [];
        this.handle.db.transaction(() => {
            for (const item of media) {
                if (item.published || used.has(item.id.toLowerCase())) {
                    if (item.orphaned_at !== null) this.sql.exec("UPDATE media SET orphaned_at = NULL WHERE id = ?", item.id);
                } else if (item.orphaned_at === null) {
                    this.sql.exec("UPDATE media SET orphaned_at = ? WHERE id = ?", now, item.id);
                } else if (now - item.orphaned_at >= UNUSED_MEDIA_GRACE_S) {
                    this.sql.exec("DELETE FROM media WHERE id = ?", item.id);
                    removed.push(item);
                }
            }
        })();
        if (!removed.length) return 0;
        for (const item of removed) this.broadcastJson({ type: "media-deleted", id: item.id });
        await this.bucket.delete(withThumbnailKeys(removed.map((item) => item.r2_key)))
            .catch((e) => console.error("Failed to delete unused media objects:", e));
        return removed.length;
    }

    /** Keep media publication aligned with the published, non-deleted notes that reference it. */
    private syncPublishedMediaFlags() {
        const notes = this.sql.exec("SELECT published_content AS content FROM notes WHERE published = 1 AND deleted_at IS NULL").toArray() as { content?: string }[];
        const referenced = new Set<string>();
        for (const note of notes) {
            for (const id of this.extractMediaIds(note.content || "")) referenced.add(id);
        }
        const media = this.sql.exec("SELECT id, published FROM media").toArray() as { id: string; published: number }[];
        for (const item of media) {
            const want = referenced.has(item.id.toLowerCase()) ? 1 : 0;
            if (item.published !== want) {
                this.sql.exec("UPDATE media SET published = ?, updated_at = unixepoch() WHERE id = ?", want, item.id);
            }
        }
    }

    private flushPendingSave(noteId: string, lastConnection = false) {
        const timer = this.saveTimers.get(noteId);
        if (!timer) return;
        clearTimeout(timer);
        this.saveTimers.delete(noteId);
        const doc = this.docs.get(noteId);
        if (!doc) return;
        // Full persist (yjs_state + content + title), not just yjs_state —
        // otherwise the content column lags the final typing burst, and
        // anything that snapshots or backs up from the column (restore,
        // session finalize) captures stale content while
        // yjs_state gets nulled — permanently losing the burst.
        try {
            this.persistDocNow(noteId, doc);
        } catch (e) {
            this.scheduleDocPersist(noteId, doc, 500);
            if (!lastConnection) throw e;
            console.error(`Failed to flush pending save for note ${noteId}:`, e);
        }
    }

    /** Current state of a note, including edits that are still being typed. */
    moveNote(noteId: string, folderId: string | null) {
        const from = (this.getNote(noteId)?.folder_id as string | null) ?? null;
        this.sql.exec("UPDATE notes SET folder_id = ?, updated_at = unixepoch() WHERE id = ?", folderId, noteId);
        if (from !== folderId) this.hooks.folderMoved?.(noteId, from, folderId);
        const note = this.getNote(noteId);
        if (note) this.broadcastNoteUpdate(note);
    }

    readLiveNote(noteId: string): { title: string; content: string; updated_at: number } | null {
        this.flushPendingSave(noteId);
        const note = this.getNote(noteId);
        if (!note || note.deleted_at) return null;
        const live = this.docs.get(noteId);
        let content = (note.content as string) || "";
        let title = normalizeNoteTitle(note.title as string) || DEFAULT_NOTE_TITLE;
        if (live) {
            content = this.documentContent(live) ?? "";
            title = normalizeNoteTitle(readDocTitle(live)) || DEFAULT_NOTE_TITLE;
        } else {
            // Mirror what opening the note would produce, without writing to it.
            const doc = new Y.Doc();
            const state = this.sql.exec("SELECT yjs_state FROM notes WHERE id = ?", noteId).toArray()[0]?.yjs_state as ArrayBuffer | null;
            if (state) Y.applyUpdate(doc, new Uint8Array(state));
            if (content && (!doc.getXmlFragment("default").length || (!isEmptyDoc(content) && isEmptyDoc(this.documentContent(doc) || "")))) seedDocument(doc, content);
            syncDocTitleFromMeta(doc, note.title as string);
            content = this.documentContent(doc) ?? "";
            title = normalizeNoteTitle(readDocTitle(doc)) || DEFAULT_NOTE_TITLE;
            doc.destroy();
        }
        return { title, content, updated_at: note.updated_at as number };
    }

    /**
     * Change a note through its live document, so open editors update in place.
     * The previous state is kept in version history.
     */
    editLiveNote<T>(noteId: string, edit: (current: { title: string; blocks: any[] }) => { title?: string; splices: { index: number; remove: number; insert: unknown[] }[]; result: T }, folderId?: string): Promise<T | null> {
        return this.withNoteLock(noteId, async () => {
            const before = this.readLiveNote(noteId);
            if (!before) return null;
            const wasOpen = this.docs.has(noteId);
            const doc = this.getYDoc(noteId);
            try {
                const snapshot = () => {
                    const content = this.documentContent(doc) ?? "";
                    const top = content ? JSON.parse(content).content as any[] : [];
                    const group = top.find(node => node.type === "blockGroup");
                    return { content, blocks: (group?.content ?? []) as any[] };
                };
                const current = snapshot();
                const title = normalizeNoteTitle(readDocTitle(doc)) || DEFAULT_NOTE_TITLE;
                const top = current.content ? JSON.parse(current.content).content as any[] : [];
                if (top.length > 1 || (top.length === 1 && top[0].type !== "blockGroup") ||
                    (top.length && (doc.getXmlFragment("default").get(0) as Y.XmlElement).length !== current.blocks.length)) {
                    throw new Error("Unsupported note layout");
                }
                if (folderId && this.getNoteMeta(noteId)?.folder_id !== folderId) throw new NoteChangedError();
                const plan = edit({ title, blocks: current.blocks });
                if (plan.title === undefined && !plan.splices.length) return plan.result;

                await this.createVersion(noteId, title, current.content || before.content, "auto-backup", "backup", "Auto-backup before AI edit");
                // Someone may have typed while the backup was written.
                if ((folderId && this.getNoteMeta(noteId)?.folder_id !== folderId) ||
                    (this.documentContent(doc) ?? "") !== current.content ||
                    (normalizeNoteTitle(readDocTitle(doc)) || DEFAULT_NOTE_TITLE) !== title) throw new NoteChangedError();
                doc.transact(() => {
                    if (plan.title !== undefined) setDocTitle(doc, plan.title);
                    if (plan.splices.length) spliceBlocks(bodyGroup(doc), plan.splices);
                }, "mcp");
                this.flushPendingSave(noteId);
                const note = this.getNote(noteId);
                if (note) this.broadcastNoteUpdate(note);
                return plan.result;
            } finally {
                if (!wasOpen && !this.hub.byNote(this.userId, noteId).length && !this.saveTimers.has(noteId)) this.docs.delete(noteId);
            }
        });
    }

    async fetch(request: Request): Promise<Response> {
        const url = new URL(request.url);
        const path = url.pathname;

        // Folder routes
        if (request.method === "GET" && path === "/folders") {
            return Response.json(
                this.sql.exec("SELECT id, name, color, description, icon, sort_order, created_at, updated_at, is_space, space_id, parent_id FROM folders ORDER BY sort_order, created_at").toArray()
            );
        }
        if (request.method === "POST" && path === "/folders") {
            const body = (await request.json()) as { id: string; name: string; color?: string; description?: string; icon?: string; sort_order?: number; is_space?: number; parent_id?: string | null; space_id?: string | null };
            if (typeof body.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(body.id) || typeof body.name !== "string" || !body.name.trim() || ![undefined, 0, 1].includes(body.is_space)) return new Response("Invalid folder", { status: 400 });
            const existing = this.sql.exec("SELECT parent_id, space_id, is_space FROM folders WHERE id = ?", body.id).toArray()[0];
            const space = existing ? existing.space_id : body.space_id ?? null;
            if (existing && body.space_id !== undefined && body.space_id !== space) return new Response("Space mismatch", { status: 400 });
            const parent = body.parent_id === undefined ? existing?.parent_id ?? null : body.parent_id;
            if (parent !== null) {
                if (typeof parent !== "string" || body.is_space || existing?.is_space) return new Response("Invalid parent", { status: 400 });
                const rows = this.sql.exec("SELECT id, parent_id FROM folders WHERE is_space = 0 AND space_id IS ?", space).toArray() as { id: string; parent_id: string | null }[];
                if (!folderTree(rows).accepts(body.id, parent)) return new Response("Invalid folder hierarchy", { status: 400 });
            }
            if (space !== null && (typeof space !== "string" || body.is_space || !this.isSpace(space))) return new Response("Invalid space", { status: 400 });
            if (body.is_space && (!body.name?.trim() || body.name.length > 100 || this.getFolder(body.id) && !this.isSpace(body.id))) return new Response("Invalid space", { status: 400 });
            this.sql.exec(
                `INSERT INTO folders (id, name, color, description, icon, sort_order, updated_at, is_space, space_id, parent_id) VALUES (?, ?, ?, ?, COALESCE(?, 'folder'), ?, unixepoch(), ?, ?, ?)
                 ON CONFLICT(id) DO UPDATE SET parent_id = excluded.parent_id, name = excluded.name, color = excluded.color, description = excluded.description, icon = COALESCE(?, folders.icon), sort_order = excluded.sort_order, updated_at = unixepoch()`,
                body.id, body.name, body.color || "#8A8F98", body.description || "", body.icon ?? null, body.sort_order ?? 0, body.is_space === 1 ? 1 : 0, space, parent, body.icon ?? null
            );
            this.broadcastJson({ type: "folders-changed" });
            this.hooks.folderChanged?.(body.id);
            return Response.json({ ok: true });
        }
        if (request.method === "PUT" && path === "/folders/order") {
            const { ids } = (await request.json()) as { ids?: unknown };
            if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")) return new Response("Invalid order", { status: 400 });
            this.handle.db.transaction(() => {
                ids.forEach((id, index) => this.sql.exec("UPDATE folders SET sort_order = ? WHERE id = ?", index, id));
            })();
            this.broadcastJson({ type: "folders-changed" });
            return Response.json({ ok: true });
        }
        if (request.method === "DELETE" && path.startsWith("/folders/")) {
            const id = path.slice("/folders/".length);
            if (this.isSpace(id)) return new Response("Space deletion is not supported", { status: 409 });
            if (this.sql.exec("SELECT 1 FROM folders WHERE parent_id = ? LIMIT 1", id).toArray().length) return new Response("Move subfolders first", { status: 409 });
            const parent = this.spaceOf(id);
            const members = this.folderNoteIds(id);
            this.sql.exec("UPDATE notes SET folder_id = ? WHERE folder_id = ?", parent, id);
            this.sql.exec("DELETE FROM folders WHERE id = ?", id);
            this.hooks.folderDeleted?.(id, members);
            if (parent) this.hooks.folderChanged?.(parent);
            this.broadcastJson({ type: "folders-changed" });
            return Response.json({ ok: true });
        }

        // Account deletion: hand back every media key so the caller can purge
        // the bucket, then wipe this user's entire notes store.
        if (request.method === "POST" && path === "/purge") {
            const r2Keys = withThumbnailKeys(this.sql.exec("SELECT r2_key FROM media").toArray().map((r: any) => r.r2_key));
            return Response.json({ ok: true, r2Keys });
        }

        // Note routes
        if (request.method === "GET" && path === "/notes") {
            for (const noteId of [...this.saveTimers.keys()]) this.flushPendingSave(noteId);
            return Response.json(this.getAllNotes());
        }
        if (request.method === "GET" && path === "/notes/list") {
            const notes = this.getNotesList();
            const response = Response.json(notes);
            if (!this.handle.db.prepare("SELECT 1 FROM store_meta WHERE key = 'bilingual_guide_v1'").get()) {
                response.headers.set("X-Lutra-Tutorials", "pending");
            }
            return response;
        }
        if (request.method === "POST" && path === "/notes/initialize") {
            const language = (await request.json() as { language?: unknown } | null)?.language;
            if (language !== "zh" && language !== "en") return new Response("Invalid language", { status: 400 });
            this.initializeShelf(language);
            return Response.json(this.getNotesList());
        }
        if (request.method === "GET" && path === "/notes/search") {
            const q = url.searchParams.get("q") || "";
            const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 50, 1), 100);
            return Response.json(this.searchNotes(q, limit));
        }
        if (request.method === "GET" && path === "/notes/trash") {
            return Response.json(this.getTrashNotes());
        }
        if (request.method === "GET" && path.startsWith("/notes/") && !path.includes("/", "/notes/".length)) {
            const id = path.slice("/notes/".length);
            const note = this.getNote(id);
            if (!note || note.deleted_at) return new Response("Not found", { status: 404 });
            return Response.json(note);
        }
        if (request.method === "POST" && path === "/notes") {
            const body = (await request.json()) as { kind?: string; id?: string; title?: string; content?: string; folder_id?: string | null; sync_mode?: string; fromEditor?: boolean };
            const id = body.id || crypto.randomUUID();
            // An editor opened inside a since-deleted folder still sends its id.
            if (body.folder_id != null && (typeof body.folder_id !== "string" || !this.getFolder(body.folder_id))) return new Response("Invalid folder", { status: 400 });
            return this.withNoteLock(id, async () => {
                this.flushPendingSave(id);
                const existing = this.getNote(id);
                if (existing?.deleted_at) return new Response("Not found", { status: 404 });
                if ((existing?.kind ?? body.kind) === "artifact" && body.folder_id && body.folder_id !== existing?.folder_id && !this.isSpace(body.folder_id)) return new Response("Artifacts require a space", { status: 400 });
                const hasTitle = typeof body.title === "string";
                const nextTitle = hasTitle ? (normalizeNoteTitle(body.title).slice(0, MAX_NOTE_TITLE) || DEFAULT_NOTE_TITLE) : (existing?.title || DEFAULT_NOTE_TITLE);
                if (existing) {
                    const liveDoc = this.docs.get(id);
                    const hasActiveYjs = this.hub.byNote(this.userId, id).length > 0;
                    // Once a note belongs to Yjs (live doc or already initialized
                    // from the editor), Yjs is the single writer for its title too.
                    // Non-editor HTTP callers (MCP, API) still write title directly.
                    const yjsOwnsTitle = Boolean(liveDoc || hasActiveYjs || body.fromEditor === true || this.getNoteMeta(id)?.yjs_initialized_at != null);
                    if (liveDoc || hasActiveYjs || body.content === undefined || existing.content === body.content ||
                        (body.fromEditor === true && this.getNoteMeta(id)?.yjs_initialized_at != null)) {
                        if (hasTitle && !yjsOwnsTitle) {
                            this.sql.exec(
                                `UPDATE notes SET title = ?, folder_id = ?, sync_mode = ?, updated_at = unixepoch() WHERE id = ?`,
                                nextTitle,
                                body.folder_id !== undefined ? body.folder_id : existing.folder_id,
                                body.sync_mode !== undefined ? body.sync_mode : existing.sync_mode,
                                id
                            );
                        } else {
                            this.sql.exec(
                                `UPDATE notes SET folder_id = ?, sync_mode = ?, updated_at = unixepoch() WHERE id = ?`,
                                body.folder_id !== undefined ? body.folder_id : existing.folder_id,
                                body.sync_mode !== undefined ? body.sync_mode : existing.sync_mode,
                                id
                            );
                        }
                    } else {
                        const content = withoutDuplicateTitleHeading(body.content || "", nextTitle);
                        const fields = deriveNoteFields(content);
                        this.sql.exec(
                            `UPDATE notes SET title = ?, preview = ?, search_text = ?, content = ?, yjs_state = ?, folder_id = ?, sync_mode = ?, updated_at = unixepoch() WHERE id = ?`,
                            yjsOwnsTitle ? existing.title : nextTitle, fields.preview, fields.searchText, content, null,
                            body.folder_id !== undefined ? body.folder_id : existing.folder_id,
                            body.sync_mode !== undefined ? body.sync_mode : existing.sync_mode,
                            id
                        );
                        this.resetNoteSync(id);
                    }
                } else {
                    const content = withoutDuplicateTitleHeading(body.content || "", nextTitle);
                    const fields = deriveNoteFields(content);
                    this.sql.exec(
                        `INSERT INTO notes (id, title, preview, search_text, content, folder_id, sync_mode, kind, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, unixepoch())`,
                        id, nextTitle, fields.preview, fields.searchText, content, body.folder_id ?? null, body.sync_mode || "cloud", body.kind === "artifact" ? "artifact" : "note"
                    );
                }
                const note = this.getNote(id);
                const from = (existing?.folder_id as string | null) ?? null;
                const to = (note?.folder_id as string | null) ?? null;
                if (from !== to) this.hooks.folderMoved?.(id, from, to);
                this.broadcastNoteUpdate(note!);
                return Response.json(note);
            });
        }
        if (request.method === "DELETE" && path.startsWith("/notes/") && !path.includes("/", "/notes/".length)) {
            const id = path.slice("/notes/".length);
            return this.withNoteLock(id, async () => {
                // Unpublish on trash — a trashed note must not stay readable at
                // its public URL. Flush pending edits first so restore-from-trash
                // recovers everything the user typed.
                this.beginNoteMutation(id, "deleted");
                try {
                    this.handle.db.transaction(() => {
                        this.sql.exec(`UPDATE notes SET deleted_at = unixepoch(), published = 0, published_content = NULL,
                            published_title = NULL, published_folder = NULL, publication_id = NULL WHERE id = ?`, id);
                        this.syncPublishedMediaFlags();
                    })();
                } finally {
                    this.endNoteMutation(id);
                }
                const folder = this.getNote(id)?.folder_id as string | null | undefined;
                if (folder) this.hooks.folderChanged?.(folder);
                this.broadcastJson({ type: "note-deleted", id });
                return new Response("OK");
            });
        }

        // Trash (restore + permanent delete)
        if (request.method === "POST" && path.match(/^\/notes\/[^/]+\/restore$/)) {
            const id = path.split("/")[2];
            return this.withNoteLock(id, async () => {
                this.sql.exec("UPDATE notes SET deleted_at = NULL, updated_at = unixepoch() WHERE id = ?", id);
                const note = this.getNote(id);
                if (note) this.broadcastNoteUpdate(note);
                if (note?.folder_id) this.hooks.folderChanged?.(note.folder_id as string);
                return Response.json(note);
            });
        }
        if (request.method === "DELETE" && path.match(/^\/notes\/[^/]+\/permanent$/)) {
            const id = path.split("/")[2];
            if (!await this.purgeTrashedNote(id)) return new Response("Note is no longer in trash", { status: 409 });
            void this.cleanupUnusedMedia().catch((e) => console.error("Failed to clean up unused media:", e));
            return Response.json({ ok: true });
        }

        // PATCH endpoints for partial field updates
        if (request.method === "PATCH" && path.match(/^\/notes\/[^/]+\/folder$/)) {
            const id = path.split("/")[2];
            const { folder_id } = (await request.json()) as { folder_id: string | null };
            if (folder_id !== null && (typeof folder_id !== "string" || !this.getFolder(folder_id))) return new Response("Invalid folder", { status: 400 });
            if (!this.getNoteMeta(id)) return new Response("Not found", { status: 404 });
            const note = this.getNote(id);
            if (note?.kind === "artifact" && folder_id && !this.isSpace(folder_id)) return new Response("Artifacts require a space", { status: 400 });
            const from = (note?.folder_id as string | null) ?? null;
            this.sql.exec("UPDATE notes SET folder_id = ?, updated_at = unixepoch() WHERE id = ?", folder_id, id);
            if (from !== (folder_id ?? null)) this.hooks.folderMoved?.(id, from, folder_id ?? null);
            return Response.json({ ok: true });
        }
        if (request.method === "PATCH" && path.match(/^\/notes\/[^/]+\/favorite$/)) {
            const id = path.split("/")[2];
            const { favorite } = (await request.json()) as { favorite: boolean };
            this.sql.exec("UPDATE notes SET favorite = ?, favorite_at = CASE WHEN ? THEN COALESCE(favorite_at, unixepoch()) END WHERE id = ?", favorite ? 1 : 0, favorite ? 1 : 0, id);
            const note = this.getNote(id);
            if (note) this.broadcastNoteUpdate(note);
            return Response.json({ ok: true, note });
        }
        if (request.method === "PATCH" && path.match(/^\/notes\/[^/]+\/sync-mode$/)) {
            const id = path.split("/")[2];
            const { sync_mode } = (await request.json()) as { sync_mode: string };
            this.sql.exec("UPDATE notes SET sync_mode = ?, updated_at = unixepoch() WHERE id = ?", sync_mode, id);
            return Response.json({ ok: true });
        }
        if (request.method === "PATCH" && path.match(/^\/notes\/[^/]+\/published$/)) {
            const id = path.split("/")[2];
            const { published } = (await request.json()) as { published: boolean };
            return this.withNoteLock(id, async () => {
                if (published) this.flushPendingSave(id);
                const note = this.getNote(id);
                if (!note || note.deleted_at) return new Response("Not found", { status: 404 });
                const live = this.docs.get(id);
                const content = live ? this.documentContent(live) : note.content;
                if (published && isEmptyDoc(content)) {
                    return new Response("Note content hasn't synced to the server yet", { status: 409 });
                }
                this.handle.db.transaction(() => {
                    this.sql.exec(
                        `UPDATE notes SET published = ?, published_at = CASE WHEN ? THEN unixepoch() ELSE published_at END,
                            published_title = ?, published_content = ?, publication_id = ?,
                            published_folder = CASE WHEN ? THEN (SELECT name FROM folders WHERE id = notes.folder_id) END,
                            updated_at = unixepoch() WHERE id = ?`,
                        published, published, published ? (normalizeNoteTitle(note.title as string) || DEFAULT_NOTE_TITLE) : null,
                        published ? withoutDuplicateTitleHeading(content, (note.title as string) || "") : null, published ? crypto.randomUUID() : null, published, id
                    );
                    this.syncPublishedMediaFlags();
                })();
                const updated = this.getNote(id);
                if (updated) this.broadcastNoteUpdate(updated);
                return Response.json({ ok: true });
            });
        }

        // Note metadata (no content)
        if (request.method === "GET" && path.match(/^\/notes\/[^/]+\/meta$/)) {
            const id = path.split("/")[2];
            const meta = this.getNoteMeta(id);
            if (!meta) return new Response("Not found", { status: 404 });
            return Response.json(meta);
        }

        if (request.method === "POST" && path.match(/^\/notes\/[^/]+\/sessions$/)) {
            const noteId = path.split("/")[2];
            return this.withNoteLock(noteId, async () => {
                this.flushPendingSave(noteId);
                return Response.json(this.beginEditSession(noteId));
            });
        }

        if (request.method === "POST" && path.match(/^\/notes\/[^/]+\/sessions\/[^/]+\/finalize$/)) {
            const parts = path.split("/");
            const noteId = parts[2];
            const sessionId = parts[4];
            const body = await request.json().catch(() => ({})) as { reason?: string };
            return this.withNoteLock(noteId, async () => {
                this.flushPendingSave(noteId);
                return Response.json(await this.finalizeEditSession(noteId, sessionId, body.reason || "finalize"));
            });
        }

        // Check if a note exists (for ownership resolution)
        if (request.method === "HEAD" && path.match(/^\/notes\/[^/]+$/)) {
            const id = path.slice("/notes/".length);
            const rows = this.sql.exec("SELECT 1 FROM notes WHERE id = ? AND deleted_at IS NULL", id).toArray();
            return new Response(null, { status: rows.length > 0 ? 200 : 404 });
        }

        if (request.method === "GET" && path.match(/^\/notes\/[^/]+\/history$/)) {
            const noteId = path.split("/")[2];
            await this.recordCollaboratorVersion(noteId);
            const rows = this.sql.exec(
                `SELECT id, note_id, title, is_checkpoint, created_by, kind, summary, created_at, authors FROM note_versions
                 WHERE note_id = ? ORDER BY created_at DESC, rowid DESC`, noteId
            ).toArray();
            return Response.json(rows.map((row: any) => ({ ...row, authors: row.authors ? JSON.parse(row.authors) : [] })));
        }
        // Reconstruct a specific version's full content
        if (request.method === "GET" && path.match(/^\/notes\/[^/]+\/history\/[^/]+$/)) {
            const parts = path.split("/");
            const noteId = parts[2];
            const versionId = parts[4];
            const row = this.sql.exec(
                "SELECT id, note_id, title, is_checkpoint, created_by, kind, summary, created_at FROM note_versions WHERE id = ? AND note_id = ?",
                versionId, noteId
            ).toArray()[0];
            if (!row) return new Response("Version not found", { status: 404 });
            try {
                const content = await this.reconstructVersion(versionId, noteId, { strict: true });
                return Response.json({ ...row, content });
            } catch {
                return new Response("Could not load version content, try again", { status: 503 });
            }
        }
        // Restore to a specific version
        if (request.method === "POST" && path.match(/^\/notes\/[^/]+\/history\/restore$/)) {
            const noteId = path.split("/")[2];
            const { version_id } = (await request.json()) as { version_id: string };
            const row = this.sql.exec(
                "SELECT title, threads, kind FROM note_versions WHERE id = ? AND note_id = ?", version_id, noteId
            ).toArray()[0];
            if (!row) return new Response("Version not found", { status: 404 });

            let restoredContent: string;
            try {
                restoredContent = await this.reconstructVersion(version_id, noteId, { strict: true });
            } catch {
                return new Response("Could not load version content, try again", { status: 503 });
            }

            return this.withNoteLock(noteId, async () => {
                this.beginNoteMutation(noteId);
                try {
                    // Version the current state before restoring (so restore itself is reversible)
                    const current = this.getNote(noteId);
                    if (current?.content) {
                        await this.createVersion(noteId, (current.title as string) || DEFAULT_NOTE_TITLE, current.content as string, "auto-backup", "backup", "Auto-backup before restore");
                    }

                    // Apply the restored content
                    const restoredTitle = normalizeNoteTitle(row.title) || DEFAULT_NOTE_TITLE;
                    const cleanContent = withoutDuplicateTitleHeading(restoredContent, restoredTitle);
                    const restored = deriveNoteFields(cleanContent);
                    const restoreDoc = new Y.Doc();
                    if (row.threads) Y.applyUpdate(restoreDoc, new Uint8Array(row.threads));
                    seedDocument(restoreDoc, cleanContent);
                    setDocTitle(restoreDoc, restoredTitle);
                    markDocTitleInitialized(restoreDoc);
                    this.sql.exec(
                        "UPDATE notes SET title = ?, preview = ?, search_text = ?, content = ?, yjs_state = ?, updated_at = unixepoch() WHERE id = ?",
                        restoredTitle, restored.preview, restored.searchText, cleanContent, Y.encodeStateAsUpdate(restoreDoc), noteId
                    );

                    await this.createVersion(noteId, restoredTitle, cleanContent, "restore", "restore", "Restored version");
                } finally {
                    this.endNoteMutation(noteId);
                }
                const note = this.getNote(noteId);
                return Response.json(note);
            });
        }

        // Public notes (no auth required — used by public page renderer)
        if (request.method === "GET" && (path === "/public-notes" || path.startsWith("/public-notes/"))) {
            const id = path.split("/")[2];
            const rows = this.sql.exec(
                `SELECT id, kind, published_title AS title, published_content AS content, published_at, created_at, published_folder AS folder_name
                 FROM notes WHERE published = 1 AND deleted_at IS NULL AND publication_id IS NOT NULL ${id ? "AND id = ?" : ""}
                 ORDER BY published_at DESC`, ...(id ? [id] : [])
            ).toArray();
            if (id) {
                if (!rows[0]) return new Response("Not found", { status: 404 });
                const row = rows[0] as any;
                return Response.json({ ...row, title: normalizeNoteTitle(row.title) || DEFAULT_NOTE_TITLE, content: withoutDuplicateTitleHeading(row.content, row.title || "") });
            }
            return Response.json(rows.map((row: any) => ({
                ...row,
                title: normalizeNoteTitle(row.title) || DEFAULT_NOTE_TITLE,
                content: withoutDuplicateTitleHeading(row.content, row.title || ""),
            })));
        }

        // --- Media routes ---
        if (request.method === "GET" && path === "/media") {
            const rows = this.sql.exec(
                "SELECT id, type, filename, r2_key, mime_type, size, width, height, published, caption, created_at, updated_at FROM media ORDER BY created_at DESC"
            ).toArray();
            return Response.json(rows);
        }
        if (request.method === "POST" && path === "/media") {
            const body = (await request.json()) as {
                id: string; type: string; filename: string; r2_key: string;
                mime_type: string; size: number; width?: number; height?: number;
            };
            this.sql.exec(
                `INSERT INTO media (id, type, filename, r2_key, mime_type, size, width, height) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                body.id, body.type, body.filename, body.r2_key, body.mime_type, body.size, body.width ?? null, body.height ?? null
            );
            const rows = this.sql.exec("SELECT * FROM media WHERE id = ?", body.id).toArray();
            this.broadcastJson({ type: "media-added", media: rows[0] });
            return Response.json(rows[0]);
        }
        if (request.method === "GET" && path.match(/^\/media\/[^/]+$/)) {
            const id = path.split("/")[2];
            const rows = this.sql.exec(
                "SELECT id, type, filename, r2_key, mime_type, size, width, height, published, caption, created_at, updated_at FROM media WHERE id = ?", id
            ).toArray();
            if (!rows[0]) return new Response("Not found", { status: 404 });
            return Response.json(rows[0]);
        }
        if (request.method === "DELETE" && path.startsWith("/media/")) {
            const id = path.slice("/media/".length);
            const rows = this.sql.exec("SELECT r2_key FROM media WHERE id = ?", id).toArray();
            this.sql.exec("DELETE FROM media WHERE id = ?", id);
            this.broadcastJson({ type: "media-deleted", id });
            return Response.json({ ok: true, r2_key: rows[0]?.r2_key });
        }
        if (request.method === "PATCH" && path.match(/^\/media\/[^/]+\/published$/)) {
            const id = path.split("/")[2];
            const { published } = (await request.json()) as { published: boolean };
            this.sql.exec("UPDATE media SET published = ?, updated_at = unixepoch() WHERE id = ?", published ? 1 : 0, id);
            return Response.json({ ok: true });
        }
        if (request.method === "PATCH" && path.match(/^\/media\/[^/]+\/caption$/)) {
            const id = path.split("/")[2];
            const { caption } = (await request.json()) as { caption: string };
            if (typeof caption !== "string" || caption.length > 2000) {
                return new Response("Invalid caption", { status: 400 });
            }
            this.sql.exec("UPDATE media SET caption = ?, updated_at = unixepoch() WHERE id = ?", caption, id);
            return Response.json({ ok: true });
        }
        if (request.method === "GET" && path === "/public-media") {
            const rows = this.sql.exec(
                "SELECT id, type, filename, r2_key, mime_type, size, width, height, caption, created_at FROM media WHERE published = 1 ORDER BY created_at DESC"
            ).toArray();
            return Response.json(rows);
        }
        if (request.method === "GET" && path.match(/^\/public-media\/[^/]+$/)) {
            const id = path.split("/")[2];
            const rows = this.sql.exec(
                "SELECT id, type, filename, r2_key, mime_type, size, width, height, caption, created_at FROM media WHERE id = ? AND published = 1", id
            ).toArray();
            if (!rows[0]) return new Response("Not found", { status: 404 });
            return Response.json(rows[0]);
        }

        return new Response("Not found", { status: 404 });
    }

    // --- WebSocket sync ---

    attachWebSocket(ws: NodeWebSocket, noteId: string, permission: string, userId: string, shareToken?: string) {
        this.hub.add(ws, { storeId: this.userId, noteId, permission, userId, shareToken });
        this.clientIdsByWs.set(ws, new Set());
        ws.on("message", (raw: RawData, isBinary: boolean) => {
            if (this.resettingNotes.has(noteId)) return;
            try {
                if (isBinary) this.handleBinaryMessage(ws, rawToUint8Array(raw));
                else this.handleTextMessage(ws, raw.toString());
            } catch (e) {
                console.error(`WebSocket message handling failed for note ${noteId}:`, e);
            }
        });
        ws.on("close", () => {
            this.hub.remove(ws);
            const clientIds = this.clientIdsByWs.get(ws);
            this.clientIdsByWs.delete(ws);
            const awareness = this.awarenessMap.get(noteId);
            if (awareness && clientIds && clientIds.size > 0) {
                // Broadcast cursor/presence removal to the remaining peers and
                // drop the state so reconnecting clients don't see ghost users.
                awarenessProtocol.removeAwarenessStates(awareness, Array.from(clientIds), null);
            }
            if (noteId !== "__events__" && !this.closed) {
                if (userId !== this.userId && !this.hub.byNote(this.userId, noteId).some((other) => this.hub.meta(other)?.userId === userId)) {
                    void this.recordCollaboratorVersion(noteId);
                }
                try { this.hooks.left?.(noteId, userId); } catch (e) { console.error("Failed to record note visit:", e); }
            }
            // Flush pending save if this was the last connection for this note
            if (this.hub.byNote(this.userId, noteId).length === 0) {
                this.flushPendingSave(noteId, true);
                if (awareness) {
                    awareness.destroy();
                    this.awarenessMap.delete(noteId);
                }
                if (!this.saveTimers.has(noteId) && !this.resettingNotes.has(noteId)) {
                    this.docs.delete(noteId);
                }
            }
        });
        ws.on("error", () => {
            try { ws.close(); } catch {}
        });

        const doc = this.getYDoc(noteId);
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_SYNC);
        syncProtocol.writeSyncStep1(encoder, doc);
        ws.send(encoding.toUint8Array(encoder));

        // Send the current awareness snapshot so a newly joined client sees
        // existing collaborators immediately (standard y-websocket behaviour).
        const awareness = this.getAwareness(noteId, doc);
        const states = Array.from(awareness.getStates().keys());
        if (states.length > 0) {
            const aenc = encoding.createEncoder();
            encoding.writeVarUint(aenc, MSG_AWARENESS);
            encoding.writeVarUint8Array(aenc, awarenessProtocol.encodeAwarenessUpdate(awareness, states));
            ws.send(encoding.toUint8Array(aenc));
        }
    }

    private getAwareness(noteId: string, doc: Y.Doc): awarenessProtocol.Awareness {
        let awareness = this.awarenessMap.get(noteId);
        if (awareness) return awareness;
        awareness = new awarenessProtocol.Awareness(doc);
        awareness.setLocalState(null);
        awareness.on("update", ({ added, updated, removed }: any, origin: any) => {
            const changed = added.concat(updated, removed);
            if (origin && this.clientIdsByWs.has(origin)) {
                const ids = this.clientIdsByWs.get(origin)!;
                for (const id of added) ids.add(id);
                for (const id of updated) ids.add(id);
                for (const id of removed) ids.delete(id);
            }
            const encoder = encoding.createEncoder();
            encoding.writeVarUint(encoder, MSG_AWARENESS);
            encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(awareness!, changed));
            const payload = encoding.toUint8Array(encoder);
            for (const other of this.hub.byNote(this.userId, noteId)) {
                if (other === origin) continue;
                try { other.send(payload); } catch { other.close(); }
            }
        });
        this.awarenessMap.set(noteId, awareness);
        return awareness;
    }

    private getWsPermission(ws: NodeWebSocket): string {
        return this.hub.meta(ws)?.permission || "owner";
    }

    private handleTextMessage(ws: NodeWebSocket, message: string) {
        const permission = this.getWsPermission(ws);
        // View-only users can't save
        if (permission === "view" || permission === "revoked") return;

        if (/^flush:[a-f0-9-]{36}$/.test(message)) {
            const noteId = this.hub.meta(ws)?.noteId;
            if (noteId) {
                this.flushPendingSave(noteId);
                ws.send(message);
            }
            return;
        }

        let msg: any;
        try { msg = JSON.parse(message); } catch { return; }

        if (msg.type === "save-note") {
            // Legacy JSON save path: Yjs is the single content writer while a
            // live doc exists, so accepting this would fork the note state and
            // resurrect deleted notes. Persistence happens via the Yjs handler.
            return;
        }
    }

    private handleBinaryMessage(ws: NodeWebSocket, message: Uint8Array) {
        const permission = this.getWsPermission(ws);
        if (permission === "revoked") return;
        const noteId = this.hub.meta(ws)?.noteId;
        if (!noteId || this.resettingNotes.has(noteId)) return;
        if (this.getWsPermission(ws) === "revoked") return;
        const row = this.sql.exec("SELECT deleted_at FROM notes WHERE id = ?", noteId).toArray()[0];
        if (row?.deleted_at != null || (!row && (permission !== "owner" || this.hub.meta(ws)?.userId !== this.userId))) return;

        const data = message;
        const decoder = decoding.createDecoder(data);
        const msgType = decoding.readVarUint(decoder);
        const doc = this.getYDoc(noteId);

        if (msgType === MSG_SYNC) {
            // View-only users may read sync state (answer SyncStep1) but must
            // never push SyncStep2/Update messages into the server doc.
            if (permission === "view") {
                const probe = decoding.createDecoder(data);
                decoding.readVarUint(probe); // MSG_SYNC
                const syncType = decoding.readVarUint(probe);
                if (syncType === syncProtocol.messageYjsSyncStep1) {
                    const encoder = encoding.createEncoder();
                    encoding.writeVarUint(encoder, MSG_SYNC);
                    const replyDecoder = decoding.createDecoder(data);
                    decoding.readVarUint(replyDecoder);
                    syncProtocol.readSyncMessage(replyDecoder, encoder, doc, null);
                    if (encoding.length(encoder) > 1) ws.send(encoding.toUint8Array(encoder));
                }
                return;
            }
            const actor = this.hub.meta(ws)?.userId ?? this.userId;
            const probe = decoding.createDecoder(data);
            decoding.readVarUint(probe);
            const syncType = decoding.readVarUint(probe);
            let before: ReturnType<typeof commentSnapshot> | null = null;
            if (syncType === syncProtocol.messageYjsSyncStep2 || syncType === syncProtocol.messageYjsUpdate) {
                const update = decoding.readVarUint8Array(probe);
                const commentOnly = permission === "comment";
                const threads = update.length > 2 && touchesThreads(doc, update);
                if (permission !== "owner" && (commentOnly || threads) && !updateAllowed(doc, update, actor, commentOnly)) {
                    const meta = this.hub.meta(ws);
                    if (meta) meta.permission = "revoked";
                    ws.close(4000, "update-rejected");
                    return;
                }
                if (threads && this.hooks.comments) before = commentSnapshot(doc);
            }
            const encoder = encoding.createEncoder();
            encoding.writeVarUint(encoder, MSG_SYNC);
            // Pass ws as origin so the doc update handler can broadcast
            // to all clients EXCEPT the sender
            syncProtocol.readSyncMessage(decoder, encoder, doc, ws as any);
            if (encoding.length(encoder) > 1) ws.send(encoding.toUint8Array(encoder));
            if (before) {
                const activity = commentActivity(before, commentSnapshot(doc)).filter((item) => item.authorId === actor);
                if (activity.length) this.hooks.comments?.(noteId, actor, activity);
            }
        } else if (msgType === MSG_AWARENESS) {
            // Track awareness on the server so late joiners get a snapshot and
            // disconnects clear stale cursors everywhere.
            const update = decoding.readVarUint8Array(decoder);
            const awareness = this.getAwareness(noteId, doc);
            awarenessProtocol.applyAwarenessUpdate(awareness, update, ws);
        }
    }

    storageKeys(): string[] {
        const media = this.sql.exec("SELECT r2_key AS key FROM media").toArray() as { key: string }[];
        const versions = this.sql.exec(
            "SELECT data AS key FROM note_versions WHERE storage = 'r2'"
        ).toArray() as { key: string }[];
        return [...withThumbnailKeys(media.map((row) => row.key).filter(Boolean)), ...versions.map((row) => row.key).filter(Boolean)];
    }

    /** Whether a note's saved content references this media id (used for shared-note image access). */
    noteReferencesMedia(noteId: string, mediaId: string): boolean {
        if (!/^[a-zA-Z0-9-]+$/.test(mediaId)) return false;
        const note = this.getNote(noteId);
        if (!note || note.deleted_at) return false;
        const live = this.docs.get(noteId);
        const content = live ? this.documentContent(live) : note.content;
        return typeof content === "string" && content.includes(`/api/media/${mediaId}/file`);
    }

    /** Merge another user's notes store into this one (anonymous account sign-in). */
    mergeFrom(sourceDbPath: string, isShared: (id: string) => boolean = () => false): void {
        for (const noteId of [...this.saveTimers.keys()]) this.flushPendingSave(noteId);
        this.handle.db.prepare("ATTACH DATABASE ? AS merge_src").run(sourceDbPath);
        try {
            this.sql.exec("BEGIN IMMEDIATE");
            try {
                const db = this.handle.db;
                const initialized = db.prepare("SELECT 1 FROM main.store_meta WHERE key = 'bilingual_guide_v1'").get();
                const skip = new Set<string>();
                if (initialized) {
                    const guides = db.prepare(`SELECT id, title, content FROM merge_src.notes
                        WHERE id GLOB 'tutorial-*' AND favorite = 0 AND folder_id IS NULL AND published = 0
                        AND deleted_at IS NULL AND yjs_state IS NULL AND created_at = updated_at AND sync_mode = 'cloud'
                        AND NOT EXISTS (SELECT 1 FROM merge_src.note_versions WHERE note_id = notes.id)
                        AND NOT EXISTS (SELECT 1 FROM merge_src.edit_sessions WHERE note_id = notes.id)`).all() as { id: string; title: string; content: string }[];
                    const issued = db.prepare("SELECT 1 FROM merge_src.store_meta WHERE key = ?");
                    for (const { id, title, content } of guides) {
                        if (issued.get(this.guideKey(id, title, content)) && !isShared(id)) skip.add(id);
                    }
                }
                db.exec("INSERT OR IGNORE INTO main.store_meta SELECT * FROM merge_src.store_meta WHERE key = 'bilingual_guide_v1'");
                const tables = ["folders", "notes", "note_versions", "edit_sessions", "media"];
                this.sql.exec("UPDATE merge_src.folders SET sort_order = sort_order + (SELECT COALESCE(MAX(sort_order) + 1, 0) FROM main.folders)");
                for (const table of tables) {
                    const targetColumns = (this.sql.exec(`PRAGMA main.table_info(${table})`).toArray() as { name: string }[]).map((column) => column.name);
                    const sourceColumns = new Set(
                        (this.sql.exec(`PRAGMA merge_src.table_info(${table})`).toArray() as { name: string }[]).map((column) => column.name)
                    );
                    const columns = targetColumns.filter((name) => sourceColumns.has(name));
                    if (columns.length === 0) continue;
                    const list = columns.map((name) => `"${name}"`).join(", ");
                    const insert = `INSERT OR IGNORE INTO main."${table}" (${list}) SELECT ${list} FROM merge_src."${table}"`;
                    if (table === "notes" && skip.size) {
                        db.prepare(insert + " WHERE id NOT IN (SELECT value FROM json_each(?))").run(JSON.stringify([...skip]));
                    } else {
                        this.sql.exec(insert);
                    }
                }
                this.sql.exec("COMMIT");
            } catch (e) {
                try { this.sql.exec("ROLLBACK"); } catch {}
                throw e;
            }
        } finally {
            try { this.sql.exec("DETACH DATABASE merge_src"); } catch {}
        }
        this.backfillSearchIndex();
        this.syncPublishedMediaFlags();
    }

    /** Flush pending edits and close the SQLite handle for process shutdown. */
    shutdown() {
        for (const noteId of [...this.saveTimers.keys()]) this.flushPendingSave(noteId);
        this.destroy();
    }

    /** Close the SQLite handle. Caller removes the file and media objects on account deletion. */
    destroy() {
        this.closed = true;
        for (const timer of this.saveTimers.values()) clearTimeout(timer);
        this.saveTimers.clear();
        for (const timer of this.versionTimers.values()) clearTimeout(timer);
        this.versionTimers.clear();
        for (const awareness of this.awarenessMap.values()) awareness.destroy();
        this.awarenessMap.clear();
        this.clientIdsByWs.clear();
        this.docs.clear();
        this.handle.close();
    }

    private getAllNotes() {
        return this.sql
            .exec("SELECT id, title, content, folder_id, sync_mode, published, published_at, favorite, created_at, updated_at FROM notes WHERE deleted_at IS NULL ORDER BY updated_at DESC")
            .toArray();
    }

    activeNoteIds() {
        return new Set(this.sql.exec("SELECT id FROM notes WHERE deleted_at IS NULL").toArray().map(row => row.id));
    }

    private guideKey(id: string, title: string, content: string) {
        return "guide:" + id + ":" + this.contentHash(content, null, title);
    }

    private initializeShelf(language: "zh" | "en") {
        const db = this.handle.db;
        db.transaction(() => {
            if (!db.prepare("INSERT OR IGNORE INTO store_meta (key, value) VALUES ('bilingual_guide_v1', unixepoch())").run().changes) return;
            const previous = db.prepare("SELECT 1 FROM store_meta WHERE key = 'illustrated_guide_v1'").get();
            const books = tutorialBooks(language);
            const existing = db.prepare("SELECT 1 FROM notes WHERE id GLOB 'tutorial-0-*' AND title = ? AND deleted_at IS NULL");
            const delivered = previous ? books.find(book => existing.get(book.title)) : undefined;
            if (previous && !delivered) return;
            const insert = db.prepare("INSERT INTO notes (id, title, preview, search_text, content) VALUES (?, ?, ?, ?, ?)");
            for (const [index, book] of books.entries()) {
                if (book === delivered) continue;
                const fields = deriveNoteFields(book.content);
                const id = `tutorial-${index}-${crypto.randomUUID()}`;
                insert.run(id, book.title, fields.preview, fields.searchText, book.content);
                db.prepare("INSERT INTO store_meta (key, value) VALUES (?, unixepoch())").run(this.guideKey(id, book.title, book.content));
            }
        })();
    }

    backlinks(title: string) {
        return this.sql.exec("SELECT id FROM notes WHERE deleted_at IS NULL AND kind = 'note' AND instr(search_text, ?) > 0", "[[" + title + "]]").toArray().map(row => row.id);
    }

    private getNotesList() {
        return this.sql
            .exec(`SELECT id, kind, title, CASE WHEN kind = 'artifact' THEN '' ELSE preview END AS preview,
                CASE WHEN kind = 'artifact' THEN CASE WHEN json_valid(content)
                    THEN json_extract(content, '$.content[0].content[0].content[0].attrs.language') END END AS artifact_format,
                folder_id, sync_mode, published, published_at, published_title, favorite, favorite_at, created_at, updated_at
                FROM notes WHERE deleted_at IS NULL ORDER BY updated_at DESC`)
            .toArray()
            .map((row: any) => ({ ...row, title: row.title || DEFAULT_NOTE_TITLE }));
    }

    private getTrashNotes() {
        return this.sql
            .exec(`SELECT id, kind, title, CASE WHEN kind = 'artifact' THEN '' ELSE preview END AS preview,
                folder_id, sync_mode, published, published_at, favorite, deleted_at, created_at, updated_at,
                MAX(deleted_at, (SELECT CAST(value AS INTEGER) FROM store_meta WHERE key = 'trash_retention_since')) + ? AS purge_at
                FROM notes WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`, TRASH_RETENTION_DAYS * 86_400)
            .toArray();
    }

    /**
     * Full-text search across the user's notes.
     *
     * Trigram FTS needs ≥3 characters per term, so shorter queries (and CJK
     * two-character words, which are extremely common) go through LIKE over the
     * same flattened text.
     */
    searchWithin(rawQuery: string, ids: string[], limit: number) {
        if (!ids.length) return [];
        return this.searchNotes(rawQuery, limit, ids);
    }

    folderOptions() {
        return this.sql.exec("SELECT id, name FROM folders ORDER BY sort_order, created_at").toArray() as { id: string; name: string }[];
    }

    imageForNote(id: string) {
        return this.handle.db.prepare("SELECT width FROM media WHERE id = ? AND type = 'image'").get(id) as { width: number | null } | undefined;
    }

    noteCountsByFolder() {
        const rows = this.sql.exec("SELECT folder_id, count(*) AS total FROM notes WHERE deleted_at IS NULL GROUP BY folder_id").toArray();
        return new Map<string, number>(rows.map(row => [row.folder_id ?? "", row.total]));
    }

    findNotes(query: string, limit: number, folder: string | null | undefined, after: number, before?: [number, string], artifacts = false) {
        if (query) return this.searchNotes(query, limit, undefined, folder, after);
        const scope = folder === undefined ? "" : " AND folder_id IS ?";
        const cursor = before ? " AND (updated_at, id) < (?, ?)" : "";
        return this.sql.exec(`SELECT id, kind, title, CASE WHEN kind = 'artifact' THEN '' ELSE preview END AS preview, folder_id, updated_at FROM notes
            WHERE deleted_at IS NULL AND updated_at > ?${artifacts ? " AND kind = 'artifact'" : ""}${scope}${cursor} ORDER BY updated_at DESC, id DESC LIMIT ?`,
            after, ...folder === undefined ? [] : [folder], ...before ?? [], limit).toArray();
    }

    private searchNotes(rawQuery: string, limit: number, only?: string[], folder?: string | null, after?: number) {
        const query = rawQuery.trim();
        if (!query) return [];
        const terms = query.split(/\s+/).filter(Boolean).slice(0, 8);
        if (terms.length === 0) return [];

        const columns = "n.id, n.kind, n.title, n.folder_id, n.sync_mode, n.published, n.published_at, n.favorite, n.created_at, n.updated_at, n.preview, n.search_text";
        const withSnippets = (rows: Record<string, any>[]) => rows.map(({ search_text, ...row }) => ({
            ...row,
            preview: row.kind === "artifact" ? "" : searchSnippet(String(search_text || ""), terms) ?? row.preview,
        }));

        let scope = only ? ` AND n.id IN (${only.map(() => "?").join(",")})` : "";
        const scopeArgs: (string | number | null)[] = [...only ?? []];
        if (folder !== undefined) {
            scope += " AND n.folder_id IS ?";
            scopeArgs.push(folder);
        }
        if (after !== undefined) {
            scope += " AND n.updated_at > ?";
            scopeArgs.push(after);
        }
        const useFts = terms.every((t) => [...t].length >= 3);
        if (useFts) {
            const match = terms.map((t) => `"${t.replace(/"/g, '""')}"`).join(" AND ");
            try {
                return withSnippets(this.sql.exec(
                    `SELECT ${columns}
                     FROM notes_fts JOIN notes n ON n.rowid = notes_fts.rowid
                     WHERE notes_fts MATCH ? AND n.deleted_at IS NULL${scope}
                     ORDER BY bm25(notes_fts) LIMIT ?`,
                    match, ...scopeArgs, limit
                ).toArray());
            } catch (e) {
                // A malformed MATCH expression must not 500 the search box —
                // fall through to the LIKE path, which accepts any string.
                console.error("FTS query failed, falling back to LIKE:", e);
            }
        }

        const haystack = "(n.title || ' ' || n.search_text)";
        const likeClauses = terms.map(() => `${haystack} LIKE ? ESCAPE '\\'`).join(" AND ");
        const patterns = terms.map((t) => `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
        return withSnippets(this.sql.exec(
            `SELECT ${columns}
             FROM notes n
             WHERE n.deleted_at IS NULL AND ${likeClauses}${scope}
             ORDER BY n.updated_at DESC LIMIT ?`,
            ...patterns, ...scopeArgs, limit
        ).toArray());
    }

    getFolder(folderId: string): { id: string; name: string; color: string; icon: string; description: string } | null {
        return this.sql.exec("SELECT id, name, color, icon, description FROM folders WHERE id = ?", folderId).toArray()[0] ?? null;
    }

    isSpace(id: string) {
        return !!this.sql.exec("SELECT 1 FROM folders WHERE id = ? AND is_space = 1", id).toArray().length;
    }

    spaceOf(id?: string | null): string | null {
        if (!id) return null;
        const row = this.sql.exec("SELECT is_space, space_id FROM folders WHERE id = ?", id).toArray()[0];
        return row?.is_space ? id : (row?.space_id as string | null) ?? null;
    }

    preserveSharedSpace(id: string) {
        this.sql.exec("UPDATE folders SET is_space = 1 WHERE id = ? AND is_space = 0 AND space_id IS NULL", id);
    }

    folderNoteIds(folderId: string): string[] {
        return this.sql.exec("SELECT id FROM notes WHERE (folder_id = ? OR folder_id IN (SELECT id FROM folders WHERE space_id = ?)) AND deleted_at IS NULL", folderId, folderId).toArray().map((row: any) => row.id as string);
    }

    folderNotes(folderId: string): Record<string, any>[] {
        return this.sql.exec("SELECT id, kind, title, CASE WHEN kind = 'artifact' THEN '' ELSE preview END AS preview, folder_id, created_at, updated_at FROM notes WHERE (folder_id = ? OR folder_id IN (SELECT id FROM folders WHERE space_id = ?)) AND deleted_at IS NULL ORDER BY updated_at DESC", folderId, folderId).toArray();
    }

    notePreview(noteId: string): string {
        return (this.sql.exec("SELECT preview FROM notes WHERE id = ?", noteId).toArray()[0]?.preview as string | undefined) ?? "";
    }

    liveContent(noteId: string): string | null {
        const live = this.docs.get(noteId);
        if (live) return this.documentContent(live) ?? "";
        const note = this.getNote(noteId);
        return note && !note.deleted_at ? (note.content as string) || "" : null;
    }

    isTrashed(noteId: string) {
        return this.sql.exec("SELECT 1 FROM notes WHERE id = ? AND deleted_at IS NOT NULL", noteId).toArray().length > 0;
    }

    getNoteMeta(noteId: string): Record<string, any> | null {
        const rows = this.sql.exec(
            "SELECT id, kind, title, published, folder_id, sync_mode, favorite, yjs_initialized_at, created_at, updated_at FROM notes WHERE id = ? AND deleted_at IS NULL",
            noteId
        ).toArray() as Record<string, any>[];
        return rows[0] ?? null;
    }

    /** Changes whenever any published note changes, for public page/RSS caches. */
    publicRevision(): string {
        const row = this.sql.exec(
            "SELECT group_concat(publication_id ORDER BY id) AS ids FROM notes WHERE published = 1 AND deleted_at IS NULL"
        ).toArray()[0];
        return createHash("sha256").update(row.ids ?? "").digest("hex");
    }

    private getNote(id: string) {
        const rows = this.sql
            .exec("SELECT id, kind, title, CASE WHEN kind = 'artifact' THEN '' ELSE preview END AS preview, content, folder_id, sync_mode, published, published_at, published_title, favorite, favorite_at, deleted_at, created_at, updated_at FROM notes WHERE id = ?", id)
            .toArray();
        return rows[0] || null;
    }

    // Extract TipTap JSON from Yjs state so public pages can render it
    private documentContent(doc: Y.Doc): string | null {
        try {
            const fragment = doc.getXmlFragment("default");
            if (fragment.length === 0) return this.pendingBodyDeletions.has(doc) ? JSON.stringify({ type: "doc", content: [] }) : null;
            // toArray(), NOT Array.from() — Y.XmlFragment isn't iterable, and
            // Array.from used to produce [undefined, ...], which serialized
            // every note to {"type":"doc","content":[]} and then OVERWROTE the
            // real content column with it on the debounced save. This was the
            // "published note is completely blank / Untitled" bug.
            const json = { type: "doc", content: fragment.toArray().map(yNodeToTiptap).flat().filter(Boolean) };
            return json.content.length ? JSON.stringify(json) : null;
        } catch {
            return null;
        }
    }

    private broadcastNoteUpdate(note: Record<string, any>, exclude?: NodeWebSocket) {
        const { content: _content, ...meta } = note;
        this.broadcastJson({ type: "note-updated", note: meta }, exclude);
    }

    private broadcastJson(message: object, exclude?: NodeWebSocket) {
        const data = JSON.stringify(message);
        for (const ws of this.hub.byStore(this.userId)) {
            if (ws === exclude) continue;
            // note-updated/media events carry full note content and are meant
            // for the owner's other tabs. Shared-note visitors (perm:view/edit
            // on ONE note) must not receive the owner's other notes.
            const meta = this.hub.meta(ws);
            if (!meta || meta.permission !== "owner") continue;
            try { ws.send(data); } catch { ws.close(); }
        }
    }
}

/** A short excerpt of `body` around the first matching term. */
function searchSnippet(body: string, terms: string[]): string | null {
    const text = body.replace(/\s+/g, " ").trim();
    const lower = text.toLowerCase();
    let at = -1;
    for (const term of terms) {
        const i = lower.indexOf(term.toLowerCase());
        if (i !== -1 && (at === -1 || i < at)) at = i;
    }
    if (at === -1) return null;
    let start = Math.max(0, at - 16);
    let end = Math.min(text.length, start + 120);
    if (start > 0 && /[\uDC00-\uDFFF]/.test(text[start]!)) start--;
    if (end < text.length && /[\uDC00-\uDFFF]/.test(text[end]!)) end++;
    return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}
