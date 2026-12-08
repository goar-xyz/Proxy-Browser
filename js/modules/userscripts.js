"use strict";

/* ===================== MODULE: PB.UserScripts (AT_DOCUMENT_START + AT_DOCUMENT_END Registry) ===================== */
PB.register('UserScripts', {
  list: store.get('pb.userscripts', []),

  save(){
    store.set('pb.userscripts', this.list);
    this.syncAllTabs();
    this.updateCountUI();
  },

  add({ source, injectionTime = 1, allowedOriginRules = ['*'] }){
    const clean = String(source || '').trim();
    if(!clean) return null;
    const item = {
      id: 'us_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      source: clean,
      injectionTime: Number(injectionTime) === 0 ? 0 : 1,
      allowedOriginRules: Array.isArray(allowedOriginRules) && allowedOriginRules.length ? allowedOriginRules : ['*']
    };
    this.list.push(item);
    this.save();
    return item;
  },

  clear(){
    this.list = [];
    this.save();
  },

  getDocumentStartScriptsForOrigin(origin){
    return this.list.filter(s => {
      if(s.injectionTime !== 0) return false;
      if(!s.allowedOriginRules || s.allowedOriginRules.includes('*')) return true;
      return s.allowedOriginRules.some(r => {
        try{ return new RegExp(r).test(origin); }catch(_){ return false; }
      });
    });
  },

  syncTab(tab){
    if(!tab || !tab.webView) return;
    tab.webView.removeAllUserScripts();
    // Only register AT_DOCUMENT_END scripts on PWAInAppWebView (AT_DOCUMENT_START runs in processHead)
    this.list.filter(s => s.injectionTime === 1).forEach(s => tab.webView.addUserScript(s));
  },

  syncAllTabs(){
    if(!state || !state.tabs) return;
    state.tabs.forEach(t => this.syncTab(t));
  },

  updateCountUI(){}
});
