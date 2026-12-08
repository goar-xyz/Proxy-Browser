"use strict";

/* ===================== MODULE: PB.Sync (Full Cross-Window Browser Sync Mode via BroadcastChannel + Web Share) ===================== */
PB.register('Sync', {
  enabled: store.get('s.syncmode', true),
  channel: null,
  clientId: 'pb_' + Math.random().toString(36).slice(2, 10),
  lastSyncAt: 0,

  init(){
    if(this.channel) return;
    try{
      if(typeof BroadcastChannel !== 'undefined'){
        this.channel = new BroadcastChannel('proxy-browser-sync-v1');
        this.channel.onmessage = (ev) => {
          const d = ev && ev.data;
          if(!this.enabled || !d || d.sender === this.clientId) return;
          this.applyRemotePatch(d);
        };
      }
      window.addEventListener('storage', (ev) => {
        if(!this.enabled || !ev.key || !ev.newValue) return;
        try{
          if(ev.key === 'b'){ state.bookmarks = JSON.parse(ev.newValue) || []; renderBookmarksBar(); renderBookmarks(); }
          else if(ev.key === 'h'){ state.history = JSON.parse(ev.newValue) || []; renderHistory(); }
          else if(ev.key === 'cj'){ state.cookieJar = JSON.parse(ev.newValue) || []; if(state.worker) state.worker.postMessage({t:'set-cookies', cookies:state.cookieJar}); renderCookies(); }
          else if(ev.key === 's.theme'){ state.settings.theme = JSON.parse(ev.newValue); applyTheme(); }
          else if(ev.key === 'pb.userscripts'){ PB.UserScripts.list = JSON.parse(ev.newValue) || []; PB.UserScripts.syncAllTabs(); }
        }catch(_){}
      });
    }catch(_){}
    this.updateStatusUI();
  },

  broadcast(kind, payload){
    if(!this.enabled || !this.channel) return;
    this.lastSyncAt = Date.now();
    try{ this.channel.postMessage({ sender: this.clientId, kind, payload, ts: this.lastSyncAt }); }catch(_){}
    this.updateStatusUI();
  },

  applyRemotePatch(msg){
    this.lastSyncAt = Date.now();
    if(msg.kind === 'bookmarks' && Array.isArray(msg.payload)){
      state.bookmarks = msg.payload;
      renderBookmarksBar(); renderBookmarks();
    }else if(msg.kind === 'cookies' && Array.isArray(msg.payload)){
      state.cookieJar = msg.payload;
      if(typeof WorkerPoolEngine !== 'undefined' && WorkerPoolEngine.broadcastToPool){
    WorkerPoolEngine.broadcastToPool({t:'set-cookies', cookies:state.cookieJar});
  } else if(state.worker){
    state.worker.postMessage({t:'set-cookies', cookies:state.cookieJar});
  }
  if(window.PB && PB.Sync) PB.Sync.broadcast('cookies', state.cookieJar);
      renderCookies();
    }else if(msg.kind === 'theme' && msg.payload){
      state.settings.theme = msg.payload;
      applyTheme();
    }else if(msg.kind === 'activeProxy' && typeof msg.payload === 'string'){
      if(typeof setActiveProxy === 'function') setActiveProxy(msg.payload);
    }else if(msg.kind === 'userscripts' && Array.isArray(msg.payload)){
      PB.UserScripts.list = msg.payload;
      PB.UserScripts.syncAllTabs();
    }
    this.updateStatusUI();
  },

  async shareSyncSnapshot(){
    const bundle = typeof SessionHarVault !== 'undefined' ? SessionHarVault.buildCurrentSessionBundle() : { bookmarks: state.bookmarks, history: state.history, cookieJar: state.cookieJar };
    const filename = `proxy-browser-sync-${new Date().toISOString().slice(0,10)}.json`;
    const jsonStr = JSON.stringify(bundle, null, 2);
    const file = new File([jsonStr], filename, { type: 'application/json' });
    try{
      if(navigator.share && navigator.canShare && navigator.canShare({ files: [file] })){
        await navigator.share({ title: 'Proxy Browser Sync Snapshot', files: [file] });
        return true;
      }
    }catch(_){}
    downloadFile(filename, jsonStr, 'application/json');
    return true;
  },

  updateStatusUI(){
    const sub = document.getElementById('sync-status-sub');
    if(!sub) return;
    if(!this.enabled){ sub.textContent = 'Sync paused'; return; }
    const timeTxt = this.lastSyncAt ? (' · Last sync ' + new Date(this.lastSyncAt).toLocaleTimeString()) : '';
    sub.textContent = `Live cross-window sync active (BroadcastChannel + Web Share)${timeTxt}`;
  }
});
