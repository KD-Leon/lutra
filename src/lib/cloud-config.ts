const viteEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env ?? {};
const configuredApi = (viteEnv.VITE_API_URL || "").trim().replace(/\/+$/, "");
const configuredWeb = (viteEnv.VITE_WEB_URL || "").trim().replace(/\/+$/, "");

// Origin of the API server for the web build. Empty in development so the
// Vite proxy (and production single-origin builds) stay same-origin.
export const WEB_API_URL = configuredApi;

export function mcpUrl() {
    return (configuredWeb || configuredApi || window.location.origin) + "/mcp";
}

export function apiUrl(path: string): string {
    return `${WEB_API_URL}${path}`;
}

export function browserAuthReturnURL(path?: string): string {
    const currentOrigin = window.location.origin;
    const origin = configuredWeb || currentOrigin;
    const target = path ?? (currentOrigin && currentOrigin === origin
        ? `${window.location.pathname}${window.location.search}${window.location.hash}`
        : "/");
    return `${origin}${target.startsWith("/") ? target : `/${target}`}`;
}
