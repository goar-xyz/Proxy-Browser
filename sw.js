// Proxy Browser Service Worker
// Routes /scramjet/* traffic through Scramjet 2.1.0 (@mercuryworkshop/scramjet-controller@0.1.0)
// and provides network-first app-shell caching for GitHub Pages PWA assets.

importScripts("https://cdn.jsdelivr.net/npm/@mercuryworkshop/scramjet-controller@0.1.0/dist/controller.sw.js");

const APP_CACHE = "pb-app-shell-v3";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/styles.css"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(APP_CACHE)
      .then((cache) => cache.addAll(PRECACHE_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== APP_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  // 1. Intercept and route all Scramjet 2.1.0 proxied requests
  if (self.$scramjetController && self.$scramjetController.shouldRoute(event)) {
    event.respondWith(
      Promise.resolve(self.$scramjetController.route(event)).then((res) => {
        try{
          const h = new Headers(res.headers);
          h.set('Referrer-Policy', 'no-referrer');
          h.set('X-Content-Type-Options', 'nosniff');
          return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
        }catch(_){ return res; }
      })
    );
    return;
  }

  // 2. Network-first with cache fallback for same-origin GET app assets
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(APP_CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
