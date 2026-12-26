import { createAuthClient } from "better-auth/react";
import { anonymousClient } from "better-auth/client/plugins";
import { passkeyClient } from "@better-auth/passkey/client";
import { WEB_API_URL } from "./cloud-config";

export const authClient = createAuthClient({
  baseURL: WEB_API_URL || undefined,
  plugins: [anonymousClient(), passkeyClient()],
});
