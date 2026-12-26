import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { lutraAvatars, lutraEmail, lutraNumber } from "../lib/lutra-account";
import { HttpError } from "./http-error";
import type { SqliteHandle } from "./sqlite";

function digest(code: string) {
    return createHash("sha256").update(code).digest("hex");
}

function validCode(code: unknown): code is string {
    return typeof code === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(code);
}

function validatePassword(password: unknown): asserts password is string {
    if (typeof password !== "string" || password.length < 15 || password.length > 128) {
        throw new HttpError(400, "Invalid password length");
    }
}

export class LutraAccounts {
    constructor(private readonly storage: SqliteHandle) {}

    newAddress() {
        for (let attempt = 0; attempt < 5; attempt++) {
            const email = lutraEmail(String(randomInt(1e12)).padStart(12, "0"))!;
            if (!this.storage.db.prepare("SELECT 1 FROM user WHERE email = ?").get(email)) return email;
        }
        throw new HttpError(503, "Account number unavailable");
    }

    prepare(userId: string) {
        const { db } = this.storage;
        const row = db.prepare("SELECT email FROM user WHERE id = ? AND is_anonymous = 1").get(userId) as { email: string } | undefined;
        if (!row) throw new HttpError(409, "Account already registered");
        let email = row.email;
        if (!lutraNumber(email)) {
            email = this.newAddress();
            db.prepare("UPDATE user SET email = ? WHERE id = ? AND is_anonymous = 1").run(email, userId);
        }
        return { number: lutraNumber(email), password: randomBytes(18).toString("base64url"), code: randomUUID() };
    }

    async claim(userId: string, sessionId: string, input: Record<string, unknown>) {
        const { number, password, code } = input;
        validatePassword(password);
        if (typeof number !== "string" || !validCode(code)) throw new HttpError(400, "Invalid credentials");
        const hash = await hashPassword(password);
        const { db } = this.storage;
        db.transaction(() => {
            const result = db.prepare(`UPDATE user SET is_anonymous = 0, image = COALESCE(image, ?), updated_at = unixepoch()
                WHERE id = ? AND email = ? AND is_anonymous = 1
                AND EXISTS (SELECT 1 FROM session WHERE id = ? AND user_id = ? AND expires_at > unixepoch())
                AND NOT EXISTS (SELECT 1 FROM account WHERE user_id = ? AND provider_id = 'credential')`)
                .run(lutraAvatars[randomInt(lutraAvatars.length)], userId, lutraEmail(number), sessionId, userId, userId);
            if (!result.changes) throw new HttpError(409, "Account changed");
            db.prepare(`INSERT INTO account (id, account_id, provider_id, user_id, password, recovery_hash, created_at, updated_at)
                VALUES (?, ?, 'credential', ?, ?, ?, unixepoch(), unixepoch())`)
                .run(randomUUID(), userId, userId, hash, digest(code));
            db.prepare("DELETE FROM session WHERE user_id = ? AND id != ?").run(userId, sessionId);
        })();
    }

    async recover(input: Record<string, unknown>) {
        const { number, password, code, nextCode } = input;
        validatePassword(password);
        if (typeof number !== "string" || !validCode(code) || !validCode(nextCode) || nextCode === code) {
            throw new HttpError(400, "Invalid recovery request");
        }
        const { db } = this.storage;
        const invalid = () => new HttpError(401, "Invalid recovery credentials");
        const row = db.prepare(`SELECT a.user_id FROM account a JOIN user u ON u.id = a.user_id
            WHERE u.email = ? AND a.provider_id = 'credential' AND a.recovery_hash = ?`)
            .get(lutraEmail(number), digest(code)) as { user_id: string } | undefined;
        if (!row) throw invalid();
        const hash = await hashPassword(password);
        db.transaction(() => {
            const changed = db.prepare(`UPDATE account SET password = ?, recovery_hash = ?, updated_at = unixepoch()
                WHERE user_id = ? AND provider_id = 'credential' AND recovery_hash = ?`)
                .run(hash, digest(nextCode), row.user_id, digest(code));
            if (!changed.changes) throw invalid();
            db.prepare("DELETE FROM session WHERE user_id = ?").run(row.user_id);
        })();
        return row.user_id;
    }

    recipient(number: string) {
        const row = this.storage.db.prepare("SELECT id FROM user WHERE email = ? AND is_anonymous = 0")
            .get(lutraEmail(number)) as { id: string } | undefined;
        if (!row) throw new HttpError(404, "Account not found");
        return row.id;
    }
}
