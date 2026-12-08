"use strict";

/* ===================== MESSAGE BUS ===================== */
window.addEventListener('message',async(e)=>{
  const d=e.data;
  if(!d||typeof d!=='object')return;
  if(d.type==='iframe-kb-open'){
    if(window.SecureKeyboard) window.SecureKeyboard.hide();
    return;
  }
  if(d.type==='apk-intent'&&d.url){
    const rawIntent = String(d.url || '').trim();
    const fbMatch = /[;&]S\.browser_fallback_url=([^;&]+)/i.exec(rawIntent);
    const fallbackUrl = fbMatch ? decodeURIComponent(fbMatch[1]) : '';
    try{
      const a = document.createElement('a');
      a.href = rawIntent;
      a.target = '_top';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }catch(_){}
    if(fallbackUrl && /^https?:/i.test(fallbackUrl)){
      setTimeout(() => {
        if(!document.hidden){
          const tab = getActiveTab();
          if(tab) tab.navigate(fallbackUrl, 'GET', null, true);
        }
      }, 900);
    }
    return;
  }
  if(d.type==='nav'&&d.authCaptureOnly){
    if(d.body&&typeof FirefoxGeckoWasmEngine!=='undefined')FirefoxGeckoWasmEngine.captureFormAuthIfPresent(d.url,d.body);
    return;
  }
  if(d.type==='flaw-opener-post'){
    for(const t of state.tabs.values()){
      if(t.iframe&&t.iframe.contentWindow===e.source&&t.openerTabId){
        const openerTab=state.tabs.get(t.openerTabId);
        if(openerTab&&openerTab.iframe&&openerTab.iframe.contentWindow){
          try{ openerTab.iframe.contentWindow.postMessage({type:'flaw-from-popup',payload:d.payload,origin:t.url||''},'*'); }catch(_){}
        }
        break;
      }
    }
  }
  if(d.type==='flaw-close-self'){
    for(const t of state.tabs.values()){
      if(t.iframe&&t.iframe.contentWindow===e.source){
        const openerId=t.openerTabId;
        closeTab(t.id);
        if(openerId&&state.tabs.has(openerId)) activateTab(openerId);
        break;
      }
    }
  }
  if(d.type==='nav'||d.type==='flaw-nav'){
    let navUrl=d.url;
    if(typeof DeepSearchEngine!=='undefined'&&DeepSearchEngine.unwrapRedirectUrl)navUrl=DeepSearchEngine.unwrapRedirectUrl(navUrl);
    if(d.method==='POST'&&d.body&&typeof FirefoxGeckoWasmEngine!=='undefined')FirefoxGeckoWasmEngine.captureFormAuthIfPresent(navUrl,d.body);
    if(d.newTab)newTab(navUrl,{openerTabId:(()=>{for(const t of state.tabs.values()){if(t.iframe&&t.iframe.contentWindow===e.source)return t.id;}return null;})()});
    else{const tab=getActiveTab();if(tab)tab.navigate(navUrl,d.method||'GET',d.body||null,true,d.contentType||null);}
  }
  if(d.type==='download-link'){
    const target=d.url;
    if(!target)return;
    try{
      const res=await workerFetch(target,{wantBinary:true});
      const blob=new Blob([res.buf||res.body||''],{type:res.ctype||'application/octet-stream'});
      const name=d.filename||(new URL(target).pathname.split('/').pop())||'download.bin';
      addDownloadRecord({filename:name,url:target,mime:res.ctype,size:blob.size,blob});
    }catch(err){
      const tab=getActiveTab();
      if(tab)tab.navigate(target,'GET',null,true);
    }
  }
  if(d.type==='media-found'){
    for(const t of state.tabs.values()){
      if(t.iframe&&t.iframe.contentWindow===e.source){
        (d.urls||[]).forEach(u=>{if(u&&!t.detectedMedia.includes(u))t.detectedMedia.push(u);});
        if(t.id===state.activeTabId)renderDetectedMedia();
        break;
      }
    }
  }
  if(d.type==='retry-tab'){
    const tab=getActiveTab();
    if(tab&&tab.url!=='about:blank')tab.navigate(tab.url,'GET',null,false);
  }

  if(d.type==='flaw-pushstate'&&d.url){
    if(isSandboxContainerUrl(d.url))return;
    for(const t of state.tabs.values()){
      if(t.iframe&&t.iframe.contentWindow===e.source){
        t.url=d.url;
        if(d.title)t.title=d.title;
        if(d.mode==='push'){
          t.history=t.history.slice(0,t.histIdx+1);
          t.history.push(d.url);
          t.histIdx=t.history.length-1;
        }else if(d.mode==='replace'&&t.histIdx>=0){
          t.history[t.histIdx]=d.url;
        }
        if(t.id===state.activeTabId){
          DOM.url.value=d.url;
          updateConnIcon();updateNavButtons();updateBookmarkStar();
        }
        renderChromeTabStrip();
        recordHistory(d.url,t.title||d.url);
        saveTabs();
        break;
      }
    }
  }
  if(d.type==='flaw-title'&&d.title){
    for(const t of state.tabs.values()){
      if(t.iframe&&t.iframe.contentWindow===e.source){
        t.title=String(d.title).slice(0,120);
        renderChromeTabStrip();
        saveTabs();
        break;
      }
    }
  }
  if(d.type==='flaw-clipboard'&&typeof d.text==='string'){
    try{ navigator.clipboard&&navigator.clipboard.writeText&&navigator.clipboard.writeText(d.text).catch(()=>{}); }catch(_){}
  }

  if(d.type==='url'){
    if(isSandboxContainerUrl(d.url))return;
    for(const t of state.tabs.values()){
      if(t.iframe&&t.iframe.contentWindow===e.source){
        t.url=d.url;
        if(t.id===state.activeTabId){DOM.url.value=d.url;updateConnIcon();updateBookmarkStar();}
        break;
      }
    }
  }
  if(d.type==='cookie-write'&&d.url&&d.raw&&!state.incognito){
    try{
      const host=new URL(d.url).hostname;
      const parts=String(d.raw).split(';').map(s=>s.trim());
      const eq=parts[0].indexOf('=');
      if(eq>0){
        const name=parts[0].slice(0,eq).trim(),value=parts[0].slice(eq+1).trim();
        state.cookieJar=state.cookieJar.filter(c=>!(c.domain===host&&c.name===name));
        state.cookieJar.push({domain:host,name,value,path:'/',expires:null,httpOnly:false,secure:true,sameSite:'Lax'});
        store.set('cj',state.cookieJar);
        if(WasmDB.ready)WasmDB.syncCookies(state.cookieJar);
        if(state.worker)state.worker.postMessage({t:'set-cookies',cookies:state.cookieJar});
      }
    }catch(_){}
  }
  if(d.type==='storage-write'&&d.origin&&d.data&&!state.incognito){
    store.set('sj.ls.'+d.origin,d.data);
  }
  if(d.type==='session-storage-write'&&d.origin&&d.data){
    store.set('sj.ss.'+d.origin,d.data);
  }
  if(d.type==='speculate-prefetch'&&d.url&&state.settings.speculation&&WasmDB.ready){
    if(!WasmDB.getCache(d.url)){
      workerFetch(d.url).then(res=>{
        if(res&&res.body&&res.status>=200&&res.status<300){
          WasmDB.putCache(d.url,res.ctype||'text/html',res.body,res.status);
        }
      }).catch(()=>{});
    }
  }

  if(d.type==='flaw-virtual-auth'&&d.id&&d.publicKey&&window.PB&&PB.VirtualAuth){
    (async()=>{
      try{
        const res = d.action==='create'
          ? await PB.VirtualAuth.createCredential(d.publicKey, d.origin||'https://example.com')
          : await PB.VirtualAuth.getAssertion(d.publicKey, d.origin||'https://example.com');
        if(e.source) e.source.postMessage({type:'virtual-auth-result',id:d.id,result:res},'*');
      }catch(err){
        if(e.source) e.source.postMessage({type:'virtual-auth-result',id:d.id,error:String(err&&err.message||err)},'*');
      }
    })();
    return;
  }

  if(d.type==='proxy-child-iframe'&&d.id&&d.url){
    (async()=>{
      try{
        const res=await workerFetch(d.url,{method:'GET',headers:{'Accept':'text/html,application/xhtml+xml,*/*;q=0.8'},referer:d.referer||''});
        let finalUrl=res.finalUrl||d.url;
        try{
          const origU=new URL(d.url);
          const finU=new URL(finalUrl);
          if(origU.hash && !finU.hash){ finU.hash=origU.hash; finalUrl=finU.href; }
        }catch(_){}
        const rawHtml=res.body||'';
        const effBase=extractEffectiveBaseHref(rawHtml,finalUrl);
        const navTag=makeNavInject(finalUrl,effBase);
        let processedHtml=await preparePageHtml(rawHtml,finalUrl);
        if(!processedHtml.includes('navInjectRuntime')){
          if(/<head[^>]*>/i.test(processedHtml)){
            processedHtml=processedHtml.replace(/<head[^>]*>/i,(m)=>m+navTag);
          }else{
            processedHtml=navTag+processedHtml;
          }
        }
        if(e.source)e.source.postMessage({type:'child-iframe-result',id:d.id,url:finalUrl,html:processedHtml},'*');
      }catch(err){
        if(e.source)e.source.postMessage({type:'child-iframe-result',id:d.id,url:d.url,error:String(err.message||err)},'*');
      }
    })();
    return;
  }
  if(d.type==='proxy-fetch'){
    if(!state.worker||!d.id)return;
    const reqId=d.id;
    const _pfStart = Date.now();
    const _pfIso = new Date(_pfStart).toISOString();
    state.proxyFetchCallbacks.set(reqId,(res)=>{
      try{
        if(typeof HarTrafficRecorder !== 'undefined'){
          HarTrafficRecorder.recordEntry({
            startedDateTime: _pfIso,
            time: Math.max(1, Date.now() - _pfStart),
            url: res.finalUrl || d.url,
            method: d.method || 'GET',
            reqHeaders: d.headers || {},
            reqBody: d.body || null,
            status: res.status || 200,
            statusText: res.statusText || 'OK',
            resHeaders: res.headers || {},
            resBody: res.body || '',
            mimeType: res.ctype || (res.headers && res.headers['content-type']) || 'text/plain'
          });
        }
        const msg={
          type:'fetch-result',
          id:reqId,
          status:res.status||200,
          statusText:res.statusText||'OK',
          finalUrl:res.finalUrl||d.url,
          ctype:res.ctype||'',
          headers:res.headers||{},
          body:res.body||'',
          buf:res.buf||null,
          error:res.error||null
        };
        if(e.source)e.source.postMessage(msg,'*',res.buf?[res.buf]:[]);
      }catch(_){}
    });
    const fetchPayload = {
      t:'proxy-fetch',
      id:reqId,
      url:d.url,
      method:d.method||'GET',
      headers:d.headers||{},
      body:d.body||null,
      wantBinary:!!d.wantBinary,
      isSubresource:true,
      proxy:state.activeProxy,
      cookies:state.settings.cookies,
      referer:d.referer||(getActiveTab()?getActiveTab().url:d.url),
      acceptLang:getEffectiveAcceptLanguage(),
      ua:getActiveTab()?getActiveTab().uaForRequest():resolveEffectiveUserAgent()
    };
    if(typeof WorkerPoolEngine !== 'undefined' && WorkerPoolEngine.ready){
      WorkerPoolEngine.dispatchSubresource(fetchPayload);
    }else if(state.worker){
      state.worker.postMessage(fetchPayload);
    }
  }
});

