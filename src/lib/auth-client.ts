import { createAuthClient } from "better-auth/react";
import { anonymousClient } from "better-auth/client/plugins";
import { passkeyClient } from "@better-auth/passkey/client";
import { DEFAULT_CLOUD_URL, WEB_API_URL } from "./cloud-config";

// Better Auth rejects non-http origins (like tauri://localhost), so we must provide an explicit baseURL
const needsExplicitBase = typeof window !== "undefined" &&
  window.location?.protocol !== "http:" &&
  window.location?.protocol !== "https:";

const baseURL = needsExplicitBase ? DEFAULT_CLOUD_URL : WEB_API_URL;

export const authClient = createAuthClient({
  baseURL: baseURL || undefined!,
  plugins: [anonymousClient(), passkeyClient()],
});

export function createDesktopAuthClient(baseURL: string) {
  return createAuthClient({
    baseURL,
    plugins: [anonymousClient(), passkeyClient()],
  });
}
