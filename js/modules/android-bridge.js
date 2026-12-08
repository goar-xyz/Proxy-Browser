"use strict";

/* ===================== MODULE: PB.AndroidBridge (Seamless On-Device Android SDK Bridge) ===================== */
PB.register('AndroidBridge', {
  available: false,
  mode: 'none', // 'sdk-bridge' | 'capacitor' | 'webview' | 'twa' | 'none'
  isAndroidWebView: false,
  isTWA: false,
  pending: new Map(),
  _reqSeq: 1,

  detect(){
    const ua = navigator.userAgent || '';
    this.isAndroidWebView = /Android/i.test(ua) && (/;\s*wv\)/i.test(ua) || /Version\/\d+\.\d+.*Chrome/i.test(ua));
    this.isTWA = document.referrer.startsWith('android-app://');

    if(window.AndroidSdkBridge && typeof window.AndroidSdkBridge.request === 'function'){
      this.available = true;
      this.mode = 'sdk-bridge';
    }else if(window.PB && PB.CapacitorBridge && PB.CapacitorBridge.hasNativeHttp){
      this.available = true;
      this.mode = 'capacitor';
    }else if(this.isAndroidWebView){
      this.available = false;
      this.mode = 'webview';
    }else if(this.isTWA){
      this.available = false;
      this.mode = 'twa';
    }else{
      this.available = false;
      this.mode = 'none';
    }
    return {
      available: this.available,
      mode: this.mode,
      isAndroidWebView: this.isAndroidWebView,
      isTWA: this.isTWA
    };
  },

  // Called by AndroidSdkBridge via WebView.evaluateJavascript("window.__pbAndroidResolve(...)")
  _resolve(id, payload){
    const entry = this.pending.get(id);
    if(!entry) return;
    this.pending.delete(id);
    clearTimeout(entry.timer);
    if(payload && payload.error){
      entry.reject(new Error(payload.error));
    }else{
      entry.resolve(payload);
    }
  },

  async request({ url, method = 'GET', headers = {}, body = null, wantBinary = false, timeoutMs = 15000 }){
    if(this.mode !== 'sdk-bridge' || !window.AndroidSdkBridge){
      throw new Error('AndroidSdkBridge not attached');
    }
    const id = 'pb_and_' + (this._reqSeq++);
    let bodyB64 = null;
    if(body != null){
      if(typeof body === 'string'){
        bodyB64 = btoa(unescape(encodeURIComponent(body)));
      }else if(body instanceof ArrayBuffer || ArrayBuffer.isView(body)){
        const u8 = body instanceof ArrayBuffer ? new Uint8Array(body) : new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
        let bin = '';
        for(let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
        bodyB64 = btoa(bin);
      }
    }

    const reqPayload = JSON.stringify({
      id,
      url,
      method: String(method || 'GET').toUpperCase(),
      headers: headers || {},
      bodyBase64: bodyB64,
      wantBinary: Boolean(wantBinary),
      timeoutMs
    });

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('AndroidSdkBridge request timed out'));
      }, timeoutMs + 1000);
      this.pending.set(id, { resolve, reject, timer });
      try{
        window.AndroidSdkBridge.request(reqPayload);
      }catch(err){
        this.pending.delete(id);
        clearTimeout(timer);
        reject(err);
      }
    }).then((res) => {
      const resHeaders = res.headers || {};
      const ctype = res.contentType || resHeaders['Content-Type'] || resHeaders['content-type'] || '';
      if(wantBinary && res.bodyBase64){
        const bin = atob(res.bodyBase64);
        const bytes = new Uint8Array(bin.length);
        for(let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return {
          status: res.status || 200,
          statusText: res.statusText || 'OK',
          finalUrl: res.finalUrl || url,
          ctype,
          headers: resHeaders,
          body: bytes.buffer,
          base64: res.bodyBase64
        };
      }
      return {
        status: res.status || 200,
        statusText: res.statusText || 'OK',
        finalUrl: res.finalUrl || url,
        ctype,
        headers: resHeaders,
        body: res.body != null ? String(res.body) : ''
      };
    });
  },

  syncCookie(url, cookieLine){
    try{
      if(window.AndroidSdkBridge && typeof window.AndroidSdkBridge.setCookie === 'function'){
        window.AndroidSdkBridge.setCookie(String(url), String(cookieLine));
        return true;
      }
    }catch(_){}
    return false;
  },

  getCookies(url){
    try{
      if(window.AndroidSdkBridge && typeof window.AndroidSdkBridge.getCookies === 'function'){
        return String(window.AndroidSdkBridge.getCookies(String(url)) || '');
      }
    }catch(_){}
    return '';
  },

  getNetworkInfo(){
    try{
      if(window.AndroidSdkBridge && typeof window.AndroidSdkBridge.getNetworkInfo === 'function'){
        return JSON.parse(window.AndroidSdkBridge.getNetworkInfo());
      }
    }catch(_){}
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    return conn ? { effectiveType: conn.effectiveType, downlink: conn.downlink, saveData: conn.saveData } : null;
  },

  init(){
    window.__pbAndroidResolve = (id, payload) => this._resolve(id, payload);
    const info = this.detect();
    if(info.mode === 'sdk-bridge'){
      const el = document.getElementById('sw-engine-status-sub');
      if(el) el.textContent = 'Active: On-Device Android SDK Bridge (Zero-CORS Native TLS + CookieManager)';
    }
    return info;
  }
});
