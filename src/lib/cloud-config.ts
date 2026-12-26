const configuredCloud = (import.meta.env.VITE_CLOUD_URL || "").trim().replace(/\/+$/, "");
const configuredApi = (import.meta.env.VITE_API_URL || "").trim().replace(/\/+$/, "");
const configuredWeb = (import.meta.env.VITE_WEB_URL || "").trim().replace(/\/+$/, "");

export const DEFAULT_CLOUD_URL = configuredCloud || "https://kern.local";

// Origin of the API server for the web build. Empty in development so the
// Vite proxy (and production single-origin builds) stay same-origin.
export const WEB_API_URL = configuredApi;

// Public frontend origin used by native shells for browser pages such as
// /auth/passkey and /privacy. Defaults to the cloud origin for single-origin
// deployments.
export const DEFAULT_WEB_URL = configuredWeb || DEFAULT_CLOUD_URL;

export function apiUrl(path: string): string {
    return `${WEB_API_URL}${path}`;
}

export function browserAuthReturnURL(path?: string): string {
    const configuredWeb = (import.meta.env.VITE_WEB_URL || "").trim().replace(/\/+$/, "");
    const currentOrigin = typeof window !== "undefined" && /^https?:$/.test(window.location.protocol)
        ? window.location.origin
        : "";
    const origin = configuredWeb || currentOrigin || DEFAULT_CLOUD_URL;
    const target = path ?? (currentOrigin && currentOrigin === origin
        ? `${window.location.pathname}${window.location.search}${window.location.hash}`
        : "/");
    return `${origin}${target.startsWith("/") ? target : `/${target}`}`;
}
