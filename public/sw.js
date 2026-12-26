const CACHE_NAME = "lutra-v4";

// Static assets to precache on install (never cache the HTML shell here —
// index.html references content-hashed JS/CSS, so a stale cached copy serves
// 404 asset URLs after every deploy).
const PRECACHE = ["/logo.svg", "/favicon.ico", "/icon512_rounded.png?v=4", "/icon512_maskable.png?v=4"];

self.addEventListener("install", (e) => {
    e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(PRECACHE)));
    self.skipWaiting();
});

self.addEventListener("activate", (e) => {
    // Evict old caches (including the old kern-v1 shell cache)
    e.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener("fetch", (e) => {
    const url = new URL(e.request.url);

    // API + WebSocket requests: network only, never cache
    if (url.pathname.startsWith("/api/") || e.request.headers.get("upgrade") === "websocket") {
        return;
    }

    // Navigations / HTML: network-first so a fresh deploy's hashed assets are
    // always picked up; fall back to the cached shell only when offline.
    if (e.request.mode === "navigate") {
        e.respondWith(
            fetch(e.request).then((res) => {
                if (res.ok) {
                    const clone = res.clone();
                    caches.open(CACHE_NAME).then((c) => c.put("/", clone));
                }
                return res;
            }).catch(() => caches.match("/"))
        );
        return;
    }

    // Static assets: stale-while-revalidate (content-hashed files are immutable
    // in practice, and the background fetch repairs any stale entry).
    e.respondWith(
        caches.match(e.request).then((cached) => {
            const fetchPromise = fetch(e.request).then((res) => {
                if (res.ok) {
                    const clone = res.clone();
                    caches.open(CACHE_NAME).then((c) => c.put(e.request, clone));
                }
                return res;
            });
            return cached || fetchPromise;
        })
    );
});
