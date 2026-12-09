# Proxy Browser — Scramjet 2.1.0 + Wisp PWA (Vercel & GitHub Pages)

## Architecture
- `index.html` — Application shell & PWA UI
- `proxies.html` & `api.html` — Live proxy status dashboard & developer API docs
- `manifest.json` & `icon-*.png` / `icon.svg` — Installable PWA manifest & icons
- `sw.js` — Service Worker with Scramjet 2.1.0 (`$scramjetController`) fetch interception + network-first PWA cache
- `css/styles.css` — Main stylesheet
- `js/core/`, `js/proxy/`, `js/modules/`, `js/browser/`, `js/ui/`, `js/boot.js` — Modular browser runtime
- `api/` — Zero-dependency Vercel Serverless Functions:
  - `api/session.js` — Transparent S3 encrypted session vault (`GET` / `PUT` / `DELETE` by validated `sessionId`, keeping S3 keys in server-side env vars)
  - `api/doh.js` — CORS-free DNS-over-HTTPS resolver (Cloudflare + Google race)
  - `api/proxy-check.js` — Edge latency & HTTP/Wisp health probe (with SSRF protection)
  - `api/fetch.js` — Edge HTTP/CORS fallback relay (with SSRF protection)
- `vercel.json` — Enables `Cross-Origin-Opener-Policy: same-origin` & `Cross-Origin-Embedder-Policy: credentialless` (`SharedArrayBuffer` / multi-threaded WASM), instant `sw.js` updates, and `/api/*` routing
- `.env.example` — Template showing where to add your rotated S3 credentials

## Deploy to Vercel (Recommended)
1. Import this repository in **Vercel** (Framework Preset: **Other**, Build Command: *empty*, Output Directory: `.`).
2. Copy the keys from `.env.example` into **Vercel → Project Settings → Environment Variables**:
   - `S3_ENDPOINT` = `https://s3.eu-paris-1.megas4.com`
   - `S3_REGION` = `eu-paris-1`
   - `S3_BUCKET` = your bucket name (e.g. `proxy-browser-sessions`)
   - `S3_PREFIX` = `sessions`
   - `S3_ACCESS_KEY_ID` = your **rotated** Access Key ID
   - `S3_SECRET_ACCESS_KEY` = your **rotated** Secret Access Key
3. Deploy. `PB.S3Sessions` automatically detects `/api/session` and stores only client-side AES-256-GCM encrypted `.pbenc` blobs—your S3 keys never touch the browser, and no user can list or decrypt another user's session.

## Deploy to GitHub Pages (Static Fallback)
1. Enable GitHub Pages in **Settings → Pages** on the `main` branch.
2. Because GitHub Pages has no server-side runtime, `/api/*` endpoints are inactive there; `PB.S3Sessions` automatically falls back to **Client S3 / Pre-signed URL** mode in Settings.