function updateConnIcon(){
  const tab=getActiveTab();
  if(!tab||tab.url==='about:blank'){DOM.secIcon.innerHTML=svg('search');DOM.secIcon.className='';return;}
  if(tab.url.startsWith('https://')){DOM.secIcon.innerHTML=svg('lock');DOM.secIcon.className='ok';}
  else if(tab.url.startsWith('http://')){DOM.secIcon.innerHTML=svg('warn');DOM.secIcon.className='warn';}
  else{DOM.secIcon.innerHTML=svg('search');DOM.secIcon.className='';}
}

DOM.secIcon.onclick=()=>{
  const tab=getActiveTab();
  if(!tab||tab.url==='about:blank')return;
  const https=tab.url.startsWith('https://');
  const meta=getEffectiveGeoMeta();
  showError(
    https?'Connection is secure':'Site information',
    `URL: ${tab.url}\nLocation: ${meta.country} · ${meta.city} (${meta.tz || meta.cc})`
  );
};

function updateNavButtons(){
  const tab=getActiveTab();
  const canBack=!!(tab&&tab.histIdx>0);
  const canFwd=!!(tab&&tab.histIdx<tab.history.length-1);
  DOM.navBack.disabled=!canBack;
  DOM.navFwd.disabled=!canFwd;
  if(DOM.topBack)DOM.topBack.disabled=!canBack;
  if(DOM.topFwd)DOM.topFwd.disabled=!canFwd;
}

