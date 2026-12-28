/* Minimal zero-dependency Service Worker for SAKSHI offline /verify shell reload.
 * Explicitly NEVER caches /api/* calls so live verification is always fresh.
 */
const CACHE_NAME = "sakshi-offline-v1";
const PRECACHE_URLS = ["/verify", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      for (const url of PRECACHE_URLS) {
        try {
          await cache.add(url);
        } catch {
          // Ignore individual precache failures (e.g., offline during install)
        }
      }
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // NEVER cache API requests
  if (url.pathname.startsWith("/api/") || url.pathname === "/api") {
    return;
  }

  // HTML navigations: network-first, falling back to cached /verify shell when offline
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok && url.pathname.startsWith("/verify")) {
            const copy = res.clone();
            void caches
              .open(CACHE_NAME)
              .then((cache) => cache.put("/verify", copy))
              .catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached =
            (await caches.match("/verify")) ||
            (await caches.match(req)) ||
            (await caches.match("/"));
          if (cached) return cached;
          return new Response(
            "Offline — open /verify once while online to cache the verification shell.",
            { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }
          );
        })
    );
    return;
  }

  // Static Next.js assets: stale-while-revalidate
  if (url.pathname.startsWith("/_next/static/") || url.pathname === "/manifest.webmanifest") {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        const fetchPromise = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              cache.put(req, res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => cached);
        return cached || (await fetchPromise) || Response.error();
      })
    );
  }
});
