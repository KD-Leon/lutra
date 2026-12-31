export const guestDomain = "guests.lutra.invalid";

export function contactEmail(email?: string | null) {
    if (!email || email.endsWith("@accounts.lutra.invalid") || email.endsWith("@" + guestDomain)) return null;
    return email;
}

export function validAccountEmail(email: string) {
    if (email.length > 254 || !contactEmail(email.toLowerCase())) return false;
    const [local, domain, extra] = email.split("@");
    if (!domain || extra !== undefined || local.length > 64 || !domain.includes(".")) return false;
    return local.split(".").every(part => /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/i.test(part))
        && domain.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

type AuthFields = { email: string; displayName: string; password: string; confirmation: string; otp: string };
type FieldError = 'invalidEmail' | 'invalidName' | 'passwordRequired' | 'passwordLength' | 'passwordMismatch' | 'confirmRequired' | 'codeFormat';

export function validDisplayName(value: string) {
    const name = value.trim();
    return name.length > 0 && name.length <= 48;
}

export function passwordErrors(password: string, confirmation: string) {
    const errors: Partial<Record<"password" | "confirmation", FieldError>> = {};
    if (!password) errors.password = 'passwordRequired';
    else if (password.length < 8 || password.length > 128) errors.password = 'passwordLength';
    if (!confirmation) errors.confirmation = 'confirmRequired';
    else if (confirmation !== password) errors.confirmation = 'passwordMismatch';
    return errors;
}

export function authFieldErrors(fields: AuthFields, registering: boolean) {
    const errors: Partial<Record<keyof AuthFields, FieldError>> = {};
    const { email, displayName, password, confirmation, otp } = fields;
    if (!validAccountEmail(email.trim())) errors.email = 'invalidEmail';
    if (!password) errors.password = 'passwordRequired';
    if (registering) {
        if (!validDisplayName(displayName)) errors.displayName = 'invalidName';
        Object.assign(errors, passwordErrors(password, confirmation));
        if (!/^[0-9]{6}$/.test(otp)) errors.otp = 'codeFormat';
    }
    return errors;
}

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