function goBack(){
  const tab=getActiveTab();
  if(tab&&tab.histIdx>0){
    tab.histIdx--;
    const h=tab.history[tab.histIdx];
    if(h.method==='GET'&&tab.restoreFromBfCache(h.url))return;
    tab.navigate(h.url,h.method,h.body,false);
  }
}
function goForward(){
  const tab=getActiveTab();
  if(tab&&tab.histIdx<tab.history.length-1){
    tab.histIdx++;
    const h=tab.history[tab.histIdx];
    if(h.method==='GET'&&tab.restoreFromBfCache(h.url))return;
    tab.navigate(h.url,h.method,h.body,false);
  }
}
function goHomeAction(){
  const tab=getActiveTab();
  if(tab){tab.history=[];tab.histIdx=-1;tab.goHome();}
}

DOM.navBack.onclick=goBack;
DOM.navFwd.onclick=goForward;
DOM.navHome.onclick=goHomeAction;
DOM.topBack.onclick=goBack;
DOM.topFwd.onclick=goForward;
DOM.topHome.onclick=goHomeAction;
DOM.tabstripNew.onclick=()=>newTab();
DOM.incogPill.onclick=()=>{state.incognito=false;applyTheme();};

DOM.readerBtn.onclick=()=>{
  const tab=getActiveTab();
  if(tab)tab.toggleReaderMode();
};
DOM.bookmarkStarBtn.onclick=()=>{
  const tab=getActiveTab();
  if(!tab||tab.url==='about:blank')return;
  const idx=state.bookmarks.findIndex(b=>b.url===tab.url);
  if(idx>=0){
    state.bookmarks.splice(idx,1);
  }else{
    state.bookmarks.push({url:tab.url,title:tab.title||tab.url});
  }
  store.set('b',state.bookmarks);
  if(WasmDB.ready)WasmDB.syncBookmarks(state.bookmarks);
  renderBookmarks();renderBookmarksBar();updateBookmarkStar();
};

