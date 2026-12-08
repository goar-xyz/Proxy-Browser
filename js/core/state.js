"use strict";

const WasiWebKitEngine = window.WasiWebKitEngine = { ready: false, memfs: new Map(), init: async () => false };

const state = {
  wispReady:false,wispUrl:null,worker:null,proxyWorker:null,proxyWorkerReady:false,reconnectTimer:null,
  tabs:new Map(),activeTabId:null,nextTabId:1,
  incognito:false,zoom:100,
  proxyList:[],proxyMeta:new Map(),proxyResults:new Map(),proxiesTesting:false,
  proxyTestIdx:0,proxyTestTotal:0,
  activeProxy:(() => { const p = store.get('s.activeproxy', ''); return (p && !String(p).startsWith('loc:')) ? p : ''; })(),
  customProxies:store.get('s.customproxies', []),
  customLocation:store.get('s.customlocation', null),
  proxyTestingId:1,proxyTestingCallbacks:new Map(),
  proxyFetchCallbacks:new Map(),
  hlsInstance:null,
  settings:{
    theme:store.get('s.theme','auto'),
    search:'pb://deep-search?q=',
    uaPreset:store.get('s.uapreset','chrome-android'),
    ua:store.get('s.ua',''),
    eruda:store.get('s.eruda',false),
    clearCacheOnFreshSession:store.get('s.clearcache_session',true),
    noSsl:store.get('s.nossl',false),
    bottomNav:store.get('s.bottomnav',true),
    bookmarksBar:store.get('s.bmbar',false),
    desktop:store.get('s.desktop',false),
    adblock:store.get('s.adblock',true),
    dnt:store.get('s.dnt',true),
    cookies:store.get('s.cookies',true),
      customWisp:store.get('s.wisp',''),
    userscript:store.get('s.userscript',''),
    chHeaders:store.get('s.chheaders',true),
    speculation:store.get('s.speculation',true),
    customCaPem:store.get('s.customcapem',''),
    autoFastProxy:store.get('s.autofastproxy',true),
    spoofScreen:store.get('s.spoofscreen',true),
    blockPopups:store.get('s.blockpopups',false),
    disableContextMenu:store.get('s.disablectx',false),
    voiceChat:store.get('s.voicechat',true)
  },
  history:store.get('h',[]),
  bookmarks:store.get('b',[
    {url:'https://www.google.com',title:'Google'},
    {url:'https://en.m.wikipedia.org',title:'Wikipedia'},
    {url:'https://html.duckduckgo.com/html/',title:'DuckDuckGo'},
    {url:'https://news.ycombinator.com',title:'Hacker News'}
  ]),
  cookieJar:store.get('cj',[]),
  downloads:store.get('dl',[])
};

function applyTheme(){
  document.documentElement.setAttribute('data-theme',state.settings.theme);
  document.body.classList.toggle('incognito',!!state.incognito);
  const meta=document.querySelector('meta[name="theme-color"]');
  if(meta){
    const dark=state.incognito||state.settings.theme==='dark'||(state.settings.theme==='auto'&&matchMedia('(prefers-color-scheme:dark)').matches);
    meta.setAttribute('content',dark?'#202124':'#ffffff');
  }
}
matchMedia('(prefers-color-scheme:dark)').addEventListener('change',()=>{if(state.settings.theme==='auto')applyTheme();});
