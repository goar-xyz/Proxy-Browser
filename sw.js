// Proxy Browser Service Worker
// Routes /scramjet/* traffic through Scramjet 2.1.0 (@mercuryworkshop/scramjet-controller@0.1.0)
// and provides fresh network-first app-shell caching + full HAR 1.2 telemetry.

importScripts("https://cdn.jsdelivr.net/npm/@mercuryworkshop/scramjet-controller@0.1.0/dist/controller.sw.js");

const APP_CACHE = "pb-app-shell-v5";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/styles.css"
];
const HAR_BC = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("pb-har") : null;
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

function _emitSwHar(req, res, startedAt) {
  if (!HAR_BC || !res) return Promise.resolve();
  try {
    const status = res.status || 200;
    const reqHeaders = {};
    try { req.headers.forEach((v, k) => { reqHeaders[k] = v; }); } catch (_) {}
    const resHeaders = {};
    try { res.headers.forEach((v, k) => { resHeaders[k] = v; }); } catch (_) {}
    const mimeType = (resHeaders["content-type"] || "application/octet-stream").split(";")[0].trim();
    const isText = /^(text\/|application\/(json|javascript|x-javascript|xml|xhtml\+xml|x-www-form-urlencoded)|.*\+json|.*\+xml)/i.test(mimeType);

    const targetUrl = (() => {
      try {
        if (self.$scramjetController && typeof self.$scramjetController.decodeUrl === "function") {
          return self.$scramjetController.decodeUrl(req.url) || req.url;
        }
      } catch (_) {}
      return req.url;
    })();

    const post = (bodyStr, isB64) => {
      try {
        HAR_BC.postMessage({
          startedDateTime: new Date(startedAt).toISOString(),
          time: Math.max(1, Date.now() - startedAt),
          url: targetUrl,
          method: req.method || "GET",
          reqHeaders,
          status,
          statusText: res.statusText || "OK",
          resHeaders,
          resBody: bodyStr,
          base64: isB64,
          mimeType
        });
      } catch (_) {}
    };

    if (NULL_BODY_STATUSES.has(status) || !res.body) {
      post("", false);
      return Promise.resolve();
    }

    const clone = res.clone();
    if (isText) {
      return clone.text().then((t) => post(t.slice(0, 1000000), false)).catch(() => post("", false));
    }
    return clone.arrayBuffer().then((buf) => {
      if (buf.byteLength > 1000000) return post("", false);
      const bytes = new Uint8Array(buf);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 8192) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
      }
      post(btoa(bin), true);
    }).catch(() => post("", false));
  } catch (_) {
    return Promise.resolve();
  }
}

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
    const startedAt = Date.now();
    event.respondWith(
      Promise.resolve(self.$scramjetController.route(event)).then((res) => {
        if (!res) return res;
        event.waitUntil(_emitSwHar(event.request, res, startedAt));
        if (NULL_BODY_STATUSES.has(res.status)) return res;
        try {
          const h = new Headers(res.headers);
          h.set("Referrer-Policy", "no-referrer");
          h.set("X-Content-Type-Options", "nosniff");
          return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
        } catch (_) { return res; }
      })
    );
    return;
  }

  // 2. Fresh network-first with cache fallback for same-origin GET app assets (prevents mobile stale shell vs fresh JS mismatch)
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  event.respondWith(
    fetch(req, { cache: "no-store" })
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
