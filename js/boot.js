"use strict";

async function init(){

  if(window.visualViewport){
    const syncVv = () => {
      const vv = window.visualViewport;
      const isKbOpen = (window.innerHeight - vv.height) > 140;
      document.body.style.height = vv.height + 'px';
      const bb = document.getElementById('bottombar');
      if(bb) bb.style.display = isKbOpen ? 'none' : '';
    };
    window.visualViewport.addEventListener('resize', syncVv);
  }

  FreshSessionCacheEngine.runOnFreshSessionBoot();
  seedBuiltinSocks5Proxies();
  applyTheme();
  renderShortcuts();
  renderBookmarksBar();
  updateDownloadsBadge();
  updateProxyDropdown();
  DOM.bottombar.classList.toggle('hide',!state.settings.bottomNav);

  function toggleVirtualKeyboard(e){
    if(e){ e.preventDefault(); e.stopPropagation(); }
    const tab = getActiveTab();
    if(DOM.viewport.classList.contains('on') && tab && tab.iframe && tab.iframe.contentWindow){
      try{
        const iWin = tab.iframe.contentWindow;
        const iDoc = tab.iframe.contentDocument;
        if(iWin.SecureKeyboard && iWin.SecureKeyboard.isOpen()){
          iWin.SecureKeyboard.hide();
          return;
        }
        const activeInFrame = iDoc && iDoc.activeElement && /^(INPUT|TEXTAREA)$/.test(iDoc.activeElement.tagName) ? iDoc.activeElement : null;
        if(activeInFrame && iWin.SecureKeyboard){
          iWin.SecureKeyboard.show(activeInFrame);
          return;
        }
      }catch(_){}
    }
    if(window.SecureKeyboard){
      if(window.SecureKeyboard.isOpen()){
        window.SecureKeyboard.hide();
      }else{
        const el = (DOM.home.classList.contains('on') ? DOM.homeInput : DOM.url) || DOM.url;
        if(el){
          el.focus();
          window.SecureKeyboard.show(el);
        }
      }
    }
  }
  const topKbBtn = document.getElementById('top-kb-btn');
  if(topKbBtn) topKbBtn.onclick = toggleVirtualKeyboard;
  const navKbBtn = document.getElementById('nav-kb-btn');
  if(navKbBtn) navKbBtn.onclick = toggleVirtualKeyboard;

  if(window.SecureKeyboard){
    window.SecureKeyboard.init({
      accent:'#1a73e8',
      reserveSpace:false,
      onEnter:(el)=>{
        if(el===DOM.url){DOM.omniboxSuggest.classList.remove('on');const tab=getActiveTab();if(tab)tab.navigate(DOM.url.value);return false;}
        if(el===DOM.homeInput){DeepSearchEngine.handleInputSubmit(DOM.homeInput.value);return false;}
        if(el===DOM.findInput){postFindToFrame(DOM.findInput.value,'next');return false;}
        if(el===$('#loc-search-input')){LocationStudio.searchPlace(el.value);return false;}
        return true;
      }
    });
  }

  LocationStudio.updateStatusText();
  (function hydrateDedupedLogo(){
    const uri = (document.getElementById('pwa-icon-link') && document.getElementById('pwa-icon-link').href) || '';
    if(!uri) return;
    const ati = document.getElementById('appleTouchIcon'); if(ati && !ati.getAttribute('href')) ati.href = uri;
    const bImg = document.querySelector('#brand-pill img'); if(bImg && !bImg.getAttribute('src')) bImg.src = uri;
    const hImg = document.getElementById('home-brand-logo'); if(hImg && !hImg.getAttribute('src')) hImg.src = uri;
  })();
  PB.CapacitorBridge.init();
  if(PB.AndroidBridge) PB.AndroidBridge.init();
  if(PB.Fingerprint) PB.Fingerprint.init();
    PB.WispAuto.selectFastest().catch(()=>{});
  if(PB.WispAuto.startPeriodicFailover) PB.WispAuto.startPeriodicFailover();
  PB.AutoArchive.init();
  if(PB.S3Sessions) PB.S3Sessions.init();
  PB.ScramjetSW.init().catch(()=>{});
  PB.Sync.init();
  PB.Palette.initUI();

  /* Ziptie-style Capture-Phase Keyboard Guard + 100ms DocumentFragment Batch Flusher */
  window.PBBatchDOM = window.PBBatchDOM || {
    queues: new Map(),
    enqueue(container, node){
      if(!container || !node) return;
      let q = this.queues.get(container);
      if(!q){ q = document.createDocumentFragment(); this.queues.set(container, q); }
      q.appendChild(node);
    },
    start(){
      if(this._timer) return;
      this._timer = setInterval(() => {
        for(const [container, frag] of this.queues.entries()){
          if(frag && frag.childNodes.length){
            container.appendChild(frag);
            container.scrollTop = container.scrollHeight;
          }
        }
      }, 100);
    }
  };
  window.PBBatchDOM.start();


  /* Phone Hardware/Gesture Back Button Trap — keeps Back navigation inside the browser PWA instead of exiting */
  try{
    const armBackGuard = () => {
      try{
        if(!history.state || !history.state.pbGuard){
          history.pushState({ pbGuard: true }, '', location.href);
        }
      }catch(_){}
    };
    armBackGuard();
    window.addEventListener('popstate', () => {
      try{
        if(DOM.menuSheet && DOM.menuSheet.classList.contains('on')){ closeMenu(); armBackGuard(); return; }
        if(DOM.tabSwitcher && DOM.tabSwitcher.classList.contains('on')){ closeTabSwitcher(); armBackGuard(); return; }
        if(DOM.mediaModal && DOM.mediaModal.classList.contains('on')){ closeMediaModal(); armBackGuard(); return; }
        if(DOM.findBar && DOM.findBar.classList.contains('on')){ toggleFind(false); armBackGuard(); return; }
        if(DOM.settingsPage && DOM.settingsPage.classList.contains('on')){ closeSettings(); armBackGuard(); return; }
        if(DOM.historyPage && DOM.historyPage.classList.contains('on')){ closeHistory(); armBackGuard(); return; }
        if(DOM.bookmarksPage && DOM.bookmarksPage.classList.contains('on')){ closeBookmarks(); armBackGuard(); return; }
        if(DOM.cookiesPage && DOM.cookiesPage.classList.contains('on')){ closeCookies(); armBackGuard(); return; }
        if(DOM.downloadsPage && DOM.downloadsPage.classList.contains('on')){ closeDownloads(); armBackGuard(); return; }
        const tab = getActiveTab();
        if(DOM.viewport && DOM.viewport.classList.contains('on') && tab){
          if(tab.histIdx > 0){ goBack(); }
          else{ goHomeAction(); }
        }
      }finally{
        setTimeout(armBackGuard, 0);
      }
    });
  }catch(_){}

  document.addEventListener('keydown', (e) => {
    if(e.key === 'Escape'){
      if(DOM.menuSheet && DOM.menuSheet.classList.contains('on')){ closeMenu(); e.preventDefault(); return; }
      if(DOM.tabSwitcher && DOM.tabSwitcher.classList.contains('on')){ closeTabSwitcher(); e.preventDefault(); return; }
      if(DOM.mediaModal && DOM.mediaModal.classList.contains('on')){ closeMediaModal(); e.preventDefault(); return; }
      if(DOM.findBar && DOM.findBar.classList.contains('on')){ toggleFind(false); e.preventDefault(); return; }
    }
    if(e.key === 'Backspace'){
      const ae = document.activeElement;
      const isEditable = ae && (/^(INPUT|TEXTAREA|SELECT)$/i.test(ae.tagName) || ae.isContentEditable || ae.tagName === 'IFRAME');
      if(!isEditable) e.preventDefault();
    }
  }, { capture: true });

  DeepSearchEngine.init();
  PWAEngine.init();
  AndroidPWAEngine.init();
  HostErudaDebugger.sync();
  SelfHealingSupervisor.start();
  bootEngine(getWispList());
  WorkerPoolEngine.init();
  restoreTabs();
  SessionHarVault.init();
  WasmDB.init().then(()=>{
    renderBookmarksBar();
    updateDownloadsBadge();
  }).catch(()=>{});
}
init();
