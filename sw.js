/* ARJO Gallery service worker.
   Network-first keeps installed PWAs current; the cache is an offline fallback.
   Only successful same-origin GET responses for this app's own assets are
   cached, and only this app's caches are ever cleaned up: other apps on the
   same origin keep their caches. */

const CACHE = "arjogallery-v15";
const CORE_ASSETS = ["./", "index.html", "style.css", "app.js", "guide.js", "locale-en.js", "manifest.json"];
const OPTIONAL_ASSETS = ["icon.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png", "favicon.ico", "icon.svg", "arj-home.webp", "arj-donate.webp", "disguise/calculator.png", "disguise/notes.png", "disguise/tasks.png", "disguise/music.png", "disguise/health.png"];
const CACHEABLE = new Set([...CORE_ASSETS, ...OPTIONAL_ASSETS]);

function assetName(url) {
  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath)) return null;
  const name = url.pathname.slice(scopePath.length) || "./";
  return name === "" ? "./" : name;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then(async (cache) => {
        // Core text assets are required for a working offline app: if one
        // cannot be fetched, install fails and the browser retries later
        // instead of claiming offline support that is not there.
        await Promise.all(CORE_ASSETS.map((asset) => cache.add(asset)));
        // Optional binary icons are tolerant: a text-only repository
        // snapshot without uploaded PNG/ICO files must still install.
        await Promise.allSettled(OPTIONAL_ASSETS.map((asset) => cache.add(asset)));
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("arjogallery-") && key !== CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const name = assetName(url);
  const isNavigation = request.mode === "navigate";
  if (!isNavigation && !CACHEABLE.has(name)) return; // not this app's asset: leave it alone

  event.respondWith(
    fetch(request)
      .then(async (response) => {
        if (response.ok && response.status !== 206 && !request.headers.has("range")) {
          try {
            const cache = await caches.open(CACHE);
            await cache.put(request, response.clone());
          } catch {
            // Full/blocked cache storage must never break a page that the
            // network just served successfully.
          }
        }
        return response;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE);
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) return cached;
        if (isNavigation) {
          const shell = await cache.match("./");
          if (shell) return shell;
        }
        throw new Error("Offline and no cached response is available.");
      })
  );
});
