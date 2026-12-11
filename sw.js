// Proxy Browser Service Worker (PWABuilder Offline + Scramjet 2.1.0)
importScripts("https://cdn.jsdelivr.net/npm/@mercuryworkshop/scramjet-controller@0.1.0/dist/controller.sw.js");

const APP_CACHE = "pb-app-shell-v10";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/styles.css",
  "./icon-192.png",
  "./icon-512.png"
];
const OFFLINE_HTML = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline - Proxy Browser</title><style>body{margin:0;min-height:100dvh;display:flex;align-items:center;justify-content:center;background:#0b0f17;color:#e8eaed;font:15px/1.5 -apple-system,BlinkMacSystemFont,sans-serif;text-align:center;padding:24px}.box{max-width:360px}button{margin-top:14px;padding:10px 20px;border-radius:999px;border:0;background:#8ab4f8;color:#0b0f17;font-weight:600;cursor:pointer}</style></head><body><div class="box"><h2>You're Offline</h2><p>Proxy Browser couldn't reach the network. Check your connection and retry.</p><button onclick="location.reload()">Retry</button></div></body></html>`;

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
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== APP_CACHE).map((k) => caches.delete(k)));
    if (self.registration && self.registration.navigationPreload) {
      await self.registration.navigationPreload.enable().catch(() => {});
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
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

  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  event.respondWith((async () => {
    try {
      const preload = event.preloadResponse ? await event.preloadResponse : null;
      const res = preload || await fetch(req, { cache: "no-store" });
      if (res && res.ok && res.type === "basic") {
        const copy = res.clone();
        caches.open(APP_CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
      }
      return res;
    } catch (_) {
      const cached = await caches.match(req);
      if (cached) return cached;
      if (req.mode === "navigate") {
        return (await caches.match("./index.html")) || new Response(OFFLINE_HTML, { status: 200, headers: { "Content-Type": "text/html;charset=utf-8" } });
      }
      return Response.error();
    }
  })());
});
