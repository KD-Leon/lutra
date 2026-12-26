import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export interface SqlResult<T = any> {
    toArray(): T[];
}

function normalizeParam(value: any) {
    if (value === undefined) return null;
    if (typeof value === "boolean") return value ? 1 : 0;
    return value;
}

/**
 * Minimal adapter over better-sqlite3 that mirrors the synchronous API the
 * Durable Object SQL storage exposed (`exec(sql, ...params).toArray()`), so the
 * SQL-heavy domain code could be ported with minimal changes.
 */
export class SqliteSql {
    constructor(private readonly db: Database.Database) {}

    exec(query: string, ...params: any[]): SqlResult {
        const trimmed = query.trim();
        try {
            const stmt = this.db.prepare(trimmed);
            const args = params.map(normalizeParam);
            if (stmt.reader) {
                return { toArray: () => stmt.all(...args) };
            }
            stmt.run(...args);
            return { toArray: () => [] };
        } catch (e: any) {
            // Schema bootstrap calls pass multi-statement SQL with no bindings.
            if (params.length === 0 && typeof e?.message === "string" && e.message.includes("more than one statement")) {
                this.db.exec(trimmed);
                return { toArray: () => [] };
            }
            throw e;
        }
    }
}

export interface SqliteHandle {
    db: Database.Database;
    sql: SqliteSql;
    orm: BetterSQLite3Database;
    close(): void;
}

export function openSqlite(filePath: string): SqliteHandle {
    mkdirSync(dirname(filePath), { recursive: true });
    const db = new Database(filePath);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    return {
        db,
        sql: new SqliteSql(db),
        orm: drizzle(db),
        close: () => db.close(),
    };
}
