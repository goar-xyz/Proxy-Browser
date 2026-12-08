# Proxy Browser — Modular GitHub Pages Project

## Architecture
- `index.html` — Application shell
- `manifest.json` — PWA manifest
- `sw.js` — Service Worker with Scramjet 2.1.0 (`$scramjetController.shouldRoute` / `route`) fetch interception + network-first PWA cache
- `css/styles.css` — Main stylesheet
- `js/core/` — `config-and-dom.js`, `wasm-db.js`, `state.js`, `pb-registry.js`
- `js/proxy/` — `worker-transport.js`, `proxy-nodes.js`, `scramjet-rewriter.js`, `nav-injector.js`, `proxy-importer.js`, `worker-pool.js`
- `js/modules/` — `webgpu.js`, `userscripts.js`, `lazy-libs.js`, `scramjet-sw.js`, `wisp-auto.js`, `auto-archive.js`, `capacitor-bridge.js`, `android-bridge.js`, `sync.js`, `split-view.js`, `palette.js`
- `js/browser/` — `downloads-web2zip.js`, `media-sniffer.js`, `pwa-webview.js`, `tabs.js`, `message-bus.js`, `form-auth.js`, `deep-search.js`, `har-vault.js`, `cache-eruda.js`, `pwa-android.js`, `self-healing.js`
- `js/ui/` — `settings-and-menus.js`, `cookie-editor.js`, `location-studio.js`
- `js/boot.js` — Startup `init()` orchestrator

## Deploy to GitHub Pages
1. Extract all files to your repository root.
2. Enable GitHub Pages in **Settings → Pages**.
3. Open your `https://<user>.github.io/<repo>/` URL over HTTPS.
