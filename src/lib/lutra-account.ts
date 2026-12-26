const domain = "@accounts.lutra.invalid";

export function lutraEmail(input: string) {
    const digits = input.toLowerCase().replace(/^lt-?/, "").replace(/[- ]/g, "");
    if (!/^\d{12}$/.test(digits)) return null;
    return `lt-${digits.slice(0, 4)}-${digits.slice(4, 8)}-${digits.slice(8)}${domain}`;
}

export function lutraNumber(email?: string | null) {
    if (!email?.endsWith(domain)) return null;
    const number = email.slice(0, -domain.length);
    return lutraEmail(number) === email ? number.toUpperCase() : null;
}

export type LutraCredentials = { number: string; password: string; code: string };

export const lutraAvatars = ["🦦", "🦊", "🐻", "🐳", "🦉", "🐼"];

export function lutraAvatar(image?: string | null) {
    return image && lutraAvatars.includes(image) ? image : null;
}

export function collaboratorImage(image?: string | null) {
    const avatar = lutraAvatar(image);
    if (!avatar) return image?.startsWith("https://") ? image : "";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><text x="16" y="25" font-size="24" text-anchor="middle">${avatar}</text></svg>`;
    return "data:image/svg+xml," + encodeURIComponent(svg);
}