DOM.mediaBtn.onclick=()=>openMediaModal();
DOM.downloadsBtn.onclick=openDownloads;
DOM.reloadBtn.onclick=()=>{
  const tab=getActiveTab();
  if(!tab||tab.url==='about:blank')return;
  if(tab.loading){
    if(tab.webView)tab.webView.stopLoading();
    if(tab.stream&&state.worker)state.worker.postMessage({t:'abort',id:tab.stream.id});
    tab.setLoading(false);
    return;
  }
  tab.navigate(tab.url,'GET',null,false);
};

DOM.navTabs.onclick=openTabSwitcher;
DOM.navMenu.onclick=openMenu;
DOM.tabCountBtn.onclick=openTabSwitcher;
DOM.menuBtn.onclick=openMenu;

// Mobile Gesture-Based Swipe Navigation across tabs on bottombar
(function setupBottomBarSwipe(){
  let touchStartX = 0;
  let touchStartY = 0;
  DOM.bottombar.addEventListener('touchstart', (e)=>{
    if(e.touches.length === 1){
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }
  }, {passive:true});
  DOM.bottombar.addEventListener('touchend', (e)=>{
    if(e.changedTouches.length === 1){
      const diffX = e.changedTouches[0].clientX - touchStartX;
      const diffY = e.changedTouches[0].clientY - touchStartY;
      if(Math.abs(diffX) > 50 && Math.abs(diffY) < 40){
        const tabIds = Array.from(state.tabs.keys());
        if(tabIds.length < 2) return;
        const curIdx = tabIds.indexOf(state.activeTabId);
        if(diffX < 0){
          // Swiped left -> Next tab
          const nextIdx = (curIdx + 1) % tabIds.length;
          activateTab(tabIds[nextIdx]);
        }else{
          // Swiped right -> Previous tab
          const prevIdx = (curIdx - 1 + tabIds.length) % tabIds.length;
          activateTab(tabIds[prevIdx]);
        }
      }
    }
  }, {passive:true});
})();

