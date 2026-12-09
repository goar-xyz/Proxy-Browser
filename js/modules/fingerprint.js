"use strict";

/* ===================== MODULE: PB.Fingerprint (Device-Aware Coherent Fingerprint & User-Agent Generator) ===================== */
PB.register('Fingerprint', {
  desktopProfiles: [
    { mobile: false, ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36', platform: 'Win32', vendor: 'Google Inc.', cores: 8, mem: 8, w: 1920, h: 1080, glV: 'Google Inc. (NVIDIA)', glR: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0)' },
    { mobile: false, ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36', platform: 'MacIntel', vendor: 'Google Inc.', cores: 8, mem: 8, w: 1440, h: 900, glV: 'Google Inc. (Apple)', glR: 'ANGLE (Apple, Apple M2, OpenGL 4.1)' },
    { mobile: false, ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:134.0) Gecko/20100101 Firefox/134.0', platform: 'Win32', vendor: '', cores: 12, mem: 8, w: 1920, h: 1080, glV: 'Mozilla', glR: 'ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0)' },
    { mobile: false, ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', platform: 'Linux x86_64', vendor: 'Google Inc.', cores: 4, mem: 4, w: 1366, h: 768, glV: 'Intel', glR: 'Mesa Intel(R) UHD Graphics 620 (KBL GT2)' }
  ],
  mobileProfiles: [
    { mobile: true, ua: 'Mozilla/5.0 (Linux; Android 15; Pixel 9 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.6834.83 Mobile Safari/537.36', platform: 'Linux armv8l', vendor: 'Google Inc.', cores: 8, mem: 8, w: 412, h: 915, glV: 'Qualcomm', glR: 'Adreno (TM) 740' },
    { mobile: true, ua: 'Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.200 Mobile Safari/537.36', platform: 'Linux armv8l', vendor: 'Google Inc.', cores: 8, mem: 8, w: 384, h: 854, glV: 'Qualcomm', glR: 'Adreno (TM) 750' },
    { mobile: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1', platform: 'iPhone', vendor: 'Apple Computer, Inc.', cores: 6, mem: 4, w: 393, h: 852, glV: 'Apple Inc.', glR: 'Apple GPU' }
  ],
  current: null,

  isMobileDevice(){
    try{
      return Boolean(
        (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
        Math.min(window.innerWidth || 9999, window.screen?.width || 9999) <= 680
      );
    }catch(_){ return false; }
  },

  randomize(persist = true){
    const isMob = this.isMobileDevice();
    const pool = isMob ? this.mobileProfiles : this.desktopProfiles;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    const seed = (Math.random() * 0x7fffffff) | 0;
    this.current = Object.assign({}, pick, { seed, createdAt: Date.now() });
    if(persist){
      store.set('pb.fingerprint', this.current);
      if(state && state.settings){
        state.settings.ua = this.current.ua;
        store.set('s.ua', this.current.ua);
      }
    }
    return this.current;
  },

  getActive(){
    const isMob = this.isMobileDevice();
    if(this.current && Boolean(this.current.mobile) === isMob) return this.current;
    const saved = store.get('pb.fingerprint', null);
    if(saved && saved.ua && Boolean(saved.mobile) === isMob){
      this.current = saved;
      return saved;
    }
    return this.randomize(true);
  },

  init(){
    const fp = this.getActive();
    if(state && state.settings){
      state.settings.ua = fp.ua;
    }
    return fp;
  }
});
