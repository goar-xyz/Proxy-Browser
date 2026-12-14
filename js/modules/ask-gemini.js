"use strict";

/* ===================== MODULE: PB.AskGemini (Real Gemini 2.5 Flash + Chrome Gemini Nano Side Panel) ===================== */
PB.register('AskGemini', {
  openState: false,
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
      const inp = document.getElementById('gemini-input');
      if(inp) setTimeout(() => inp.focus(), 60);
    }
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

  renderKeyPrompt(container){
    if(!container) return;
    container.innerHTML = '';
    const msg = document.createElement('div');
    msg.textContent = 'Enter your Google Gemini API key to use Gemini 2.5 Flash:';
    msg.style.marginBottom = '8px';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:6px;align-items:center;';
    const inp = document.createElement('input');
    inp.type = 'password';
    inp.placeholder = 'AIza…';
    inp.style.cssText = 'flex:1;min-width:0;padding:7px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface);color:var(--text);font:12px inherit;outline:none;';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn primary btn-sm';
    btn.textContent = 'Save';
    btn.onclick = () => {
      const k = inp.value.trim();
      if(!k) return;
      store.set('s.gemini_key', k);
      const setInp = document.getElementById('set-gemini-key');
      if(setInp) setInp.value = k;
      container.textContent = 'Gemini API key saved. Ask your question again.';
    };
    row.appendChild(inp);
    row.appendChild(btn);
    container.appendChild(msg);
    container.appendChild(row);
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
    let answer = '';
    let apiErr = '';

    const apiKey = (store.get('s.gemini_key', '') || '').trim();
    if(apiKey){
      const historyContents = this.messages.slice(-8).map(m => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.text }]
      }));
      historyContents.push({ role: 'user', parts: [{ text: q }] });

      for(const model of ['gemini-2.5-flash', 'gemini-2.0-flash']){
        try{
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: sysPrompt }] },
              contents: historyContents
            })
          });
          const d = await r.json().catch(() => ({}));
          if(r.ok){
            answer = (d && d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts && d.candidates[0].content.parts.map(p => p.text || '').join('')) || '';
            if(answer) break;
          }else{
            apiErr = (d && d.error && d.error.message) || (`HTTP ${r.status}`);
          }
        }catch(e){
          apiErr = String((e && e.message) || e);
        }
      }
    }else{
      answer = await this.askBuiltInNano(sysPrompt, q);
      if(!answer && thinkingEl){
        this.renderKeyPrompt(thinkingEl);
        this.busy = false;
        return;
      }
    }

    if(answer){
      this.messages.push({ role: 'user', text: q }, { role: 'model', text: answer });
      if(thinkingEl) thinkingEl.textContent = answer;
    }else if(thinkingEl){
      thinkingEl.textContent = apiErr ? ('Gemini API Error: ' + apiErr) : 'Unable to reach Gemini. Check your API key in Settings.';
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
      const list = document.getElementById('gemini-messages');
      if(list) list.innerHTML = emptyTpl;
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
