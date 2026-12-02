/* Proxy Browser — Hardened Scramjet Service Worker for GitHub Pages */
"use strict";

const ADBLOCK_PATTERNS = [
  "googlesyndication.com", "googleadservices.com", "doubleclick.net",
  "adservice.google.com", "pagead2.googlesyndication.com",
  "adnxs.com", "appnexus.com", "amazon-adsystem.com", "rubiconproject.com",
  "pubmatic.com", "criteo.com", "criteo.net", "openx.net", "taboola.com",
  "outbrain.com", "moatads.com", "adsafeprotected.com", "scorecardresearch.com",
  "quantserve.com", "adsrvr.org", "bidswitch.net", "casalemedia.com",
  "smartadserver.com", "adform.net", "adroll.com", "hotjar.com",
  "facebook.com/tr", "ads-api.twitter.com", "analytics.twitter.com",
  "static.ads-twitter.com", "youtube.com/api/stats/ads", "youtube.com/pagead"
];

let adblockEnabled = true;

const swPath = self.location.pathname;
const basePath = swPath.substring(0, swPath.lastIndexOf("/") + 1);
const engineBase = basePath + "engine/";
const scramjetPrefix = basePath + "scramjet/";
const wasmPathname = engineBase + "scramjet.wasm.wasm";
self.basePath = basePath;

self.$scramjet = {
  files: {
    wasm: wasmPathname,
    all: engineBase + "scramjet.all.js",
    sync: engineBase + "scramjet.sync.js"
  }
};

importScripts(engineBase + "scramjet.all.js");
importScripts(engineBase + "baremux.js");

const { ScramjetServiceWorker } = $scramjetLoadWorker();
const scramjet = new ScramjetServiceWorker({
  prefix: scramjetPrefix
});

let cachedWasmJsPromise = null;

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(""));
}

function getWasmJsShim() {
  if (!cachedWasmJsPromise) {
    cachedWasmJsPromise = fetch(wasmPathname)
      .then((res) => {
        if (!res.ok) throw new Error("Failed to fetch WASM binary: HTTP " + res.status);
        return res.arrayBuffer();
      })
      .then((buf) => {
        const b64 = arrayBufferToBase64(buf);
        return (
          "if ('document' in self && document.currentScript) { document.currentScript.remove(); }\n" +
          "self.WASM = '" + b64 + "';\n"
        );
      })
      .catch((err) => {
        cachedWasmJsPromise = null;
        throw err;
      });
  }
  return cachedWasmJsPromise;
}

function decodeProxiedTarget(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.origin === self.location.origin && u.pathname.startsWith(scramjetPrefix)) {
      const encoded = u.pathname.slice(scramjetPrefix.length);
      return decodeURIComponent(encoded);
    }
  } catch (_) {}
  return String(rawUrl || "");
}

function isAdBlocked(rawUrl) {
  if (!adblockEnabled) return false;
  const target = decodeProxiedTarget(rawUrl).toLowerCase();
  if (!target || target.startsWith(self.location.origin.toLowerCase())) return false;
  return ADBLOCK_PATTERNS.some((p) => target.includes(p));
}

function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildErrorResponse(targetUrl, errMsg) {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Unable to load page</title>
<style>
  :root { color-scheme: dark light; }
  body {
    margin: 0; padding: 48px 20px; font: 14px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #202124; color: #e8eaed; display: flex; align-items: center; justify-content: center; min-height: 100vh; box-sizing: border-box;
  }
  .card {
    max-width: 480px; width: 100%; background: #292a2d; border: 1px solid #3c4043;
    border-radius: 14px; padding: 24px; box-shadow: 0 12px 32px rgba(0,0,0,.35);
  }
  h1 { margin: 0 0 8px; font-size: 19px; font-weight: 600; }
  p { margin: 0 0 14px; color: #9aa0a6; word-break: break-word; }
  code {
    display: block; padding: 10px 12px; border-radius: 8px; background: #1f2023;
    border: 1px solid #3c4043; color: #f28b82; font-size: 12px; margin-bottom: 18px;
    white-space: pre-wrap; word-break: break-word;
  }
  .actions { display: flex; gap: 10px; flex-wrap: wrap; }
  button {
    border: 1px solid #3c4043; border-radius: 999px; padding: 9px 18px; font: 600 13px/1 inherit;
    cursor: pointer; background: #35363a; color: #e8eaed;
  }
  button.primary { background: #8ab4f8; border-color: #8ab4f8; color: #202124; }
</style>
</head>
<body>
  <div class="card">
    <h1>Connection interrupted</h1>
    <p>Scramjet Service Worker could not load <strong>${escapeHtml(targetUrl)}</strong>.</p>
    <code>${escapeHtml(errMsg)}</code>
    <div class="actions">
      <button class="primary" onclick="location.reload()">Retry</button>
      <button onclick="try{parent.postMessage({type:'sw-fallback-request',url:${JSON.stringify(targetUrl)}},'*')}catch(_){}">Load via Fallback Worker</button>
    </div>
  </div>
</body>
</html>`;
  return new Response(html, {
    status: 502,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }
  });
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "config") {
    if (typeof data.adblock === "boolean") adblockEnabled = data.adblock;
  } else if (data.type === "ping") {
    const reply = { type: "pong", ready: Boolean(scramjet.config), basePath, adblock: adblockEnabled };
    if (event.ports && event.ports[0]) event.ports[0].postMessage(reply);
    else if (event.source && event.source.postMessage) event.source.postMessage(reply);
  }
});

self.addEventListener("fetch", (event) => {
  let reqUrl;
  try {
    reqUrl = new URL(event.request.url);
  } catch (_) {
    return;
  }

  // Fast-path: never intercept unrelated host assets or cross-origin CDN fetches
  if (reqUrl.origin !== self.location.origin) {
    return;
  }

  // 1. Intercept Scramjet WASM script tag requests and serve cached JS-wrapped WASM with valid JS MIME type
  if (reqUrl.pathname === wasmPathname) {
    event.respondWith(
      getWasmJsShim()
        .then((js) => new Response(js, {
          status: 200,
          headers: {
            "content-type": "application/javascript; charset=utf-8",
            "cache-control": "public, max-age=3600"
          }
        }))
        .catch((err) => new Response("// WASM shim error: " + String(err), {
          status: 500,
          headers: { "content-type": "application/javascript; charset=utf-8" }
        }))
    );
    return;
  }

  // 2. Only handle requests under the Scramjet proxy prefix
  if (!reqUrl.pathname.startsWith(scramjetPrefix)) {
    return;
  }

  // 3. Adblocker check against decoded destination URL
  if (isAdBlocked(event.request.url)) {
    event.respondWith(new Response(null, { status: 204 }));
    return;
  }

  // 4. Route through Scramjet Service Worker + BareMux Epoxy over Wisp
  event.respondWith((async () => {
    try {
      await scramjet.loadConfig();
      if (scramjet.route(event)) {
        return await scramjet.fetch(event);
      }
      return await fetch(event.request);
    } catch (err) {
      const targetUrl = decodeProxiedTarget(event.request.url);
      const isDoc = event.request.mode === "navigate" ||
        event.request.destination === "document" ||
        event.request.destination === "iframe";
      if (isDoc) {
        return buildErrorResponse(targetUrl, String((err && err.message) || err || "Proxy fetch failed"));
      }
      return new Response("Proxy fetch error: " + String((err && err.message) || err), {
        status: 502,
        headers: { "content-type": "text/plain; charset=utf-8" }
      });
    }
  })());
});
