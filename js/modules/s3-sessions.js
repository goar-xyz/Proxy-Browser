"use strict";

/* ===================== MODULE: PB.S3Sessions (Rammerhead-Style Encrypted Resumable Sessions via S3 / R2) ===================== */
PB.register('S3Sessions', {
  getSessionIdentity(){
    let id = store.get('pb.s3.session_id', '');
    let secret = store.get('pb.s3.session_secret', '');
    if(!id || id.length < 20){
      id = PB.Crypto.randomToken(18); // 144-bit unguessable Session ID
      store.set('pb.s3.session_id', id);
    }
    if(!secret || secret.length < 24){
      secret = PB.Crypto.randomToken(24); // 192-bit client-side AES-256-GCM key
      store.set('pb.s3.session_secret', secret);
    }
    return { id, secret };
  },

  setSessionIdentity(id, secret){
    if(id) store.set('pb.s3.session_id', String(id).trim());
    if(secret) store.set('pb.s3.session_secret', String(secret).trim());
    this.updateStatusUI();
  },

  getConfig(){
    const cfg = store.get('pb.s3.cfg', null) || {};
    return {
      endpoint: String(cfg.endpoint || '').replace(/\/+$/, ''),
      bucket: String(cfg.bucket || '').trim(),
      region: String(cfg.region || 'auto').trim() || 'auto',
      prefix: String(cfg.prefix || 'sessions').replace(/^\/+|\/+$/g, ''),
      accessKey: String(cfg.accessKey || '').trim(),
      secretKey: String(cfg.secretKey || '').trim(),
      presignedBase: String(cfg.presignedBase || '').replace(/\/+$/, ''),
      autoSync: Boolean(cfg.autoSync)
    };
  },

  saveConfig(cfg){
    store.set('pb.s3.cfg', cfg);
    this.updateStatusUI();
  },

  async _hmac(keyBytes, msg){
    const rawKey = keyBytes instanceof Uint8Array ? keyBytes : new TextEncoder().encode(keyBytes);
    const k = await crypto.subtle.importKey('raw', rawKey, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)));
  },

  async _sha256Hex(strOrBytes){
    const data = strOrBytes instanceof Uint8Array ? strOrBytes : new TextEncoder().encode(String(strOrBytes));
    const buf = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    return Array.from(buf, b => b.toString(16).padStart(2, '0')).join('');
  },

  async _signedS3Fetch(method, objectKey, bodyStr = ''){
    const cfg = this.getConfig();
    if(cfg.presignedBase){
      const url = `${cfg.presignedBase}/${objectKey}`;
      return fetch(url, {
        method,
        headers: bodyStr ? { 'Content-Type': 'application/json' } : {},
        body: method === 'PUT' ? bodyStr : undefined
      });
    }
    if(!cfg.endpoint || !cfg.bucket || !cfg.accessKey || !cfg.secretKey){
      throw new Error('Configure S3 endpoint, bucket, and keys (or a pre-signed base URL) first.');
    }
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const fullUrl = new URL(`${cfg.endpoint}/${cfg.bucket}/${objectKey}`);
    const host = fullUrl.host;
    const payloadHash = await this._sha256Hex(bodyStr || '');
    const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
    const canonicalReq = `${method}\n${fullUrl.pathname}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
    const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
    const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${await this._sha256Hex(canonicalReq)}`;
    const kDate = await this._hmac('AWS4' + cfg.secretKey, dateStamp);
    const kRegion = await this._hmac(kDate, cfg.region);
    const kService = await this._hmac(kRegion, 's3');
    const kSigning = await this._hmac(kService, 'aws4_request');
    const sigBytes = await this._hmac(kSigning, stringToSign);
    const sigHex = Array.from(sigBytes, b => b.toString(16).padStart(2, '0')).join('');
    const auth = `AWS4-HMAC-SHA256 Credential=${cfg.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sigHex}`;

    return fetch(fullUrl.href, {
      method,
      headers: {
        'x-amz-date': amzDate,
        'x-amz-content-sha256': payloadHash,
        'Authorization': auth,
        ...(bodyStr ? { 'Content-Type': 'application/json' } : {})
      },
      body: method === 'PUT' ? bodyStr : undefined
    });
  },

  buildFullSessionState(){
    const bundle = typeof SessionHarVault !== 'undefined' ? SessionHarVault.buildBundle() : {};
    return {
      v: 1,
      savedAt: Date.now(),
      tabs: Array.from(state.tabs.values()).map(t => ({ url: t.url, title: t.title })),
      activeUrl: (getActiveTab() && getActiveTab().url) || '',
      cookies: state.cookieJar || [],
      bookmarks: state.bookmarks || [],
      history: (state.history || []).slice(0, 200),
      fingerprint: PB.Fingerprint ? PB.Fingerprint.getActive() : null,
      harBundle: bundle
    };
  },

  async saveToS3(){
    const { id, secret } = this.getSessionIdentity();
    const cfg = this.getConfig();
    const objectKey = `${cfg.prefix}/${id}.pbenc`;
    const payload = JSON.stringify(this.buildFullSessionState());
    const encrypted = await PB.Crypto.encryptString(payload, secret);
    const body = JSON.stringify({ id, v: 1, encrypted });
    const res = await this._signedS3Fetch('PUT', objectKey, body);
    if(!res.ok) throw new Error(`S3 PUT failed: HTTP ${res.status}`);
    this.updateStatusUI(`Saved encrypted session (${id.slice(0,8)}…) at ${new Date().toLocaleTimeString()}`);
    return { id, secret, objectKey };
  },

  async resumeFromS3(targetId, targetSecret){
    const id = String(targetId || '').trim();
    const secret = String(targetSecret || '').trim();
    if(!id || !secret) throw new Error('Both Session ID and Session Key are required to resume.');
    const cfg = this.getConfig();
    const objectKey = `${cfg.prefix}/${id}.pbenc`;
    const res = await this._signedS3Fetch('GET', objectKey, '');
    if(!res.ok) throw new Error(`S3 GET failed: HTTP ${res.status}`);
    const wrapper = await res.json();
    const plainJson = await PB.Crypto.decryptString(wrapper.encrypted, secret);
    const data = JSON.parse(plainJson);

    this.setSessionIdentity(id, secret);
    if(Array.isArray(data.cookies)){
      state.cookieJar = data.cookies;
      persistCookieJar();
    }
    if(Array.isArray(data.bookmarks)){
      state.bookmarks = data.bookmarks;
      store.set('b', state.bookmarks);
      renderBookmarksBar();
    }
    if(Array.isArray(data.history)){
      state.history = data.history;
      store.set('h', state.history);
    }
    if(data.fingerprint && PB.Fingerprint){
      PB.Fingerprint.current = data.fingerprint;
      store.set('pb.fingerprint', data.fingerprint);
    }
    if(Array.isArray(data.tabs) && data.tabs.length){
      data.tabs.forEach(t => { if(t && t.url && t.url !== 'about:blank') newTab(t.url); });
    }
    this.updateStatusUI(`Resumed encrypted session ${id.slice(0,8)}…`);
    return data;
  },

  updateStatusUI(msg){
    const el = document.getElementById('s3-status-sub');
    if(!el) return;
    const { id } = this.getSessionIdentity();
    el.textContent = msg || `Isolated Session ID: ${id} (AES-256-GCM client-encrypted)`;
  },

  init(){
    this.getSessionIdentity();
    try{
      const q = new URLSearchParams(location.search);
      const sId = q.get('session');
      const sKey = q.get('key');
      if(sId && sKey) this.resumeFromS3(sId, sKey).catch(()=>{});
    }catch(_){}
    window.addEventListener('pagehide', () => {
      const cfg = this.getConfig();
      if(cfg.autoSync) this.saveToS3().catch(()=>{});
    });
    this.updateStatusUI();
  }
});
