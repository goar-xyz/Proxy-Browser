"use strict";

/* ===================== MODULE: PB.URNetwork (api.bringyour.com Global Exit Discovery & Client API) ===================== */
PB.register('URNetwork', {
  BASE_URL: 'https://api.bringyour.com',
  CLIENT_VERSION: '1.0.0-ur',
  locations: [],
  proxies: [],
  networkStatus: null,
  loadedAt: 0,

  getToken(){
    try{ return localStorage.getItem('byJwt') || ''; }catch(_){ return ''; }
  },
  setToken(jwt){
    try{
      if(jwt) localStorage.setItem('byJwt', jwt);
      else localStorage.removeItem('byJwt');
    }catch(_){}
    this.updateUI();
  },
  parseJwt(jwt){
    try{
      const part = String(jwt || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(decodeURIComponent(atob(part).split('').map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join('')));
    }catch(_){ return null; }
  },

  async request(method, path, body, authMode = 'optional'){
    const headers = {
      'Accept': 'application/json',
      'X-Client-Version': this.CLIENT_VERSION
    };
    const tok = this.getToken();
    if((authMode === 'bearer' || (authMode === 'optional' && tok)) && tok){
      headers['Authorization'] = 'Bearer ' + tok;
    }
    const opts = { method, headers };
    if(body !== undefined){
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const url = this.BASE_URL + path;
    let res = null;
    try{
      res = await fetch(url, opts);
    }catch(_){
      if(typeof workerFetch === 'function'){
        const wf = await workerFetch(url, { method, headers, body: opts.body });
        const parsed = wf && wf.body ? JSON.parse(wf.body) : {};
        if(wf && wf.status >= 400) throw new Error((parsed.error && parsed.error.message) || ('HTTP ' + wf.status));
        return parsed;
      }
      throw new Error('Network request failed');
    }
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    if(!res.ok){
      throw new Error((data && data.error && data.error.message) || data.message || ('HTTP ' + res.status));
    }
    return data;
  },

  async fetchProviderLocations(force = false){
    if(!force && this.locations.length && (Date.now() - this.loadedAt) < 10 * 60 * 1000){
      return this.locations;
    }
    const [data, st] = await Promise.all([
      this.request('GET', '/network/provider-locations', undefined, 'none'),
      this.request('GET', '/status', undefined, 'none').catch(() => null)
    ]);
    if(st && typeof st === 'object') this.networkStatus = st;
    const locs = Array.isArray(data && data.locations) ? data.locations : [];
    this.locations = locs
      .filter(l => l && l.location_id && l.country_code)
      .sort((a, b) => (Number(b.provider_count || 0) - Number(a.provider_count || 0)) || String(a.name || '').localeCompare(String(b.name || '')));
    this.loadedAt = Date.now();
    this.updateUI();
    return this.locations;
  },

  async findProviderLocations(query){
    return this.request('POST', '/network/find-provider-locations', { query: String(query || '') }, 'none');
  },

  async findProviders2(query){
    return this.request('POST', '/network/find-providers2', query || {}, 'none');
  },

  async loginWithPassword(userAuth, password){
    const res = await this.request('POST', '/auth/login-with-password', {
      user_auth: String(userAuth || '').trim(),
      password: String(password || '')
    }, 'none');
    if(res && res.error && res.error.message) throw new Error(res.error.message);
    if(res && res.by_jwt) this.setToken(res.by_jwt);
    return res;
  },

  async listProxies(){
    if(!this.getToken()) return [];
    try{
      const data = await this.request('GET', '/network/proxies', undefined, 'bearer');
      this.proxies = Array.isArray(data && data.clients) ? data.clients : [];
      return this.proxies;
    }catch(err){
      const data = await this.request('GET', '/network/clients', undefined, 'bearer');
      this.proxies = Array.isArray(data && data.clients) ? data.clients.filter(c => c && c.proxy_client) : [];
      return this.proxies;
    }
  },

  async createProxyClient({ locationId, description = 'Proxy Browser Exit', enableWg = false, uniqueExit = true } = {}){
    const tz = (() => { try{ return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; }catch(_){ return ''; } })();
    const lang = (() => { try{ return navigator.language || 'en-US'; }catch(_){ return 'en-US'; } })();
    const langs = (() => { try{ return (Array.isArray(navigator.languages) ? navigator.languages : [lang]).filter(Boolean).slice(0, 8); }catch(_){ return ['en-US']; } })();
    return this.request('POST', '/network/auth-client', {
      description,
      proxy_config: {
        enable_wg: !!enableWg,
        unique_exit: !!uniqueExit,
        initial_device_state: {
          location: {
            connect_location_id: locationId ? { location_id: locationId } : { best_available: true }
          }
        }
      },
      time_zone: tz,
      locale: lang,
      locales: langs
    }, 'bearer');
  },

  async rotateExit(clientId){
    return this.request('POST', '/network/proxy/rotate-exit', { client_id: clientId }, 'bearer');
  },

  async getWgConfig(clientId){
    return this.request('POST', '/network/proxy/wg-config', { client_id: clientId }, 'bearer');
  },

  updateUI(){
    const sub = document.getElementById('ur-status-sub');
    const sel = document.getElementById('ur-country-select');
    const tok = this.getToken();
    const claims = tok ? this.parseJwt(tok) : null;
    if(sub){
      const locCnt = this.locations.length;
      const netProv = (this.networkStatus && this.networkStatus.online_providers) ? ` · ${Number(this.networkStatus.online_providers).toLocaleString()} online providers` : '';
      const locTxt = locCnt ? `${locCnt} countries${netProv}` : 'Tap Refresh to load global locations';
      sub.textContent = claims
        ? `Connected (${claims.network_name || claims.network_id || 'URNetwork'}) · ${locTxt}`
        : `Public catalog: ${locTxt} · Sign in or paste JWT for private exits`;
    }
    if(sel && this.locations.length){
      const prev = sel.value;
      sel.innerHTML = '';
      this.locations.forEach(l => {
        const opt = document.createElement('option');
        opt.value = l.location_id;
        opt.textContent = `${l.country || l.name} (${String(l.country_code || '').toUpperCase()}) · ${l.provider_count || 0} providers`;
        sel.appendChild(opt);
      });
      if(prev) sel.value = prev;
    }
  },

  init(){
    this.fetchProviderLocations().catch(() => {});
  }
});