// Toolbar Country Proxy Selector events
DOM.tpBtn.addEventListener('click',(e)=>{
  e.stopPropagation();
  DOM.tpDropdown.classList.toggle('on');
  if(DOM.tpDropdown.classList.contains('on'))updateProxyDropdown();
});
DOM.tpRetestBtn.addEventListener('click',(e)=>{
  e.stopPropagation();
  startProxyTest(true);
});

$('#proxy-selector').addEventListener('click',(e)=>{e.stopPropagation();toggleProxyDropdown();});
document.addEventListener('click',(e)=>{
  const dd=$('#proxy-dropdown');
  if(dd&&dd.classList.contains('on')&&!e.target.closest('#proxy-selector'))dd.classList.remove('on');
  if(DOM.tpDropdown&&DOM.tpDropdown.classList.contains('on')&&!e.target.closest('#toolbar-proxy-wrap'))DOM.tpDropdown.classList.remove('on');
  if(DOM.omniboxSuggest&&!e.target.closest('#urlbar-wrap'))DOM.omniboxSuggest.classList.remove('on');
});

/* Omnibox Autocomplete */
function updateOmniboxSuggestions(q){
  if(!DOM.omniboxSuggest)return;
  q=(q||'').trim().toLowerCase();
  if(!q){DOM.omniboxSuggest.classList.remove('on');return;}
  const matches=[];
  const seen=new Set();
  state.bookmarks.forEach(b=>{
    if((b.title||'').toLowerCase().includes(q)||(b.url||'').toLowerCase().includes(q)){
      if(!seen.has(b.url)){seen.add(b.url);matches.push({title:b.title||b.url,url:b.url,tag:'Bookmark'});}
    }
  });
  state.history.forEach(h=>{
    if(matches.length<6&&((h.title||'').toLowerCase().includes(q)||(h.url||'').toLowerCase().includes(q))){
      if(!seen.has(h.url)){seen.add(h.url);matches.push({title:h.title||h.url,url:h.url,tag:'History'});}
    }
  });
  if(!matches.length){DOM.omniboxSuggest.classList.remove('on');return;}
  DOM.omniboxSuggest.innerHTML='';
  matches.slice(0,6).forEach(m=>{
    const r=document.createElement('div');
    r.className='suggest-row';
    r.innerHTML=`<span class="s-title">${escapeHtml(m.title)}</span><span class="s-url">${escapeHtml(m.url)}</span><span class="s-tag">${escapeHtml(m.tag)}</span>`;
    r.onmousedown=(e)=>{
      e.preventDefault();
      DOM.url.value=m.url;
      DOM.omniboxSuggest.classList.remove('on');
      const tab=getActiveTab();
      if(tab)tab.navigate(m.url);
    };
    DOM.omniboxSuggest.appendChild(r);
  });
  DOM.omniboxSuggest.classList.add('on');
}
DOM.url.addEventListener('input',()=>updateOmniboxSuggestions(DOM.url.value));

