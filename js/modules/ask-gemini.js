"use strict";

/* ===================== MODULE: PB.AskGemini (Chrome-Style Ask Gemini Side Panel) ===================== */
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
      text = raw.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 6000);
    }
    return { url: tab.url, title: tab.title || tab.url, text, selection };
  },

  refreshContextChip(){
    const el = document.getElementById('gemini-page-chip');
    if(!el) return;
    const ctx = this.getPageContext();
    el.textContent = ctx.url === 'New Tab' ? 'Ready · Ask anything' : ('Page: ' + (ctx.title || ctx.url).slice(0, 44));
    el.title = ctx.url;
  },

  appendMsg(role, text){
    const list = document.getElementById('gemini-messages');
    if(!list) return;
    const empty = document.getElementById('gemini-empty');
    if(empty) empty.style.display = 'none';
    const div = document.createElement('div');
    div.className = 'gemini-msg ' + (role === 'user' ? 'user' : 'assistant');
    div.textContent = text;
    list.appendChild(div);
    list.scrollTop = list.scrollHeight;
    return div;
  },

  localFallbackAnswer(prompt, ctx){
    const txt = ctx.selection || ctx.text || '';
    if(!txt){
      return `I'm ready to help! Open any webpage and tap Summarize, Key Points, or ask a question about "${ctx.title || 'the current tab'}".`;
    }
    const sentences = txt.split(/(?<=[.!?])\s+/).filter(s => s.length > 25);
    const top = sentences.slice(0, 4).map(s => '• ' + s.trim()).join('\n');
    if(/summar|overview|tldr/i.test(prompt)){
      return `Summary of ${ctx.title}:\n\n${top || txt.slice(0, 450)}`;
    }
    if(/safe|trust|phish|security/i.test(prompt)){
      const https = /^https:\/\//i.test(ctx.url);
      return `Page Check (${ctx.url}):\n• Connection: ${https ? 'HTTPS encrypted' : 'Unencrypted HTTP'}\n• Preview: ${(sentences[0] || txt.slice(0, 220))}`;
    }
    return `From "${ctx.title}":\n\n${top || txt.slice(0, 450)}`;
  },

  async ask(promptText){
    const q = String(promptText || '').trim();
    if(!q || this.busy) return;
    this.busy = true;
    const ctx = this.getPageContext();
    this.refreshContextChip();
    this.appendMsg('user', q);
    const thinkingEl = this.appendMsg('assistant', 'Thinking…');

    const sysPrompt = `You are Gemini inside Chrome/Proxy Browser. Answer concisely and accurately.\nCurrent tab: ${ctx.title} (${ctx.url})\n${ctx.selection ? 'Selected text: ' + ctx.selection + '\n' : ''}${ctx.text ? 'Page text excerpt:\n' + ctx.text.slice(0, 4200) : ''}`;
    let answer = '';

    try{
      const apiKey = (store.get('s.gemini_key', '') || '').trim();
      if(apiKey){
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: sysPrompt + '\n\nUser question: ' + q }] }]
          })
        });
        if(r.ok){
          const d = await r.json();
          answer = (d && d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts && d.candidates[0].content.parts[0] && d.candidates[0].content.parts[0].text) || '';
        }
      }
      if(!answer){
        const fullPrompt = `${sysPrompt}\n\nUser question: ${q}`;
        const r2 = await fetch('https://text.pollinations.ai/' + encodeURIComponent(fullPrompt.slice(0, 3500))).catch(() => null);
        if(r2 && r2.ok){
          const t = (await r2.text()).trim();
          if(t && t.length > 5 && !/^<!DOCTYPE/i.test(t)) answer = t;
        }
      }
    }catch(_){}

    if(!answer) answer = this.localFallbackAnswer(q, ctx);
    if(thinkingEl) thinkingEl.textContent = answer;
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
