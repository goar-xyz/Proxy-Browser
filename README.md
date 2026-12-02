# Proxy Browser — GitHub Pages (Scramjet Service Worker Edition)

Live site: **https://goar-xyz.github.io/Proxy-Browser/**

An installable in-browser proxy powered by a self-hosted **Scramjet Service Worker** + **BareMux Epoxy over Wisp** engine with automatic Wisp failover, standalone Wisp Worker fallback, built-in DevTools (Console, Network/HAR 1.2, Elements, Storage, CSS & UserScripts), Split View, Command Palette (`Ctrl+K`), Cookie Editor, Location Studio, and SQLite WASM persistence.

## Key Features
- **Self-Hosted Scramjet Engine (`/engine/`)**: Serves clean, tracker-free `scramjet.all.js`, `scramjet.wasm.wasm`, `scramjet.sync.js`, and `baremux.js` directly from GitHub Pages with same-origin WASM JS shim interception in `sw.js` (zero MIME-type errors and zero third-party telemetry beacons).
- **Automatic Wisp Relay Failover & Latency Tester**: Probes live Wisp relays (`wss://wisp.mercurywork.shop/`, `wss://anura.pro/`, or any custom `wss://` endpoint) and connects to the lowest-latency healthy server automatically.
- **Dual-Mode Engine**: Automatically runs full Service Worker proxying (`scramjet/`) with one-click fallback to the Standalone Wisp Worker mode from Settings or any error page.
- **Real PWA Support**: Static `manifest.webmanifest` and app icon (`icon.png`) for native desktop & Android installability.
- **Power-User UX**: Desktop Tab Strip toggle, New Tab quick shortcuts, configurable on-screen virtual keyboard (`Off` / `Auto` / `Always On`), `Ctrl+K` Command Palette, `Ctrl+L` address bar focus, `Ctrl+F` find in page, `Alt+Left/Right` navigation, Split View, Reader Mode, and HAR 1.2 session export/import.

## Repository Structure
- `index.html` — Main browser application shell & runtime
- `sw.js` — Hardened Scramjet Service Worker (fast-path host bypass, cached WASM JS shim, decoded-URL adblocker, styled fallback error page)
- `bareworker.js` — BareMux SharedWorker transport bridge
- `engine/` — Self-hosted Scramjet (`scramjet.all.js`, `scramjet.wasm.wasm`, `scramjet.sync.js`) and BareMux (`baremux.js`)
- `manifest.webmanifest` & `icon.png` — Progressive Web App manifest and icon
- `.nojekyll` & `.github/workflows/static.yml` — GitHub Pages static deployment configuration

## Local Development
Serve the repository under `/Proxy-Browser/` (or `/`) over `http://localhost` so the Service Worker can register:

```bash
python -m http.server 8765
```

Then open `http://localhost:8765/`.
