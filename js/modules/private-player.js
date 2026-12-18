/* Proxy Browser — Private YouTube Player (youtube-nocookie.com, zero branding/telemetry) */
(function () {
  "use strict";
  const PB = (window.PB = window.PB || {});

  const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
  const YT_HOST_RE = /^(?:www\.|m\.|music\.|gaming\.)?(?:youtube\.com|youtube-nocookie\.com)$/i;
  const YT_SHORT_RE = /^(?:www\.)?youtu\.be$/i;

  function parseTimestamp(raw) {
    if (raw === null || raw === undefined || raw === "") return null;
    const str = String(raw).trim().toLowerCase();
    if (/^\d+$/.test(str)) return parseInt(str, 10);
    const m = str.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
    if (!m || (!m[1] && !m[2] && !m[3])) return null;
    return (parseInt(m[1] || "0", 10) * 3600) +
           (parseInt(m[2] || "0", 10) * 60) +
           parseInt(m[3] || "0", 10);
  }

  function parseYouTubeUrl(input) {
    if (!input) return null;
    const raw = String(input).trim();
    if (VIDEO_ID_RE.test(raw)) {
      return { videoId: raw, startSeconds: null };
    }
    let url;
    try {
      url = new URL(raw);
    } catch (_) {
      return null;
    }
    let videoId = null;
    if (YT_SHORT_RE.test(url.hostname)) {
      const seg = url.pathname.replace(/^\/+/, "").split("/")[0];
      if (VIDEO_ID_RE.test(seg)) videoId = seg;
    } else if (YT_HOST_RE.test(url.hostname)) {
      const v = url.searchParams.get("v");
      if (v && VIDEO_ID_RE.test(v)) {
        videoId = v;
      } else {
        const m = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([a-zA-Z0-9_-]{11})(?:[/?#]|$)/);
        if (m) videoId = m[1];
      }
    }
    if (!videoId) return null;
    const startSeconds = parseTimestamp(url.searchParams.get("t") || url.searchParams.get("start"));
    return { videoId, startSeconds };
  }

  function buildEmbedUrl(input, opts = {}) {
    const parsed = parseYouTubeUrl(input);
    if (!parsed) return null;
    const embed = new URL(`https://www.youtube-nocookie.com/embed/${parsed.videoId}`);
    embed.searchParams.set("rel", "0");
    embed.searchParams.set("modestbranding", "1");
    if (opts.autoplay) embed.searchParams.set("autoplay", "1");
    const start = opts.startSeconds != null ? opts.startSeconds : parsed.startSeconds;
    if (start != null && start > 0) embed.searchParams.set("start", String(start));
    if (opts.controls === false) embed.searchParams.set("controls", "0");
    return embed.toString();
  }

  function classifyError(reasonOrText) {
    const s = String(reasonOrText || "").toLowerCase();
    if (/age[- ]restricted|confirm your age|inappropriate for some users/.test(s)) return "age-restricted";
    if (/sign in to confirm|not a bot|sign-in-required|verify you are human/.test(s)) return "sign-in-required";
    if (/playback on other websites has been disabled|embedding disabled|no-embed|video unavailable/.test(s)) return "no-embed";
    return "unknown";
  }

  function injectPipStyles(doc) {
    const target = doc || document;
    if (!target || typeof CSSStyleSheet === "undefined") return false;
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync("button.ytp-pip-button { display: inline-block !important; }");
      target.adoptedStyleSheets = [...(target.adoptedStyleSheets || []), sheet];
      return true;
    } catch (_) {
      return false;
    }
  }

  function createFocusMode(container, opts = {}) {
    if (!container || typeof window === "undefined") {
      return { destroy() {} };
    }
    const idleMs = Number(opts.idleMs) > 0 ? Number(opts.idleMs) : 2000;
    const minHeight = Number(opts.minHeight) > 0 ? Number(opts.minHeight) : 450;
    let timer = null;

    const reset = () => {
      if (timer) clearTimeout(timer);
      container.classList.remove("pb-focus-idle");
      if (window.innerHeight < minHeight) return;
      timer = setTimeout(() => {
        if (window.innerHeight >= minHeight) {
          container.classList.add("pb-focus-idle");
        }
      }, idleMs);
    };

    const events = ["mousemove", "touchstart", "keydown", "pointerdown", "resize"];
    events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    reset();

    return {
      reset,
      destroy() {
        if (timer) clearTimeout(timer);
        events.forEach((ev) => window.removeEventListener(ev, reset));
        container.classList.remove("pb-focus-idle");
      }
    };
  }

  function clearTrackingStorage(win) {
    const target = win || (typeof window !== "undefined" ? window : null);
    if (!target) return 0;
    let removed = 0;
    for (const storeName of ["localStorage", "sessionStorage"]) {
      try {
        const store = target[storeName];
        if (!store || typeof store.length !== "number") continue;
        const keys = [];
        for (let i = 0; i < store.length; i++) {
          const k = store.key(i);
          if (k && !k.startsWith("yt-player")) keys.push(k);
        }
        keys.forEach((k) => {
          store.removeItem(k);
          removed++;
        });
      } catch (_) {}
    }
    return removed;
  }


  function rewriteWatchLinks(root, opts = {}) {
    const target = root || (typeof document !== "undefined" ? document : null);
    if (!target || typeof target.querySelectorAll !== "function") return 0;
    const anchors = target.querySelectorAll('a[href*="youtube.com/watch"], a[href*="youtu.be/"], a[href*="youtube.com/shorts/"]');
    let count = 0;
    anchors.forEach((a) => {
      const embedUrl = buildEmbedUrl(a.href, opts);
      if (embedUrl) {
        a.dataset.pbOriginalHref = a.href;
        a.href = embedUrl;
        a.rel = "noopener noreferrer";
        count++;
      }
    });
    return count;
  }

  PB.PrivatePlayer = {
    VIDEO_ID_RE,
    parseTimestamp,
    parseYouTubeUrl,
    buildEmbedUrl,
    classifyError,
    injectPipStyles,
    createFocusMode,
    clearTrackingStorage,
    rewriteWatchLinks
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = PB.PrivatePlayer;
  }
})();
