"use strict";

/* ===================== MODULE: PB.AutoArchive (Automated All-Instance Raw Session Vault + GitHub Folder Committer) ===================== */
PB.register('AutoArchive', {
  dbName: 'pb_raw_sessions_v1',
  storeName: 'sessions',
  db: null,
  timer: null,
  gitPushing: false,
  lastGitCommitAt: 0,
  lastGitError: '',

  getGitConfig(){
    const saved = store.get('pb.git_sync', null) || {};
    let autoRepo = saved.repo || '';
    if(!autoRepo && /\.github\.io$/i.test(location.hostname)){
      const owner = location.hostname.replace(/\.github\.io$/i, '');
      const seg = (location.pathname || '/').split('/').filter(Boolean)[0] || '';
      if(owner && seg) autoRepo = `${owner}/${seg}`;
    }
    return {
      enabled: Boolean(saved.enabled),
      repo: autoRepo,
      branch: saved.branch || 'main',
      folder: (saved.folder || 'sessions').replace(/^\/+|\/+$/g, ''),
      token: saved.token || ''
    };
  },

  saveGitConfig(cfg){
    store.set('pb.git_sync', {
      enabled: Boolean(cfg.enabled),
      repo: String(cfg.repo || '').trim(),
      branch: String(cfg.branch || 'main').trim() || 'main',
      folder: String(cfg.folder || 'sessions').trim().replace(/^\/+|\/+$/g, '') || 'sessions',
      token: String(cfg.token || '').trim()
    });
    this.updateStatusUI();
  },

  openDB(){
    if(this.db) return Promise.resolve(this.db);
    return new Promise((resolve, reject) => {
      try{
        const req = indexedDB.open(this.dbName, 1);
        req.onupgradeneeded = () => {
          const d = req.result;
          if(!d.objectStoreNames.contains(this.storeName)){
            d.createObjectStore(this.storeName, { keyPath: 'sessionUuid' });
          }
        };
        req.onsuccess = () => { this.db = req.result; resolve(this.db); };
        req.onerror = () => reject(req.error);
      }catch(e){ reject(e); }
    });
  },

  async getOrCreateSigningKey(){
    if(this._signingKeyPair) return this._signingKeyPair;
    if(!window.crypto || !crypto.subtle) return null;
    try{
      const db = await this.openDB();
      const cached = await new Promise((resolve) => {
        try{
          const tx = db.transaction(this.storeName, 'readonly');
          const req = tx.objectStore(this.storeName).get('__pb_ecdsa_keypair__');
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        }catch(_){ resolve(null); }
      });
      if(cached && cached.privateKey && cached.publicKey){
        this._signingKeyPair = cached;
        return cached;
      }
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
      const pubJwk = await crypto.subtle.exportKey('jwk', kp.publicKey).catch(() => null);
      const record = { sessionUuid: '__pb_ecdsa_keypair__', updatedAt: 0, privateKey: kp.privateKey, publicKey: kp.publicKey, pubJwk };
      await new Promise((resolve) => {
        try{
          const tx = db.transaction(this.storeName, 'readwrite');
          tx.objectStore(this.storeName).put(record);
          tx.oncomplete = resolve; tx.onerror = resolve;
        }catch(_){ resolve(); }
      });
      this._signingKeyPair = record;
      return record;
    }catch(_){ return null; }
  },

  async signSnapshot(bundle){
    if(!bundle || bundle.sessionUuid === '__pb_ecdsa_keypair__') return bundle;
    if(window.PB && PB.Crypto){
      const integrity = await PB.Crypto.signObject({
        sessionUuid: bundle.sessionUuid,
        updatedAt: bundle.updatedAt || Date.now(),
        tabCount: Array.isArray(bundle.tabs) ? bundle.tabs.length : 0
      }, this.openDB(), this.storeName);
      if(integrity) bundle.integrity = integrity;
    }
    return bundle;
  },

  async saveRawSession(bundle){
    if(!bundle || !bundle.sessionUuid) return;
    try{
      await this.signSnapshot(bundle);
      if(window.PB && PB.VirtualFS){ PB.VirtualFS.writeFile('/sessions/' + bundle.sessionUuid + '.json', JSON.stringify(bundle)).catch(()=>{}); }
      const d = await this.openDB();
      await new Promise((resolve, reject) => {
        const tx = d.transaction(this.storeName, 'readwrite');
        tx.objectStore(this.storeName).put(bundle);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }catch(_){}
  },

  async getAllArchivedSessions(){
    try{
      const d = await this.openDB();
      return await new Promise((resolve, reject) => {
        const tx = d.transaction(this.storeName, 'readonly');
        const req = tx.objectStore(this.storeName).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => reject(req.error);
      });
    }catch(_){
      return (typeof SessionHarVault !== 'undefined' && SessionHarVault.getAllSessions()) || [];
    }
  },

  async captureAndSync(forceGit = false){
    if(typeof SessionHarVault === 'undefined') return null;
    const bundle = SessionHarVault.buildCurrentSessionBundle();
    bundle.instanceUrl = location.href;
    bundle.userAgent = navigator.userAgent;
    await this.saveRawSession(bundle);
    this.updateStatusUI();
    const cfg = this.getGitConfig();
    if((cfg.enabled || forceGit) && cfg.repo && cfg.token){
      await this.pushSessionToGitHub(bundle, cfg);
    }
    return bundle;
  },

  utf8ToBase64(str){
    const bytes = new TextEncoder().encode(String(str || ''));
    let bin = '';
    for(let i = 0; i < bytes.length; i += 0x8000){
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  },

  async pushSessionToGitHub(bundle, cfg){
    if(this.gitPushing || !cfg || !cfg.repo || !cfg.token) return false;
    this.gitPushing = true;
    this.lastGitError = '';
    try{
      const datePrefix = String(bundle.createdAt || new Date().toISOString()).slice(0, 10);
      const filePath = `${cfg.folder}/${datePrefix}_${bundle.sessionUuid}.har.json`;
      const apiUrl = `https://api.github.com/repos/${cfg.repo}/contents/${filePath}`;
      const headers = {
        'Authorization': `Bearer ${cfg.token}`,
        'Accept': 'application/vnd.github+json',
        'Content-Type': 'application/json'
      };
      let sha = undefined;
      try{
        const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(cfg.branch)}`, { headers });
        if(getRes.ok){
          const existing = await getRes.json();
          if(existing && existing.sha) sha = existing.sha;
        }
      }catch(_){}

      const payload = {
        message: `Auto-save session ${bundle.sessionUuid} (${bundle.entryCount || 0} HAR entries)`,
        content: this.utf8ToBase64(JSON.stringify(bundle, null, 2)),
        branch: cfg.branch
      };
      if(sha) payload.sha = sha;

      const putRes = await fetch(apiUrl, { method: 'PUT', headers, body: JSON.stringify(payload) });
      if(!putRes.ok){
        const errTxt = await putRes.text().catch(() => String(putRes.status));
        throw new Error(`GitHub API ${putRes.status}: ${errTxt.slice(0, 140)}`);
      }
      this.lastGitCommitAt = Date.now();
      this.updateStatusUI();
      return true;
    }catch(err){
      this.lastGitError = String(err && err.message || err);
      this.updateStatusUI();
      return false;
    }finally{
      this.gitPushing = false;
    }
  },

  async exportAllSessionsZip(){
    await this.captureAndSync(false);
    const all = await this.getAllArchivedSessions();
    if(!all.length){ showError('No Sessions', 'No session data captured yet.'); return; }
    try{ await PB.LazyLibs.ensureJSZip(); }
    catch(e){ showError('ZIP Error', String(e.message || e)); return; }
    const zip = new window.JSZip();
    const folder = this.getGitConfig().folder || 'sessions';
    all.forEach(s => {
      const datePrefix = String(s.createdAt || new Date().toISOString()).slice(0, 10);
      zip.file(`${folder}/${datePrefix}_${s.sessionUuid}.har.json`, JSON.stringify(s, null, 2));
    });
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    downloadFile(`proxy-browser-all-sessions-${new Date().toISOString().slice(0,10)}.zip`, blob, 'application/zip');
  },

  async updateStatusUI(){
    const sub = document.getElementById('git-sync-status-sub');
    if(!sub) return;
    const all = await this.getAllArchivedSessions();
    const cfg = this.getGitConfig();
    if(this.lastGitError){
      sub.textContent = `${all.length} session(s) archived locally · Git error: ${this.lastGitError}`;
    }else if(cfg.enabled && cfg.repo && cfg.token){
      const ts = this.lastGitCommitAt ? (' · Last commit ' + new Date(this.lastGitCommitAt).toLocaleTimeString()) : '';
      sub.textContent = `Auto-committing ${all.length} session(s) to ${cfg.repo}/${cfg.folder}/${ts}`;
    }else{
      sub.textContent = `${all.length} raw session(s) auto-archived in IndexedDB (enter GitHub repo + PAT to auto-commit to /${cfg.folder}/)`;
    }
  },

  init(){
    if(this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => { this.captureAndSync(false).catch(() => {}); }, 20000);
    window.addEventListener('visibilitychange', () => {
      if(document.visibilityState === 'hidden') this.captureAndSync(false).catch(() => {});
    });
    window.addEventListener('pagehide', () => { this.captureAndSync(false).catch(() => {}); });
    this.updateStatusUI();
  }
});
