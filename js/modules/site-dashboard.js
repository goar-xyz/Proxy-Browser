/* Proxy Browser — Site Protection Dashboard & Request Aggregator
 * Clean adaptation of request-details, protections, company normalization,
 * multi-source state bus, and breakage-reporting patterns. Zero 3P branding/telemetry.
 */
(function () {
  "use strict";
  const PB = (window.PB = window.PB || {});

  function removeTLD(entityName) {
    return String(entityName || "").replace(/\.[a-z]+$/i, "");
  }

  function normalizeCompanyName(companyName) {
    return removeTLD(String(companyName || "").toLowerCase()).replace(/[^a-z0-9]/g, "");
  }

  class Protections {
    constructor(unprotectedTemporary = false, enabledFeatures = ["contentBlocking"], allowlisted = false, denylisted = false) {
      this.unprotectedTemporary = Boolean(unprotectedTemporary);
      this.enabledFeatures = Array.isArray(enabledFeatures) ? enabledFeatures.slice() : ["contentBlocking"];
      this.allowlisted = Boolean(allowlisted);
      this.denylisted = Boolean(denylisted);
    }
    static default() {
      return new Protections(false, ["contentBlocking"], false, false);
    }
  }

  class AggregatedCompanyResponseData {
    constructor() {
      this.entitiesCount = 0;
      this.requestCount = 0;
      this.entities = {};
    }
    addRequest(request) {
      let hostname = "";
      try {
        hostname = new URL(request.url).hostname;
      } catch (_) {
        hostname = String(request.url || "unknown");
      }
      const cleanHost = hostname.replace(/^www\./i, "");
      const displayName = (request.entityName && String(request.entityName).trim()) || cleanHost || "Unknown";
      const key = normalizeCompanyName(displayName) || cleanHost;
      if (!this.entities[key]) {
        this.entities[key] = {
          displayName,
          prevalence: Number(request.prevalence) || 0,
          requests: []
        };
        this.entitiesCount++;
      }
      this.entities[key].requests.push(request);
      this.requestCount++;
    }
  }

  function createRequestDetails(requests = [], installedSurrogates = []) {
    const out = {
      all: new AggregatedCompanyResponseData(),
      blocked: new AggregatedCompanyResponseData(),
      allowed: {
        firstParty: new AggregatedCompanyResponseData(),
        adAttribution: new AggregatedCompanyResponseData(),
        ruleException: new AggregatedCompanyResponseData(),
        otherThirdParty: new AggregatedCompanyResponseData()
      },
      installedSurrogates: Array.isArray(installedSurrogates) ? installedSurrogates.slice() : []
    };
    for (const req of requests) {
      if (!req) continue;
      out.all.addRequest(req);
      const state = req.state || {};
      if ("blocked" in state) {
        out.blocked.addRequest(req);
      } else if ("allowed" in state) {
        const reason = state.allowed && state.allowed.reason;
        if (reason && out.allowed[reason]) {
          out.allowed[reason].addRequest(req);
        } else {
          out.allowed.otherThirdParty.addRequest(req);
        }
      }
    }
    return out;
  }

  const BREAKAGE_CATEGORIES = Object.freeze({
    blocked: "Blocked content or broken feature",
    layout: "Broken layout or overlapping elements",
    "empty-spaces": "Empty spaces on page",
    paywall: "Paywall or anti-adblock prompt",
    videos: "Video or audio won\u2019t play",
    comments: "Comments won\u2019t load",
    login: "Can\u2019t sign in",
    shopping: "Cart or checkout issue",
    other: "Something else"
  });

  function getBreakageCategories(opts = {}) {
    const list = Object.entries({ ...BREAKAGE_CATEGORIES, ...(opts.additional || {}) });
    if (opts.randomised) {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = list[i];
        list[i] = list[j];
        list[j] = tmp;
      }
    }
    const otherIdx = list.findIndex(([k]) => k === "other");
    if (otherIdx !== -1) list.push(list.splice(otherIdx, 1)[0]);
    return list;
  }

  // Unified reactive state bus (mirrors multi-platform communication.js pattern)
  const _state = {
    url: "",
    domain: "unknown",
    upgradedHttps: false,
    protections: Protections.default(),
    requestDetails: createRequestDetails([]),
    certificate: null,
    permissions: [],
    parentEntity: null,
    maliciousSiteStatus: null,
    breakageReports: []
  };
  const _listeners = new Set();

  function _emit() {
    const snap = getSnapshot();
    _listeners.forEach((fn) => {
      try { fn(snap); } catch (_) {}
    });
  }

  function getSnapshot() {
    return {
      url: _state.url,
      domain: _state.domain,
      upgradedHttps: _state.upgradedHttps,
      protections: _state.protections,
      requestDetails: _state.requestDetails,
      certificate: _state.certificate,
      permissions: _state.permissions.slice(),
      parentEntity: _state.parentEntity,
      maliciousSiteStatus: _state.maliciousSiteStatus,
      breakageReportCount: _state.breakageReports.length
    };
  }

  function onChange(fn) {
    if (typeof fn !== "function") return () => {};
    _listeners.add(fn);
    return () => _listeners.delete(fn);
  }

  function onChangeRequestData(url, rawRequests, installedSurrogates) {
    _state.url = String(url || "");
    try {
      _state.domain = new URL(_state.url).hostname.replace(/^www\./i, "");
    } catch (_) {
      _state.domain = "unknown";
    }
    _state.requestDetails = createRequestDetails(rawRequests || [], installedSurrogates || []);
    _emit();
  }

  function onChangeCertificateData(certData) {
    _state.certificate = certData || null;
    _emit();
  }

  function onChangeAllowedPermissions(perms) {
    _state.permissions = Array.isArray(perms) ? perms.slice() : [];
    _emit();
  }

  function onChangeProtectionStatus(protections, upgradedHttps) {
    if (protections) _state.protections = protections;
    if (typeof upgradedHttps === "boolean") _state.upgradedHttps = upgradedHttps;
    _emit();
  }

  function onChangeParentEntity(entity) {
    _state.parentEntity = entity || null;
    _emit();
  }

  function recordBreakageReport(report) {
    const entry = {
      url: String((report && report.url) || _state.url || ""),
      category: String((report && report.category) || "other"),
      description: String((report && report.description) || "").slice(0, 1000),
      timestamp: Date.now()
    };
    _state.breakageReports.push(entry);
    if (_state.breakageReports.length > 50) _state.breakageReports.shift();
    _emit();
    return entry;
  }

  function openBreakageDialog(opts = {}) {
    if (typeof document === "undefined") return null;
    const existing = document.getElementById("pb-breakage-dialog");
    if (existing) existing.remove();

    const dialog = document.createElement("dialog");
    dialog.id = "pb-breakage-dialog";
    dialog.style.cssText = [
      "padding:20px",
      "border-radius:20px",
      "border:1px solid var(--border,rgba(255,255,255,.14))",
      "background:var(--surface,#202124)",
      "color:var(--fg,#e8eaed)",
      "max-width:360px",
      "width:calc(100vw - 32px)",
      "box-shadow:0 16px 40px rgba(0,0,0,.45)",
      "font:14px/1.45 system-ui,-apple-system,Roboto,sans-serif"
    ].join(";");

    const title = document.createElement("h3");
    title.textContent = "Report a broken site";
    title.style.cssText = "margin:0 0 12px;font-size:16px;font-weight:600";
    dialog.appendChild(title);

    const form = document.createElement("form");
    form.method = "dialog";

    const list = document.createElement("div");
    list.style.cssText = "display:flex;flex-direction:column;gap:8px;margin-bottom:12px";
    getBreakageCategories({ randomised: Boolean(opts.randomised) }).forEach(([key, label], idx) => {
      const row = document.createElement("label");
      row.style.cssText = "display:flex;align-items:center;gap:10px;cursor:pointer";
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "pb-breakage-cat";
      radio.value = key;
      if (idx === 0) radio.checked = true;
      const span = document.createElement("span");
      span.textContent = label;
      row.appendChild(radio);
      row.appendChild(span);
      list.appendChild(row);
    });
    form.appendChild(list);

    const textarea = document.createElement("textarea");
    textarea.placeholder = "Optional details (stored locally in Diagnostics)";
    textarea.rows = 2;
    textarea.style.cssText = "width:100%;box-sizing:border-box;border-radius:10px;padding:8px 10px;border:1px solid var(--border,rgba(255,255,255,.16));background:transparent;color:inherit;font:inherit;resize:vertical;margin-bottom:14px";
    form.appendChild(textarea);

    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;justify-content:flex-end;gap:8px";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.textContent = "Cancel";
    cancelBtn.style.cssText = "padding:8px 14px;border-radius:18px;border:none;background:transparent;color:var(--accent,#8ab4f8);font-weight:500;cursor:pointer";
    cancelBtn.onclick = () => { dialog.close("cancel"); dialog.remove(); };

    const submitBtn = document.createElement("button");
    submitBtn.type = "submit";
    submitBtn.textContent = "Save report";
    submitBtn.style.cssText = "padding:8px 16px;border-radius:18px;border:none;background:var(--accent,#8ab4f8);color:#202124;font-weight:600;cursor:pointer";
    actions.appendChild(cancelBtn);
    actions.appendChild(submitBtn);
    form.appendChild(actions);

    form.addEventListener("submit", () => {
      const checked = form.querySelector('input[name="pb-breakage-cat"]:checked');
      const saved = recordBreakageReport({
        url: opts.url || _state.url,
        category: checked ? checked.value : "other",
        description: textarea.value.trim()
      });
      if (typeof opts.onSubmit === "function") opts.onSubmit(saved);
      dialog.remove();
    });

    dialog.appendChild(form);
    document.body.appendChild(dialog);
    if (typeof dialog.showModal === "function") dialog.showModal();
    return dialog;
  }


  // Incremental O(1) request ingestion (wired from HarTrafficRecorder)
  function recordRequest(req) {
    if (!req || !req.url) return;
    _state.requestDetails.all.addRequest(req);
    const state = req.state || {};
    if ("blocked" in state) {
      _state.requestDetails.blocked.addRequest(req);
    } else if ("allowed" in state) {
      const reason = state.allowed && state.allowed.reason;
      if (reason && _state.requestDetails.allowed[reason]) {
        _state.requestDetails.allowed[reason].addRequest(req);
      } else {
        _state.requestDetails.allowed.otherThirdParty.addRequest(req);
      }
    }
    _emit();
  }

  function getEntityBreakdown(limit = 20) {
    const ents = Object.values(_state.requestDetails.blocked.entities || {});
    ents.sort((a, b) => (b.prevalence - a.prevalence) || (b.requests.length - a.requests.length));
    return ents.slice(0, Math.max(1, Number(limit) || 20)).map((e) => ({
      displayName: e.displayName,
      prevalence: e.prevalence,
      requestCount: e.requests.length
    }));
  }

  // Site permission manager (mirrors v2/components/permissions.js)
  const PERM_KEY = "pb_site_perms_v1";
  const DEFAULT_PERM_OPTIONS = [
    { id: "ask", title: "Ask" },
    { id: "allow", title: "Allow" },
    { id: "deny", title: "Block" }
  ];

  function _readPermMap() {
    try {
      return JSON.parse(localStorage.getItem(PERM_KEY) || "{}") || {};
    } catch (_) {
      return {};
    }
  }

  function getSitePermissions(domain) {
    const d = String(domain || _state.domain || "unknown").replace(/^www\./i, "");
    const all = _readPermMap();
    return all[d] ? { ...all[d] } : {};
  }

  function setSitePermission(domain, permissionId, value) {
    const d = String(domain || _state.domain || "unknown").replace(/^www\./i, "");
    const id = String(permissionId || "").trim();
    if (!id) return false;
    const val = ["ask", "allow", "deny"].includes(value) ? value : "ask";
    const all = _readPermMap();
    all[d] = all[d] || {};
    all[d][id] = val;
    try {
      localStorage.setItem(PERM_KEY, JSON.stringify(all));
    } catch (_) {}
    _emit();
    return true;
  }

  // Clear-data summary builder (mirrors shared/js/ui/views/fire-dialog.js)
  function getFireSummary(opts = {}) {
    const clearHistory = Boolean(opts.clearHistory);
    const openTabs = Boolean(opts.openTabs);
    const site = opts.site ? String(opts.site) : "";
    const duration = opts.duration ? String(opts.duration) : "all";
    let scope = "Cookies & site data";
    if (clearHistory && openTabs) scope = "Tabs, history, cookies & site data";
    else if (clearHistory) scope = "History, cookies & site data";
    else if (openTabs) scope = "Open tabs, cookies & site data";
    return {
      key: `${clearHistory ? "H" : ""}${openTabs ? "T" : ""}C:${site ? "site" : duration}`,
      text: site
        ? `${scope} for ${site} will be cleared.`
        : (duration === "all" ? `All ${scope.toLowerCase()} will be cleared.` : `${scope} from the last ${duration} will be cleared.`),
      siteScopedHistoryNote: Boolean(site && clearHistory)
    };
  }


  function formatConnectionDetails(cert, upgradedHttps) {
    const isSecure = Boolean(cert || upgradedHttps || /^https:\/\//i.test(_state.url));
    const protocol = (cert && cert.protocol) || (isSecure ? "TLS" : "HTTP");
    const issuer = (cert && cert.issuer) || "";
    return {
      secure: isSecure,
      upgradedHttps: Boolean(upgradedHttps),
      protocol,
      issuer,
      summary: isSecure
        ? (upgradedHttps ? `Encrypted (${protocol}, upgraded to HTTPS)` : `Encrypted (${protocol})`)
        : "Not encrypted (HTTP)"
    };
  }

  function onChangeConsentManaged(status) {
    _state.cookiePromptManagementStatus = status || null;
    _emit();
  }

  function createToggleReportState() {
    let stage = "idle"; // idle -> prompt -> sent | dismissed
    let lastDomain = "";
    return {
      getState: () => ({ stage, lastDomain }),
      onProtectionDisabled: (domain) => { lastDomain = String(domain || ""); stage = "prompt"; },
      markSent: () => { stage = "sent"; },
      dismiss: () => { stage = "dismissed"; },
      reset: () => { stage = "idle"; lastDomain = ""; }
    };
  }

  PB.SiteDashboard = {
    removeTLD,
    normalizeCompanyName,
    Protections,
    AggregatedCompanyResponseData,
    createRequestDetails,
    BREAKAGE_CATEGORIES,
    getBreakageCategories,
    getSnapshot,
    onChange,
    onChangeRequestData,
    onChangeCertificateData,
    onChangeAllowedPermissions,
    onChangeProtectionStatus,
    onChangeParentEntity,
    recordRequest,
    getEntityBreakdown,
    DEFAULT_PERM_OPTIONS,
    getSitePermissions,
    setSitePermission,
    getFireSummary,
    formatConnectionDetails,
    onChangeConsentManaged,
    createToggleReportState,
    recordBreakageReport,
    openBreakageDialog
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = PB.SiteDashboard;
  }
})();
