import { isChunkError, reloadForNewVersion } from "@/lib/chunk-reload";
import { initTheme } from "@/lib/dark-mode";

initTheme();

window.addEventListener("vite:preloadError", () => { reloadForNewVersion(); });

const page = /^\/welcome\/?$/.test(location.pathname) ? import("./pages/welcome") : import("./main");
page.catch((error) => {
    if (isChunkError(error) && reloadForNewVersion()) return;
    throw error;
});
