import { createHmac, randomInt } from "node:crypto";
import { detectLanguage, translate } from "../i18n/translate";
import { betterAuthSecret } from "./config";
import { HttpError } from "./http-error";
import type { SqliteHandle } from "./sqlite";

function digest(email: string, code: string) {
    return createHmac("sha256", betterAuthSecret()).update(email + ":" + code).digest("hex");
}

export function mailConfigured() {
    return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.AUTH_EMAIL_FROM?.trim());
}

export async function sendAccountEmail(email: string, subject: string, text: string) {
    const key = process.env.RESEND_API_KEY?.trim();
    const from = process.env.AUTH_EMAIL_FROM?.trim();
    if (!key || !from) throw new HttpError(503, "Email unavailable");
    const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({ from, to: [email], subject, text }),
    }).catch(() => null);
    if (!response?.ok) throw new HttpError(502, "Email delivery failed");
}

export async function sendRegistrationCode(storage: SqliteHandle, email: string, acceptLanguage?: string) {
    const language = detectLanguage(acceptLanguage);
    const otp = String(randomInt(1_000_000)).padStart(6, "0");
    await sendAccountEmail(email, translate(language, "auth.mailSubject"), translate(language, "auth.mailText", { otp }));
    storage.db.prepare("DELETE FROM registration_code WHERE expires_at <= unixepoch()").run();
    storage.db.prepare(`INSERT INTO registration_code (email, digest, expires_at, attempts)
        VALUES (?, ?, unixepoch() + 300, 0) ON CONFLICT(email) DO UPDATE SET
        digest = excluded.digest, expires_at = excluded.expires_at, attempts = 0`).run(email, digest(email, otp));
}

export function consumeRegistrationCode(storage: SqliteHandle, email: string, code: string) {
    const result = storage.db.prepare(`DELETE FROM registration_code WHERE email = ? AND digest = ?
        AND expires_at > unixepoch() AND attempts < 3`).run(email, digest(email, code));
    if (result.changes) return true;
    storage.db.prepare("UPDATE registration_code SET attempts = attempts + 1 WHERE email = ? AND attempts < 3").run(email);
    return false;
}
