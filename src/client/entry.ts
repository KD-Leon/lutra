import { isChunkError, reloadForNewVersion } from "@/lib/chunk-reload";
import { initTheme } from "@/lib/dark-mode";

initTheme();

window.addEventListener("vite:preloadError", () => { reloadForNewVersion(); });

function loadPage() {
    switch (location.pathname.replace(/\/$/, "")) {
        case "/reset-password": return import("./pages/reset-password");
        case "/agents": return import("./pages/agents");
        case "/welcome": return import("./pages/welcome");
        case "/changelog": return import("./pages/changelog");
        default: return import("./main");
    }
}

loadPage().catch((error) => {
    if (isChunkError(error) && reloadForNewVersion()) return;
    throw error;
});
