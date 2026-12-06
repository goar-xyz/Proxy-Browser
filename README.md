# Proxy Browser — GitHub Pages (Scramjet Service Worker Edition)

Live site: **https://goar-xyz.github.io/Proxy-Browser/**

An installable in-browser proxy powered by a self-hosted **Scramjet Service Worker** + **BareMux Epoxy over Wisp** engine with automatic Wisp failover, standalone Wisp Worker fallback, built-in DevTools (Console, Network/HAR 1.2, Elements, Storage, CSS & UserScripts), Split View, Command Palette (`Ctrl+K`), Cookie Editor, Location Studio, and SQLite WASM persistence.

## Key Features
- **Self-Hosted Scramjet & Libcurl Engine (`/engine/`)**: Serves clean, tracker-free `scramjet.all.js`, `scramjet.wasm.wasm`, `scramjet.sync.js`, `baremux.js`, and patched `libcurl-transport.mjs` directly from GitHub Pages with same-origin WASM JS shim interception in `sw.js` and full YouTube/Google HTTP/2 compatibility.
- **Custom HTTP / SOCKS5 / SOCKS4 Proxy Routing**: Route all Scramjet Service Worker traffic over Wisp through imported HTTP or SOCKS5/SOCKS4 proxies via Libcurl transport, with automatic Wisp relay failover and live latency testing.
- **Transparent Full HAR 1.2 Multi-Session Vault (IndexedDB + Git Auto-Sync)**: Silently records every browsing session's requests, headers, cookies, POST payloads, timings, and response bodies (without buffering heavy video/audio streams) into IndexedDB (up to 50 sessions), with single-session `.har` export, bulk `.zip` export, optional local folder auto-mirror, and silent background **Git Auto-Sync** via the GitHub Contents API (private-repo protection, auto-branch creation, SHA conflict recovery, and local-only PAT storage).
- **Real PWA Support**: Static `manifest.webmanifest` and app icon (`icon.png`) for native desktop & Android installability.
- **Power-User UX**: Desktop Tab Strip toggle, New Tab quick shortcuts, configurable on-screen virtual keyboard (`Off` / `Auto` / `Always On`), `Ctrl+K` Command Palette, `Ctrl+L` address bar focus, `Ctrl+F` find in page, `Alt+Left/Right` navigation, Split View, and Reader Mode.

## Repository Structure
- `index.html` — Main browser application shell, HAR 1.2 Vault & Git Auto-Sync runtime
- `sw.js` — Hardened Scramjet Service Worker (fast-path host bypass, cached WASM JS shim, decoded-URL adblocker, styled fallback error page)
- `bareworker.js` — Hardened BareMux SharedWorker (HTTP/2 header sanitization, transient retry & non-blocking `ReadableStream.tee()` HAR 1.2 capture)
- `engine/` — Self-hosted Scramjet (`scramjet.all.js`, `scramjet.wasm.wasm`, `scramjet.sync.js`), BareMux (`baremux.js`), and patched Libcurl transport (`libcurl-transport.mjs`)
- `manifest.webmanifest` & `icon.png` — Progressive Web App manifest and icon
- `.nojekyll` & `.github/workflows/static.yml` — GitHub Pages static deployment configuration

## Local Development
Serve the repository under `/Proxy-Browser/` (or `/`) over `http://localhost` so the Service Worker can register:

```bash
python -m http.server 8765
```

Then open `http://localhost:8765/`.

## License & Attribution

This project includes code derived from **[GUST](https://github.com/nautilus-os/GUST)** by **Nautilus Labs** (`nautilus-os/GUST`), which is licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)**.

In accordance with GNU AGPLv3 (§4, §5, §13):
- This repository retains the GNU AGPLv3 `LICENSE`.
- Original authorship by Nautilus Labs is credited above.
- Any modifications or hosted versions must remain under GNU AGPLv3 with corresponding source available.