function normalizeUrl(url){
  url=(url||'').trim();
  if(!url)return '';
  if(!/^[a-z][a-z0-9+.-]*:/i.test(url)){
    if(url.includes('.')&&!/\s/.test(url))url='https://'+url;
    else url=state.settings.search+encodeURIComponent(url);
  }
  return url;
}
DOM.url.addEventListener('keydown',(e)=>{
  if(e.key==='Enter'){
    DOM.omniboxSuggest.classList.remove('on');
    const tab=getActiveTab();if(tab)tab.navigate(DOM.url.value);
    DOM.url.blur();
    if(window.SecureKeyboard)window.SecureKeyboard.hide();
  }
});
DOM.homeInput.addEventListener('keydown',(e)=>{
  if(e.key==='Enter'){
    const tab=getActiveTab();if(tab)tab.navigate(DOM.homeInput.value);
    DOM.homeInput.blur();
    if(window.SecureKeyboard)window.SecureKeyboard.hide();
  }
});

const DEFAULT_SHORTCUTS=[
  {label:'Google Account',url:'https://accounts.google.com/'},
  {label:'Google Sign Up',url:'https://accounts.google.com/signup'},
  {label:'ChatGPT',url:'https://chatgpt.com'},
  {label:'DuckAI',url:'https://duckduckgo.com/?q=DuckDuckGo+AI+Chat&ia=chat'},
  {label:'GitHub',url:'https://github.com'},
  {label:'Google',url:'https://www.google.com'},
  {label:'Startpage',url:'https://www.startpage.com/'},
  {label:'DuckDuckGo',url:'https://html.duckduckgo.com/html/'},
  {label:'Wikipedia',url:'https://en.m.wikipedia.org'},
  {label:'YouTube',url:'https://m.youtube.com'},
  {label:'Hacker News',url:'https://news.ycombinator.com'}
];
function renderShortcuts(){if(DOM.shortcuts)DOM.shortcuts.style.display='none';return;
  DOM.shortcuts.innerHTML='';
  DEFAULT_SHORTCUTS.forEach(s=>{
    const el=document.createElement('div');
    el.className='shortcut';
    el.innerHTML=`<div class="shortcut-icon">${escapeHtml(s.label[0])}</div><div class="shortcut-label">${escapeHtml(s.label)}</div>`;
    el.onclick=()=>{const tab=getActiveTab();if(tab)tab.navigate(s.url);};
    DOM.shortcuts.appendChild(el);
  });
}

function showError(title,msg,retry){
  DOM.overlayTitle.textContent=title;
  DOM.overlayMsg.textContent=msg;
  DOM.overlay.classList.add('on');
  DOM.overlayRetry.style.display=retry?'inline-block':'none';
}
DOM.overlayOk.onclick=()=>DOM.overlay.classList.remove('on');
DOM.overlayRetry.onclick=()=>{DOM.overlay.classList.remove('on');bootEngine(getWispList());};
DOM.tabSwitcherClose.onclick=closeTabSwitcher;
DOM.tabSwitcherNewTab.onclick=()=>{closeTabSwitcher();newTab();};
DOM.tabSwitcher.addEventListener('click',(e)=>{if(e.target===DOM.tabSwitcher)closeTabSwitcher();});
DOM.menuSheet.addEventListener('click',(e)=>{
  if(e.target===DOM.menuSheet)closeMenu();
  const item=e.target.closest('.menu-item');
  if(item)handleMenuAction(item.dataset.action);
});
