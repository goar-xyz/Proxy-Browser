"use strict";

/* ===================== MODULE: PB.AskGemini (Real Gemini Side Panel: Chrome Gemini Nano + Live gemini.google.com) ===================== */
PB.register('AskGemini', {
  openState: false,
  liveLoaded: false,
  messages: [],
  busy: false,

  toggle(force){
    const panel = document.getElementById('gemini-panel');
    if(!panel) return;
    this.openState = (typeof force === 'boolean') ? force : !this.openState;
    panel.classList.toggle('on', this.openState);
    document.body.classList.toggle('gemini-open', this.openState);
    const btn = document.getElementById('ask-gemini-btn');
    if(btn) btn.classList.toggle('active', this.openState);
    if(this.openState){
      this.refreshContextChip();
      if(!this.hasBuiltInNano() && !this.liveLoaded){
        this.openLiveGemini();
      }else{
        const inp = document.getElementById('gemini-input');
        if(inp) setTimeout(() => inp.focus(), 60);
      }
    }
  },

  hasBuiltInNano(){
    return (typeof LanguageModel !== 'undefined' && typeof LanguageModel.create === 'function') ||
           !!(window.ai && window.ai.languageModel && typeof window.ai.languageModel.create === 'function');
  },

  getPageContext(){
    const tab = (typeof getActiveTab === 'function') ? getActiveTab() : null;
    if(!tab || tab.url === 'about:blank'){
      return { url: 'New Tab', title: 'New Tab', text: '', selection: '' };
    }
    let text = '';
    let selection = '';
    try{
      if(tab.webView && typeof tab.webView.getSelectedText === 'function'){
        selection = tab.webView.getSelectedText() || '';
      }
      const doc = tab.iframe && (tab.iframe.contentDocument || (tab.iframe.contentWindow && tab.iframe.contentWindow.document));
      if(doc && doc.body){
        const metaDesc = doc.querySelector('meta[name="description"]')?.getAttribute('content') || '';
        const headings = Array.from(doc.querySelectorAll('h1,h2,h3')).slice(0, 12).map(h => (h.innerText || h.textContent || '').trim()).filter(Boolean).join(' | ');
        const bodyTxt = (window.PB && PB.PageTools && PB.PageTools.extractMainText) ? PB.PageTools.extractMainText(doc) : String(doc.body.innerText || doc.body.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 6000);
        text = [metaDesc ? ('Description: ' + metaDesc) : '', headings ? ('Headings: ' + headings) : '', bodyTxt].filter(Boolean).join('\n').slice(0, 6500);
      }
    }catch(_){}
    if(!text && tab.bfCache && tab.bfCache.has(tab.url)){
      const raw = (tab.bfCache.get(tab.url) || {}).fullHtml || '';
      text = raw.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 6500);
    }
    return { url: tab.url, title: tab.title || tab.url, text, selection };
  },

  refreshContextChip(){
    const el = document.getElementById('gemini-page-chip');
    if(!el) return;
    const ctx = this.getPageContext();
    el.textContent = ctx.url === 'New Tab' ? 'Current tab' : (ctx.title || ctx.url).slice(0, 42);
    el.title = ctx.url;
  },

  appendMsg(role, text){
    const list = document.getElementById('gemini-messages');
    if(!list) return null;
    const empty = document.getElementById('gemini-empty');
    if(empty) empty.style.display = 'none';
    const div = document.createElement('div');
    div.className = 'gemini-msg ' + (role === 'user' ? 'user' : 'assistant');
    div.textContent = text;
    list.appendChild(div);
    list.scrollTop = list.scrollHeight;
    return div;
  },

  async openLiveGemini(promptWithContext = ''){
    const frame = document.getElementById('gemini-live-frame');
    const msgs = document.getElementById('gemini-messages');
    const comp = document.querySelector('.gemini-composer-wrap');
    if(!frame) return;

    this.liveLoaded = true;
    frame.style.display = 'block';
    if(msgs) msgs.style.display = 'none';
    if(comp) comp.style.display = 'none';

    if(promptWithContext && navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(promptWithContext).catch(() => {});
    }

    if(frame.dataset.loaded === '1') return;
    frame.dataset.loaded = '1';
    frame.srcdoc = '<!DOCTYPE html><html><body style="margin:0;background:#202124;color:#9aa0a6;font:14px system-ui;display:flex;align-items:center;justify-content:center;height:100vh">Loading Gemini…</body></html>';

    try{
      const pid = (typeof state !== 'undefined' && state.activeProfileId) || 'default';
      const res = await workerFetch('https://gemini.google.com/app', {
        method: 'GET',
        profileId: pid,
        cookieList: (window.PB && PB.Profiles) ? PB.Profiles.getCookies(pid) : (typeof state !== 'undefined' ? state.cookieJar : []),
        cookies: true,
        referer: 'https://gemini.google.com/'
      });
      const finalUrl = (res && res.finalUrl) || 'https://gemini.google.com/app';
      const rawHtml = (res && res.body) || '';
      const processed = (typeof preparePageHtml === 'function')
        ? await preparePageHtml(rawHtml, finalUrl, pid)
        : rawHtml;
      frame.srcdoc = processed;
    }catch(e){
      frame.dataset.loaded = '';
      frame.srcdoc = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#202124;color:#e8eaed;font:14px/1.5 system-ui;text-align:center"><h3>Unable to load Gemini</h3><p style="color:#9aa0a6">${escapeHtml(String((e && e.message) || e))}</p></body></html>`;
    }
  },

  async askBuiltInNano(sysPrompt, q){
    try{
      if(typeof LanguageModel !== 'undefined' && typeof LanguageModel.create === 'function'){
        const avail = typeof LanguageModel.availability === 'function' ? await LanguageModel.availability() : 'available';
        if(avail && avail !== 'unavailable'){
          const session = await LanguageModel.create({ initialPrompts: [{ role: 'system', content: sysPrompt }] });
          const res = await session.prompt(q);
          if(session.destroy) session.destroy();
          return String(res || '').trim();
        }
      }
      if(window.ai && window.ai.languageModel && typeof window.ai.languageModel.create === 'function'){
        const session = await window.ai.languageModel.create({ systemPrompt: sysPrompt });
        const res = await session.prompt(q);
        if(session.destroy) session.destroy();
        return String(res || '').trim();
      }
    }catch(_){}
    return '';
  },

  async ask(promptText){
    const q = String(promptText || '').trim();
    if(!q || this.busy) return;
    this.busy = true;
    const ctx = this.getPageContext();
    this.refreshContextChip();
    this.appendMsg('user', q);
    const thinkingEl = this.appendMsg('assistant', 'Thinking…');

    const sysPrompt = `You are Gemini inside Chrome. Answer concisely, accurately, and directly based on the user's open webpage.\nCurrent tab: ${ctx.title} (${ctx.url})\n${ctx.selection ? 'Selected text: ' + ctx.selection + '\n' : ''}${ctx.text ? 'Visible page content:\n' + ctx.text.slice(0, 6000) : ''}`;
    const answer = await this.askBuiltInNano(sysPrompt, q);

    if(answer){
      this.messages.push({ role: 'user', text: q }, { role: 'model', text: answer });
      if(thinkingEl) thinkingEl.textContent = answer;
    }else{
      const clipText = `${q}\n\nPage: ${ctx.title} (${ctx.url})${ctx.selection ? '\nSelected: ' + ctx.selection : ''}${ctx.text ? '\n\n' + ctx.text.slice(0, 3500) : ''}`;
      await this.openLiveGemini(clipText);
    }

    const list = document.getElementById('gemini-messages');
    if(list) list.scrollTop = list.scrollHeight;
    this.busy = false;
  },

  init(){
    const btn = document.getElementById('ask-gemini-btn');
    const closeBtn = document.getElementById('gemini-close-btn');
    const form = document.getElementById('gemini-form');
    const inp = document.getElementById('gemini-input');
    const clearBtn = document.getElementById('gemini-clear-btn');
    if(btn) btn.addEventListener('click', () => this.toggle());
    if(closeBtn) closeBtn.addEventListener('click', () => this.toggle(false));
    const emptyTpl = document.getElementById('gemini-empty')?.outerHTML || '<div id="gemini-empty" class="gemini-empty"><div class="gemini-empty-title">Ask Gemini</div></div>';
    if(clearBtn) clearBtn.addEventListener('click', () => {
      this.messages = [];
      const frame = document.getElementById('gemini-live-frame');
      const msgs = document.getElementById('gemini-messages');
      const comp = document.querySelector('.gemini-composer-wrap');
      if(frame && frame.style.display === 'block'){
        frame.dataset.loaded = '';
        this.openLiveGemini();
        return;
      }
      if(msgs){
        msgs.style.display = 'flex';
        msgs.innerHTML = emptyTpl;
      }
      if(comp) comp.style.display = 'flex';
    });
    if(form && inp){
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = inp.value.trim();
        if(!v) return;
        inp.value = '';
        this.ask(v);
      });
    }
    const msgList = document.getElementById('gemini-messages');
    if(msgList){
      msgList.addEventListener('click', (e) => {
        const ch = e.target.closest('.gemini-chip');
        if(!ch) return;
        const p = ch.getAttribute('data-prompt');
        if(p) this.ask(p);
      });
    }
    const enabled = store.get('s.gemini_on', true);
    if(btn) btn.style.display = enabled ? '' : 'none';
  }
});
