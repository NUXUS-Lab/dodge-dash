/* =====================================================================================
   DODGE DASH – Reflex-Spiele für die Maus (HTML5 / Canvas)

   Der ganze Code steckt in einer abgeschlossenen Funktion: von aussen (z. B. über die
   Browser-Konsole) kommt man nicht an Spielstand, Zeit oder Punkte heran.

   Online-Rekorde (für alle Spieler sichtbar): Supabase, Anleitung in RELEASE.md.
   Spieler können KEINEN Text eintippen: Name und Nachricht werden aus festen Listen gewählt,
   gespeichert werden nur Nummern. So kann niemand andere beleidigen.
   ===================================================================================== */
(() => {
'use strict';
const SUPABASE_URL = 'https://karfuoxrkfcnvacvsauy.supabase.co';
const SUPABASE_KEY = 'sb_publishable_hPVa1h7ZK86uINTQ3gN7XA_9Vc0yO4X';   // öffentlicher Schlüssel (darf im Spiel stehen)
const POKI_BOARD = false;   // erst auf true, wenn Poki die Adresse oben freigegeben hat (Settings -> CSP)
const PRIVACY_URL = 'https://nuxus-lab.github.io/dodge-dash/privacy.html';
const VW = 1600, VH = 900;          // virtuelle Bildschirmgröße (wird auf das Fenster skaliert)
const FW = 1000, FH = 640;          // logische Spielfeldgröße
const FONT = '"Segoe UI Variable Display","Segoe UI",system-ui,-apple-system,"Helvetica Neue",Roboto,Arial,sans-serif';
const DIFFS = ['Easy', 'Medium', 'Hard', 'Impossible', 'Custom'];
const DIFF_COL = [[46, 212, 122], [255, 196, 61], [255, 140, 50], [255, 70, 85], [160, 130, 255]];
const IMPOSSIBLE = 3;
const DEV = /[?&]dev(&|=|$)/.test(location.search);   // Entwickler-Modus (für Titelbilder/Video): Rekorde werden dann nie online gespeichert
let DEMO = false;                   // true, während die Vorschau-Bots spielen (dann kein Ton, kein Wackeln)

// ------------------------------------------------------------------ Speicher (localStorage)
const Store = {
  d: {},
  load() { try { this.d = JSON.parse(localStorage.getItem('mousedash') || '{}') || {}; } catch (e) { this.d = {}; } },
  save() { try { localStorage.setItem('mousedash', JSON.stringify(this.d)); } catch (e) { } },
  get(k, def) { return k in this.d ? this.d[k] : def; },
  set(k, v) { this.d[k] = v; this.save(); }
};
Store.load();

// ------------------------------------------------------------------ Sprache (Deutsch / Englisch)
let LANG = Store.get('lang', null) || ((navigator.language || 'en').toLowerCase().startsWith('de') ? 'de' : 'en');
const L = (de, en) => LANG === 'de' ? de : en;
const tr = a => Array.isArray(a) ? (LANG === 'de' ? a[0] : a[1]) : a;
const num = (v, d) => { const s = v.toFixed(d); return LANG === 'de' ? s.replace('.', ',') : s; };

// ------------------------------------------------------------------ Hilfsfunktionen
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const dist2 = (ax, ay, bx, by) => (ax - bx) * (ax - bx) + (ay - by) * (ay - by);
const damp = (cur, target, speed, dt) => target + (cur - target) * Math.exp(-speed * dt);
const easeOut = t => { t = clamp(t, 0, 1); return 1 - (1 - t) * (1 - t) * (1 - t); };
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a === undefined ? 1 : a})`;
const gray = (v, a) => rgba([v, v, v], a);
const utcDay = () => new Date().toISOString().slice(0, 10);

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

function msUntilUtcMidnight() {
  const n = new Date();
  return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + 1) - n.getTime();
}
function fmtCountdown(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  return Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm';
}

// ------------------------------------------------------------------ Sound (Web Audio, selbst erzeugt)
const Sfx = {
  ctx: null, master: null, on: Store.get('sound', true), muted: false, platMute: false,   // platMute = Plattform verlangt Stille (CrazyGames-Einstellung)
  init() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    } catch (e) { this.ctx = null; }
    this.load();
  },
  // Aufgenommene Geräusche (liegen neben index.html). Ohne Server (file://) klappt fetch nicht, dann über <audio>.
  files: { sheep: 'sheep.mp3', pig: 'pig.mp3', impact: 'impact.mp3' }, buf: {}, el: {}, loading: false,
  load() {
    if (this.loading) return; this.loading = true;
    for (const k in this.files) {
      const fallback = () => { try { const a = new Audio(this.files[k]); a.preload = 'auto'; this.el[k] = a; } catch (e) { } };
      if (!this.ctx || location.protocol === 'file:') { fallback(); continue; }
      fetch(this.files[k]).then(r => r.arrayBuffer()).then(a => new Promise((ok, no) => this.ctx.decodeAudioData(a, ok, no))).then(b => { this.buf[k] = b; }).catch(fallback);
    }
  },
  // spielt ein Geräusch, gibt seine Länge in Sekunden zurück (0 = nicht gespielt)
  sample(k, vol, rate) {
    if (!this.on || this.muted || this.platMute || DEMO) return 0;
    rate = rate || 1;
    const b = this.buf[k];
    if (b && this.ctx) {
      const src = this.ctx.createBufferSource(), g = this.ctx.createGain();
      src.buffer = b; src.playbackRate.value = rate; g.gain.value = vol;
      src.connect(g); g.connect(this.master); src.start();
      return b.duration / rate;
    }
    const e = this.el[k];
    if (e && e.readyState >= 2) {
      const a = e.cloneNode(); a.volume = clamp(vol * 0.5, 0, 1); a.playbackRate = rate; a.play().catch(() => { });
      return (e.duration || 1.5) / rate;
    }
    return 0;
  },
  resume() { this.init(); if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); },
  tone(f0, f1, dur, vol, type, delay) {
    if (!this.on || this.muted || this.platMute || DEMO || !this.ctx) return;
    const c = this.ctx, t = c.currentTime + (delay || 0);
    const o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.03);
  },
  hit(combo) { const k = 1 + Math.min(combo || 0, 15) * 0.045; this.tone(900 * k, 1500 * k, 0.07, 0.22); },
  fail() { this.tone(320, 55, 0.42, 0.32, 'triangle'); },
  start() { this.tone(520, 820, 0.09, 0.18); },
  miss() { this.tone(260, 190, 0.06, 0.14, 'triangle'); },
  done() { this.tone(660, 1320, 0.22, 0.2); },
  // Tracking: 100 Stufen von tief (0 %) bis hoch (100 %), jede Prozent-Stufe ist ein eigener Ton
  level(i) { const f = 165 * Math.pow(2, clamp(i, 0, 100) / 100 * 3); this.tone(f, f * 1.003, 0.09, 0.09); },
  thud(m) { const k = clamp(m / 6, 0.3, 2); this.tone(170 / Math.sqrt(k), 45, 0.18 + 0.1 * k, 0.1 + 0.07 * Math.min(k, 1.5), 'triangle'); },
  whoosh() { this.tone(900, 160, 0.5, 0.06, 'triangle'); },
  star() { [880, 1175, 1568].forEach((f, i) => this.tone(f, f * 1.02, 0.14, 0.12, 'sine', i * 0.06)); },
  near() { this.tone(1500, 1900, 0.04, 0.06); },
  click() { this.tone(700, 600, 0.03, 0.06); },
  record() { [660, 880, 1100, 1320].forEach((f, i) => this.tone(f, f * 1.01, 0.22, 0.18, 'sine', i * 0.1)); }
};

// ------------------------------------------------------------------ Plattform (CrazyGames / Poki SDK)
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}
const Platform = {
  name: window.MD_PLATFORM || 'none', sdk: null, noChat: false,
  async init() {
    try {
      if (this.name === 'crazygames') {
        await loadScript('https://sdk.crazygames.com/crazygames-sdk-v3.js');
        this.sdk = window.CrazyGames.SDK;
        await this.sdk.init();
        try { this.sdk.game.loadingStart(); } catch (e) { }
        try {   // CrazyGames-Einstellung 'Ton aus' hat Vorrang vor dem Ton-Knopf im Spiel
          const st0 = this.sdk.game.settings || {};
          Sfx.platMute = !!st0.muteAudio; this.noChat = !!st0.disableChat;
          this.sdk.game.addSettingsChangeListener(st => { Sfx.platMute = !!(st && st.muteAudio); this.noChat = !!(st && st.disableChat); });
        } catch (e) { }
      } else if (this.name === 'poki') {
        await loadScript('https://game-cdn.poki.com/scripts/v2/poki-sdk.js');
        await window.PokiSDK.init();
        this.sdk = window.PokiSDK;
      }
    } catch (e) { console.warn('SDK nicht geladen', e); this.sdk = null; }
  },
  call(fnCg, fnPoki) { if (!this.sdk) return; try { if (this.name === 'crazygames') fnCg(this.sdk); else if (this.name === 'poki') fnPoki(this.sdk); } catch (e) { } },
  loadingFinished() { this.call(s => s.game.loadingStop(), s => s.gameLoadingFinished()); },
  gameplayStart() { if (this.playing) return; this.playing = true; this.call(s => s.game.gameplayStart(), s => s.gameplayStart()); },
  gameplayStop() { if (!this.playing) return; this.playing = false; this.call(s => s.game.gameplayStop(), s => s.gameplayStop()); },
  happy() { this.call(s => s.game.happytime(), () => { }); },
  // Werbepause zwischen zwei Runden (die SDKs entscheiden selbst, wie oft wirklich Werbung kommt)
  breakThen(cb) {
    if (!this.sdk) { cb(); return; }
    let done = false;
    const fin = () => { if (done) return; done = true; Sfx.muted = false; cb(); };
    try {
      if (this.name === 'crazygames') this.sdk.ad.requestAd('midgame', { adStarted: () => { Sfx.muted = true; }, adFinished: fin, adError: fin });
      else if (this.name === 'poki') this.sdk.commercialBreak(() => { Sfx.muted = true; }).then(fin, fin);
      else fin();
    } catch (e) { fin(); }
    setTimeout(fin, 40000); // Sicherheitsnetz
  }
};

// ------------------------------------------------------------------ Bestenliste (Supabase oder lokal)
// Namen und Nachrichten nur aus diesen Listen (Deutsch, Englisch). Der Server speichert nur die Nummern
// und lässt nur gültige Nummern zu. Neue Wörter nur hinten anhängen und supabase-setup.sql anpassen.
const NAME_A = [['Flinker', 'Swift'], ['Schneller', 'Speedy'], ['Mutiger', 'Brave'], ['Cooler', 'Cool'], ['Schlauer', 'Clever'], ['Goldener', 'Golden'],
  ['Blauer', 'Blue'], ['Roter', 'Red'], ['Grüner', 'Green'], ['Lila', 'Purple'], ['Glücklicher', 'Lucky'], ['Fröhlicher', 'Happy'], ['Ruhiger', 'Calm'],
  ['Starker', 'Strong'], ['Kleiner', 'Tiny'], ['Großer', 'Mighty'], ['Funkelnder', 'Sparkly'], ['Elektrischer', 'Electric'], ['Kosmischer', 'Cosmic'],
  ['Eisiger', 'Frosty'], ['Feuriger', 'Fiery'], ['Leiser', 'Silent'], ['Tapferer', 'Bold'], ['Wacher', 'Alert'], ['Lässiger', 'Chill'], ['Turbo', 'Turbo'],
  ['Super', 'Super'], ['Mega', 'Mega'], ['Pixel', 'Pixel'], ['Geheimer', 'Secret'], ['Wirbelnder', 'Spinning'], ['Neon', 'Neon']];
const NAME_B = [['Fuchs', 'Fox'], ['Tiger', 'Tiger'], ['Panda', 'Panda'], ['Adler', 'Eagle'], ['Hai', 'Shark'], ['Blitz', 'Bolt'], ['Komet', 'Comet'],
  ['Drache', 'Dragon'], ['Pinguin', 'Penguin'], ['Falke', 'Falcon'], ['Wolf', 'Wolf'], ['Bär', 'Bear'], ['Löwe', 'Lion'], ['Delfin', 'Dolphin'],
  ['Ninja', 'Ninja'], ['Roboter', 'Robot'], ['Pirat', 'Pirate'], ['Ritter', 'Knight'], ['Zauberer', 'Wizard'], ['Astronaut', 'Astronaut'],
  ['Elefant', 'Elephant'], ['Hase', 'Rabbit'], ['Igel', 'Hedgehog'], ['Otter', 'Otter'], ['Luchs', 'Lynx'], ['Gepard', 'Cheetah'],
  ['Kolibri', 'Hummingbird'], ['Papagei', 'Parrot'], ['Frosch', 'Frog'], ['Biber', 'Beaver'], ['Koala', 'Koala'], ['Yeti', 'Yeti']];
const MSGS = [['– keine –', '– none –'], ['Fang mich doch! 😎', 'Catch me if you can! 😎'], ['GG 👏', 'GG 👏'], ['Schlag das! 🔥', 'Beat this! 🔥'],
  ['Hallo zusammen! 👋', 'Hi everyone! 👋'], ['Viel Glück! 🍀', 'Good luck! 🍀'], ['Neuer Rekord! 🏆', 'New record! 🏆'], ['Das war knapp 😅', 'That was close 😅'],
  ['Ich komme wieder 💪', "I'll be back 💪"], ['Reine Glückssache 🎲', 'Pure luck 🎲'], ['Mein bester Lauf ⭐', 'My best run ever ⭐'],
  ['Wer schafft mehr? 🤔', 'Who can beat it? 🤔'], ['Blitzschnell ⚡', 'Lightning fast ⚡'], ['Volle Konzentration 🧘', 'Full focus 🧘'],
  ['Danke fürs Spielen! ❤️', 'Thanks for playing! ❤️'], ['Nur noch eine Runde 🔁', 'Just one more round 🔁'], ['Hab Spaß! 😄', 'Have fun! 😄'],
  ['Auf zu den Sternen 🚀', 'To the stars 🚀'], ['Ich übe noch 🙈', 'Still practicing 🙈'], ['Respekt an alle! 🤝', 'Respect to all! 🤝'], ['Zu einfach 😏', 'Too easy 😏']];
const isIdx = (v, n) => Number.isInteger(v) && v >= 0 && v < n;
// Anzeige: alte Einträge mit frei getipptem Text (nur lokal) werden als "Anonym" gezeigt
const nameOf = e => isIdx(e.n1, NAME_A.length) && isIdx(e.n2, NAME_B.length) ? tr(NAME_A[e.n1]) + ' ' + tr(NAME_B[e.n2]) + (isIdx(e.nn, 100) && e.nn > 0 ? ' ' + e.nn : '') : L('Anonym', 'Anonymous');
const msgOf = e => !Platform.noChat && isIdx(e.msg, MSGS.length) && e.msg > 0 ? tr(MSGS[e.msg]) : '';

const Board = {
  remote: !!(SUPABASE_URL && SUPABASE_KEY) && !DEV && (Platform.name !== 'poki' || POKI_BOARD),
  offline: false,
  cache: {},
  headers() { const h = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }; if (SUPABASE_KEY.startsWith('eyJ')) h.Authorization = 'Bearer ' + SUPABASE_KEY; return h; },
  better(g, a, b) { return g.lowerBetter ? a < b : a > b; },
  sortList(g, list) { list.sort((a, b) => (g.lowerBetter ? a.score - b.score : b.score - a.score) || (a.created_at < b.created_at ? -1 : 1)); return list; },
  localList(g) { return Store.get('board_' + g.id, []); },
  localGet(g, day) {
    const list = this.sortList(g, this.localList(g).slice());
    return { day: list.filter(e => e.day === day).slice(0, 5), all: list.slice(0, 5) };
  },
  async fetch(g) {
    const day = utcDay();
    let r = null;
    if (this.remote) {
      try {
        const ord = g.lowerBetter ? 'asc' : 'desc';
        const base = SUPABASE_URL + '/rest/v1/scores?select=n1,n2,nn,msg,score,day,created_at&game=eq.' + g.id + '&order=score.' + ord + ',created_at.asc&limit=5';
        const get = url => fetch(url, { headers: this.headers() }).then(x => { if (!x.ok) throw new Error(x.status); return x.json(); });
        const [d, a] = await Promise.all([get(base + '&day=eq.' + day), get(base)]);
        r = { day: d, all: a };
        this.offline = false;
      } catch (e) { this.offline = true; }
    }
    if (!r) r = this.localGet(g, day);
    r.dayKey = day;
    this.cache[g.id] = r;
    return r;
  },
  get(g) { const c = this.cache[g.id]; return c && c.dayKey === utcDay() ? c : null; },
  rpc(fn, body) {
    return fetch(SUPABASE_URL + '/rest/v1/rpc/' + fn, { method: 'POST', headers: this.headers(), body: JSON.stringify(body) })
      .then(x => { if (!x.ok) throw Object.assign(new Error(x.status), { status: x.status }); return x.status === 204 ? null : x.json(); });
  },
  // Beim Start einer gewerteten Runde holt das Spiel beim Server eine Lauf-Nummer.
  // Der Server merkt sich die Startzeit und prüft beim Eintragen, ob die Punkte dazu passen.
  begin(g) { g.runP = this.remote ? this.rpc('start_run', { p_game: g.id }).catch(() => null) : null; },
  async submit(g, score, who, msg, runP) {   // who = { n1, n2, nn } oder null (= anonym), msg = Nummer aus MSGS
    const ok = who && isIdx(who.n1, NAME_A.length) && isIdx(who.n2, NAME_B.length);
    const row = { game: g.id, score: Math.round(score * 1000) / 1000, n1: ok ? who.n1 : null, n2: ok ? who.n2 : null, nn: ok && isIdx(who.nn, 100) ? who.nn : 0, msg: isIdx(msg, MSGS.length) ? msg : 0, day: utcDay() };
    const list = this.localList(g);
    list.push(Object.assign({ created_at: new Date().toISOString() }, row));
    this.sortList(g, list);
    const today = utcDay();
    Store.set('board_' + g.id, list.filter((e, i) => i < 100 || e.day === today).slice(0, 400));
    if (this.remote) {
      try {
        const run = runP ? await runP : null;
        if (run) await this.rpc('submit_score', { p_run: run, p_score: row.score, p_n1: row.n1, p_n2: row.n2, p_nn: row.nn, p_msg: row.msg });
      } catch (e) { if (!e.status) this.offline = true; }   // Fehler vom Server = Eintrag abgelehnt
    }
    return this.fetch(g);
  }
};

// ------------------------------------------------------------------ Zeichnen
const cv = document.getElementById('c');
const ctx = cv.getContext('2d');

function font(size, w) { ctx.font = (w === 2 ? '700 ' : w === 1 ? '600 ' : '400 ') + size + 'px ' + FONT; }
function text(s, size, w, col, x, y, align) {
  font(size, w);
  ctx.fillStyle = col;
  ctx.textAlign = align === 1 ? 'center' : align === 2 ? 'right' : 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}
function textW(s, size, w) { font(size, w); return ctx.measureText(s).width; }
function wrap(s, size, w, col, x, y, maxW, lh, maxLines) {
  font(size, w);
  const words = s.split(' ');
  let line = '', n = 0;
  ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  for (let i = 0; i < words.length; i++) {
    const test = line ? line + ' ' + words[i] : words[i];
    if (ctx.measureText(test).width > maxW && line) {
      if (maxLines && n === maxLines - 1) { ctx.fillText(line + ' …', x, y + n * lh); return (n + 1) * lh; }
      ctx.fillText(line, x, y + n * lh); n++; line = words[i];
    } else line = test;
  }
  if (line) { ctx.fillText(line, x, y + n * lh); n++; }
  return n * lh;
}
function rrPath(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function fillRR(col, x, y, w, h, r) { if (w <= 0 || h <= 0) return; rrPath(x, y, w, h, r); ctx.fillStyle = col; ctx.fill(); }
function strokeRR(col, x, y, w, h, r, lw) { rrPath(x, y, w, h, r); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke(); }
function circle(col, x, y, r) { if (r <= 0) return; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill(); }
function ring(col, x, y, r, lw) { if (r <= 0) return; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke(); }
function arc(col, lw, x, y, r, f) {
  if (f <= 0.002) return;
  ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2);
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.stroke(); ctx.lineCap = 'butt';
}
// Lautsprecher-Symbol: aus = grau und durchgestrichen
function speaker(x, y, s, on, bg) {
  const col = on ? 'rgb(232,234,240)' : 'rgb(105,110,124)';
  ctx.fillStyle = col; ctx.beginPath();
  ctx.moveTo(x - s * 0.5, y - s * 0.17); ctx.lineTo(x - s * 0.24, y - s * 0.17); ctx.lineTo(x + s * 0.06, y - s * 0.44);
  ctx.lineTo(x + s * 0.06, y + s * 0.44); ctx.lineTo(x - s * 0.24, y + s * 0.17); ctx.lineTo(x - s * 0.5, y + s * 0.17); ctx.closePath(); ctx.fill();
  ctx.lineCap = 'round'; ctx.strokeStyle = col; ctx.lineWidth = s * 0.1;
  if (on) {
    for (const r of [0.24, 0.44]) { ctx.beginPath(); ctx.arc(x + s * 0.08, y, s * r, -0.85, 0.85); ctx.stroke(); }
  } else {
    ctx.strokeStyle = bg; ctx.lineWidth = s * 0.26;
    ctx.beginPath(); ctx.moveTo(x - s * 0.5, y - s * 0.5); ctx.lineTo(x + s * 0.5, y + s * 0.5); ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = s * 0.1; ctx.stroke();
  }
  ctx.lineCap = 'butt';
}
// Mauszeiger (für die Vorschau), beim Klicken etwas kleiner
function pointer(x, y, s, press) {
  const k = s * (press ? 0.85 : 1);
  ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 16); ctx.lineTo(4, 12.5); ctx.lineTo(6.8, 18.6); ctx.lineTo(9.4, 17.4); ctx.lineTo(6.7, 11.4); ctx.lineTo(11.6, 11.4); ctx.closePath();
  ctx.lineJoin = 'round'; ctx.lineWidth = 2.4; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.fillStyle = '#111'; ctx.fill();
  ctx.restore();
}
// Maus-Symbol für die Vorschau von Tilt: rutscht in die Richtung, in die der Bot die Maus bewegt
function mouseIcon(x, y, s, dx, dy) {
  ctx.save(); ctx.translate(x + dx * 9 * s, y + dy * 9 * s); ctx.scale(s, s);
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  if (Math.abs(dx) + Math.abs(dy) > 0.2) for (const k of [-6, 0, 6]) { ctx.beginPath(); ctx.moveTo(-dx * 14 + k * dy, -dy * 14 + k * dx); ctx.lineTo(-dx * 24 + k * dy, -dy * 24 + k * dx); ctx.stroke(); }
  ctx.lineCap = 'butt';
  fillRR('rgba(255,255,255,0.95)', -11, -16, 22, 32, 11); strokeRR('#111', -11, -16, 22, 32, 11, 2);
  ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(0, -3); ctx.stroke();
  ctx.restore();
}
function chip(s, size, bg, fg, cx, cy) {
  const w = textW(s, size, 2) + 28, h = size + 14;
  fillRR(bg, cx - w / 2, cy - h / 2, w, h, h / 2);
  text(s, size, 2, fg, cx, cy, 1);
}

// ------------------------------------------------------------------ Basis aller Spiele
class Game {
  constructor(o) {
    Object.assign(this, o);
    this.state = 'ready'; this.parts = []; this.lines = []; this.time = 0; this.lastScore = null;
    this.mouse = { x: FW / 2, y: FH / 2 }; this.rng = Math.random;
    this.loadSettings();
  }
  get playerR() { return 5; }
  get name2() { return this.name; }
  loadSettings() {
    this.diff = clamp(Store.get(this.id + '.diff', 1), 0, 4);
    const c = Store.get(this.id + '.custom', null);
    this.custom = (c && c.length === this.presets[1].length) ? c.slice() : this.presets[1].slice();
    this.custom = this.custom.map((v, i) => clamp(v, this.sliders[i].min, this.sliders[i].max));
    this.applyDiff();
  }
  applyDiff() { this.V = this.diff === 4 ? this.custom : this.presets[this.diff].slice(); }
  setDiff(d) { this.diff = d; this.applyDiff(); Store.set(this.id + '.diff', d); }
  setSlider(i, v) {
    if (this.diff !== 4) { this.custom = this.V.slice(); this.diff = 4; Store.set(this.id + '.diff', 4); }
    this.custom[i] = v; this.V = this.custom; Store.set(this.id + '.custom', this.custom);
  }
  get ranked() { return this.diff === IMPOSSIBLE; }
  rnd(a, b) { return a + this.rng() * (b - a); }
  startRun() {
    // Impossible = Tages-Challenge: alle Spieler bekommen heute dieselbe Zufallsfolge
    this.rng = this.ranked ? mulberry32(hashStr(utcDay() + ':' + this.id)) : Math.random;
    this.parts = []; this.lines = []; this.time = 0; this.dying = 0; this.record = null; this.personalBest = false;
    this.paused = false; this.resumeT = 0;
    this.wall0 = Date.now(); this.pauseWall = 0; this.pauseAt = 0; this.invalid = false; this.runP = null;
    if (this.ranked && !this.demo) Board.begin(this);
    this.begin();
    this.state = 'play';
    Sfx.start();
  }
  abort() { this.state = 'ready'; this.parts = []; this.dying = 0; this.paused = false; }
  update(dt) {
    if (this.dying > 0) {
      this.dying -= dt;
      this.step(dt * 0.15);
      if (this.dying <= 0) { this.dying = 0; this.finish(this.pending); }
    } else this.step(dt);
  }
  die(score) { this.dying = 0.75; this.pending = score; App.shake(16); }
  finish(score) {
    // Spielzeit muss zur echten Zeit passen, sonst wurde am Tempo manipuliert (oder es ruckelte extrem)
    const wall = (Date.now() - this.wall0 - this.pauseWall) / 1000, ratio = this.time / Math.max(0.001, wall);
    this.invalid = wall > 3 && (ratio < 0.6 || ratio > 1.25);
    this.score = score; this.lastScore = score; this.state = 'over'; App.onFinish(this); }
  burst(x, y, col, n, sp) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = (0.25 + Math.random() * 0.75) * sp, l = 0.35 + Math.random() * 0.4;
      this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: l, max: l, size: 2 + Math.random() * 3, col });
    }
  }
  floatText(x, y, t, col, size) { this.parts.push({ x, y, vx: 0, vy: -70, life: 0.7, max: 0.7, size: size || 20, col, text: t }); }
  stepFx(dt) {
    const k = Math.exp(-3 * dt);
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) { this.parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= k; if (!p.text) p.vy *= k;
    }
  }
  drawFx() {
    for (const p of this.parts) {
      const a = p.life / p.max;
      ctx.globalAlpha = a;
      if (p.text) text(p.text, p.size, 2, p.col, p.x, p.y, 1);
      else circle(p.col, p.x, p.y, p.size * (0.4 + 0.6 * a));
    }
    ctx.globalAlpha = 1;
  }
  bigNumber(s) { text(s, 170, 2, gray(242), FW / 2, FH / 2 + 6, 1); }
  hud(s) { if (this.demo) return; text(s, 17, 1, gray(175), 22, 28, 0); }
  timeBar(f) { if (this.state === 'play') fillRR(rgba(this.accent, 0.7), 0, 0, FW * clamp(f, 0, 1), 5, 2.5); }
  fmtSlider(i, v) { return this.sliders[i].f(v); }
  click() { }
  onResume() { }
}

// ================================================================== WAVES
class Waves extends Game {
  constructor() {
    super({
      id: 'waves', name: 'Waves', accent: [79, 140, 255],
      tag: ['Weiche den grauen Punkten aus', 'Dodge the gray dots'],
      desc: ['Von allen Seiten fliegen Punkte herein. Weiche aus und überlebe so lange wie möglich.', 'Dots fly in from every side. Dodge them and survive as long as you can.'],
      overTitle: ['Getroffen!', 'Hit!'],
      sliders: [
        { n: ['Punktgröße', 'Dot size'], min: 4, max: 40, step: 1, f: v => v.toFixed(0) + ' px' },
        { n: ['Tempo', 'Speed'], min: 60, max: 800, step: 10, f: v => v.toFixed(0) },
        { n: ['Punkte pro Sekunde', 'Dots per second'], min: 0.5, max: 20, step: 0.5, f: v => num(v, 1) },
        { n: ['Deine Größe', 'Your size'], min: 3, max: 30, step: 1, f: v => v.toFixed(0) + ' px' },
        { n: ['Steigerung', 'Ramp-up'], min: 0, max: 100, step: 5, f: v => v.toFixed(0) + ' %' }],
      presets: [[8, 140, 1.8, 6, 30], [10, 200, 3.0, 7, 35], [12, 270, 4.5, 8, 40], [13, 380, 7.5, 8, 45]]
    });
  }
  get playerR() { return this.V[3]; }
  fmt(s) { return num(s, 2) + ' s'; }
  begin() { this.dots = []; this.dodged = 0; this.near = 0; this.next = 0.4; }
  spawn() {
    const r = this.V[0], m = r + 5;
    let x, y;
    switch (Math.floor(this.rng() * 4)) {
      case 0: x = -m; y = this.rnd(0, FH); break;
      case 1: x = FW + m; y = this.rnd(0, FH); break;
      case 2: x = this.rnd(0, FW); y = -m; break;
      default: x = this.rnd(0, FW); y = FH + m;
    }
    const a = Math.atan2(this.rnd(0, FH) - y, this.rnd(0, FW) - x);
    const s = this.V[1] * (1 + this.time * this.V[4] / 100 * 0.012) * this.rnd(0.7, 1.3);
    const g = 140 + Math.floor(Math.random() * 60);
    this.dots.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r, age: 0, col: gray(g) });
  }
  step(dt) {
    const V = this.V, m = this.mouse, pr = V[3];
    if (!this.dying) {
      this.time += dt;
      this.next -= dt;
      while (this.next <= 0) {
        this.spawn();
        this.next += -Math.log(1 - this.rng() * 0.999) / (V[2] * (1 + this.time * V[4] / 100 * 0.04));
      }
    }
    for (let i = this.dots.length - 1; i >= 0; i--) {
      const d = this.dots[i];
      d.x += d.vx * dt; d.y += d.vy * dt; d.age += dt;
      const gone = (d.x < -d.r - 40 && d.vx <= 0) || (d.x > FW + d.r + 40 && d.vx >= 0) || (d.y < -d.r - 40 && d.vy <= 0) || (d.y > FH + d.r + 40 && d.vy >= 0) || d.age > 30;
      if (gone) { this.dots.splice(i, 1); this.dodged++; continue; }
      if (this.dying) continue;
      const rr = d.r + pr, dd = dist2(d.x, d.y, m.x, m.y);
      if (dd < rr * rr) {
        this.burst(m.x, m.y, '#000', 36, 330);
        this.burst(d.x, d.y, d.col, 14, 200);
        this.lines = [L('Ausgewichen: ', 'Dodged: ') + this.dodged, L('Knapp vorbei: ', 'Close calls: ') + this.near];
        Sfx.fail();
        this.die(this.time);
        return;
      }
      // Knapp vorbei = kurz sehr nah dran gewesen, ohne getroffen zu werden
      if (!d.near && dd < (rr + 9) * (rr + 9)) d.near = 1;
      if (d.near === 1 && dd > (rr + 16) * (rr + 16)) {
        d.near = 2; this.near++;
        this.floatText(m.x, m.y - pr - 16, L('knapp!', 'close!'), rgba(this.accent), 15);
        Sfx.near();
      }
    }
  }
  render() {
    if (this.state === 'ready') return;
    this.bigNumber(num(this.dying ? this.pending : this.time, 1));
    this.hud(L('Ausgewichen ', 'Dodged ') + this.dodged + (this.near ? L('   ·   knapp ', '   ·   close ') + this.near : ''));
    for (const d of this.dots) circle(d.col, d.x, d.y, d.r);
  }
  preview(w, h, t) {
    for (let i = 0; i < 12; i++) {
      const ang = i * 2.39996, sp = 50 + (i * 37) % 60, len = w + h;
      const p = ((t * sp + i * 131) % len) - len / 2;
      circle(gray(185), w / 2 + Math.cos(ang + 1) * 30 + Math.cos(ang) * p, h / 2 + Math.sin(ang + 1) * 20 + Math.sin(ang) * p, 7);
    }
    circle('#000', w / 2 + Math.sin(t * 1.7) * 30, h / 2 + Math.cos(t * 1.3) * 20, 7);
  }
}

// ================================================================== REFLEX (immer ganzes Feld)
class Reflex extends Game {
  constructor() {
    super({
      id: 'reflex', name: 'Reflex', accent: [46, 212, 122], lowerBetter: true,
      tag: ['Klicke, sobald es grün wird', 'Click as soon as it turns green'],
      desc: ['Warte auf Grün und klicke so schnell du kannst. Zu früh oder auf Rot geklickt? +1 Sekunde!', 'Wait for green, then click as fast as you can. Too early or clicked red? +1 second!'],
      sliders: [
        { n: ['Runden', 'Rounds'], min: 3, max: 15, step: 1, f: v => v.toFixed(0) },
        { n: ['Min. Wartezeit', 'Min. wait'], min: 0.3, max: 3, step: 0.1, f: v => num(v, 1) + ' s' },
        { n: ['Max. Wartezeit', 'Max. wait'], min: 0.5, max: 6, step: 0.1, f: v => num(v, 1) + ' s' },
        { n: ['Rote Fallen', 'Red traps'], min: 0, max: 70, step: 5, f: v => v.toFixed(0) + ' %' }],
      presets: [[5, 1.2, 3.5, 0], [5, 1.0, 3.0, 10], [8, 0.8, 3.0, 25], [10, 0.6, 2.6, 40]]
    });
  }
  fmt(s) { return Math.round(s) + ' ms'; }
  begin() { this.round = 0; this.times = []; this.pure = []; this.fails = 0; this.penalty = 0; this.flashT = 0; this.newWait(false); }
  newWait(short) {
    const V = this.V;
    this.ph = 'wait'; this.pt = 0; this.goShown = false;
    this.timer = short ? this.rnd(0.4, 1.3) : this.rnd(V[1], Math.max(V[1] + 0.1, V[2]));
  }
  onResume() { this.newWait(false); }
  step(dt) {
    this.time += dt; this.flashT -= dt; this.timer -= dt; this.pt += dt;
    if (this.ph === 'wait' && this.timer <= 0) {
      if (this.rng() * 100 < this.V[3]) { this.ph = 'decoy'; this.pt = 0; this.timer = this.rnd(0.45, 0.8); }
      else { this.ph = 'go'; this.pt = 0; this.goShown = false; }
    } else if (this.ph === 'decoy' && this.timer <= 0) this.newWait(true);
    else if (this.ph === 'show' && this.timer <= 0) {
      if (this.round >= this.V[0]) this.end(); else this.newWait(false);
    }
  }
  click(p, tEvent) {
    if (this.ph === 'wait' || this.ph === 'decoy') {
      // Fehlversuch: +1 s auf diese Runde, gleiche Runde nochmal
      this.fails++; this.penalty += 1000;
      this.flash = this.ph === 'decoy' ? L('Rot geklickt!  +1 s', 'Clicked red!  +1 s') : L('Zu früh!  +1 s', 'Too early!  +1 s');
      this.flashT = 1.4;
      this.floatText(p.x, p.y, '+1 s', 'rgb(255,82,82)', 26);
      Sfx.fail(); App.shake(8);
      this.newWait(false);
    } else if (this.ph === 'go' && this.goShown) {
      const ms = Math.max(0, tEvent - this.goT);
      this.pure.push(ms);
      this.last = { ms, pen: this.penalty };
      this.times.push(ms + this.penalty);
      this.penalty = 0; this.round++;
      this.ph = 'show'; this.pt = 0; this.timer = 1.0;
      Sfx.hit(); this.burst(p.x, p.y, rgba(this.accent), 26, 320);
    }
  }
  end() {
    const avg = this.times.reduce((a, b) => a + b, 0) / Math.max(1, this.times.length);
    const best = Math.min.apply(null, this.pure);
    this.lines = [
      L('Beste Reaktion: ', 'Best reaction: ') + Math.round(best) + ' ms',
      L('Fehlversuche: ', 'Fails: ') + this.fails + (this.fails ? L('  (+' + this.fails + ' s Strafe)', '  (+' + this.fails + ' s penalty)') : ''),
      Reflex.rating(avg)];
    Sfx.done();
    this.finish(avg);
  }
  static rating(ms) {
    if (ms < 200) return L('Blitzschnell!', 'Lightning fast!');
    if (ms < 250) return L('Super!', 'Great!');
    if (ms < 320) return L('Gut', 'Good');
    if (ms < 420) return L('Okay', 'Okay');
    return L('Da geht noch was', 'You can do better');
  }
  static msCol(ms) { return ms < 250 ? 'rgb(46,190,110)' : ms < 350 ? 'rgb(230,170,30)' : 'rgb(235,80,80)'; }
  render(now) {
    if (this.state === 'ready') return;
    const red = 'rgb(255,82,82)';
    if (this.state === 'play' && !this.paused) {
      if (this.ph === 'wait') text(L('Warte …', 'Wait …'), 46, 2, gray(205), FW / 2, FH / 2, 1);
      else if (this.ph === 'decoy') { ctx.fillStyle = red; ctx.fillRect(0, 0, FW, FH); }
      else if (this.ph === 'go') {
        if (!this.goShown) { this.goShown = true; this.goT = now; }
        ctx.fillStyle = rgba(this.accent); ctx.fillRect(0, 0, FW, FH);
        text(L('KLICK!', 'CLICK!'), 120, 2, '#fff', FW / 2, FH / 2, 1);
      } else if (this.ph === 'show' && this.last) {
        const a = easeOut(this.pt / 0.15), s = 0.85 + 0.15 * a;
        ctx.save(); ctx.translate(FW / 2, FH / 2); ctx.scale(s, s); ctx.globalAlpha = a;
        text(Math.round(this.last.ms) + ' ms', 96, 2, Reflex.msCol(this.last.ms), 0, -16, 1);
        if (this.last.pen) text(L('+ ', '+ ') + (this.last.pen / 1000) + L(' s Strafe', ' s penalty'), 26, 2, red, 0, 56, 1);
        else text(Reflex.rating(this.last.ms), 24, 0, gray(150), 0, 56, 1);
        ctx.restore(); ctx.globalAlpha = 1;
      }
    }
    const n = this.V[0];
    for (let i = 0; i < n; i++) circle(i < this.times.length ? rgba(this.accent) : gray(225), FW / 2 - (n - 1) * 12 + i * 24, 28, 7);
    if (this.penalty > 0 && this.state === 'play') text('+' + (this.penalty / 1000) + ' s', 17, 2, red, FW - 22, 28, 2);
    if (this.flashT > 0) { ctx.globalAlpha = Math.min(1, this.flashT); text(this.flash, 34, 2, this.ph === 'decoy' ? '#fff' : red, FW / 2, FH / 2 - 110, 1); ctx.globalAlpha = 1; }
  }
  preview(w, h, t) {
    const p = t % 3.2;
    if (p < 1.6) text(L('Warte …', 'Wait …'), 22, 2, gray(200), w / 2, h / 2, 1);
    else if (p < 1.9) { ctx.fillStyle = 'rgb(255,82,82)'; ctx.fillRect(0, 0, w, h); }
    else if (p < 2.4) { ctx.fillStyle = rgba(this.accent); ctx.fillRect(0, 0, w, h); text(L('KLICK!', 'CLICK!'), 34, 2, '#fff', w / 2, h / 2, 1); }
    else text('213 ms', 34, 2, 'rgb(46,190,110)', w / 2, h / 2, 1);
  }
}

// ================================================================== TRACKING
class Tracker extends Game {
  constructor() {
    super({
      id: 'tracking', name: 'Tracking', accent: [179, 107, 255],
      tag: ['Bleib mit deinem Punkt auf dem Ziel', 'Keep your dot on the target'],
      desc: ['Das Ziel flitzt unberechenbar herum. Halte deinen Punkt so lange wie möglich darauf.', 'The target darts around unpredictably. Keep your dot on it as long as you can.'],
      sliders: [
        { n: ['Zielgröße', 'Target size'], min: 10, max: 80, step: 1, f: v => v.toFixed(0) + ' px' },
        { n: ['Tempo', 'Speed'], min: 40, max: 700, step: 10, f: v => v.toFixed(0) },
        { n: ['Sprunghaftigkeit', 'Jumpiness'], min: 0, max: 100, step: 5, f: v => v.toFixed(0) + ' %' },
        { n: ['Rundenzeit', 'Round time'], min: 10, max: 90, step: 5, f: v => v.toFixed(0) + ' s' }],
      presets: [[46, 150, 10, 30], [34, 230, 30, 30], [27, 300, 45, 30], [20, 380, 65, 30]]
    });
  }
  fmt(s) { return num(s, 1) + ' %'; }
  begin() { this.tx = FW / 2; this.ty = FH / 2; this.dir = this.rnd(0, Math.PI * 2); this.turn = 0; this.on = 0; this.streak = 0; this.best = 0; this.glow = 0; this.trail = []; this.inside = false; this.toneP = -1; this.toneT = -1; }
  step(dt) {
    this.time += dt;
    if (this.time >= this.V[3]) { this.end(); return; }
    const V = this.V, jit = V[2] / 100, r = V[0];
    this.turn = clamp(this.turn + this.rnd(-1, 1) * dt * (3 + jit * 30), -(0.6 + jit * 5), 0.6 + jit * 5);
    this.dir += this.turn * dt;
    if (this.rng() < jit * jit * dt * 2.5) this.dir += this.rnd(-2.2, 2.2);
    const sp = V[1] * (0.8 + 0.2 * Math.sin(this.time * 1.7));
    this.tx += Math.cos(this.dir) * sp * dt; this.ty += Math.sin(this.dir) * sp * dt;
    if (this.tx < r) { this.tx = r; this.dir = Math.PI - this.dir; }
    if (this.tx > FW - r) { this.tx = FW - r; this.dir = Math.PI - this.dir; }
    if (this.ty < r) { this.ty = r; this.dir = -this.dir; }
    if (this.ty > FH - r) { this.ty = FH - r; this.dir = -this.dir; }
    this.trail.push([this.tx, this.ty]); if (this.trail.length > 24) this.trail.shift();
    this.inside = dist2(this.mouse.x, this.mouse.y, this.tx, this.ty) <= r * r;
    this.glow = damp(this.glow, this.inside ? 1 : 0, 18, dt);
    if (this.inside) { this.on += dt; this.streak += dt; this.best = Math.max(this.best, this.streak); } else this.streak = 0;
    const pct = Math.round(this.on / this.time * 100);
    if (this.time > 0.3 && pct !== this.toneP && this.time - this.toneT > 0.045) { this.toneP = pct; this.toneT = this.time; Sfx.level(pct); }
  }
  end() {
    const pct = this.on / Math.max(0.001, this.time) * 100;
    this.lines = [L('Zeit auf dem Ziel: ', 'Time on target: ') + num(this.on, 1) + ' s / ' + Math.round(this.time) + ' s', L('Längste Serie: ', 'Longest streak: ') + num(this.best, 1) + ' s'];
    Sfx.done();
    this.finish(pct);
  }
  render(now, T) {
    if (this.state === 'ready') return;
    this.bigNumber(Math.round(this.on / Math.max(0.001, this.time) * 100) + '%');
    this.timeBar(1 - this.time / this.V[3]);
    const r = this.V[0], gl = this.state === 'play' ? this.glow : 0;
    this.trail.forEach((p, i) => circle(rgba(this.accent, i * 0.008), p[0], p[1], r * 0.5));
    circle(rgba(this.accent, 0.18 * gl), this.tx, this.ty, r + 12 + 3 * Math.sin(T * 12));
    circle(rgba(this.accent, 0.2 + 0.8 * gl), this.tx, this.ty, r);
    ring(rgba(this.accent), this.tx, this.ty, r, 3);
    circle('#fff', this.tx, this.ty, 3);
    if (this.state === 'play') this.hud(L('Serie ', 'Streak ') + num(this.streak, 1) + ' s');
  }
  preview(w, h, t) {
    const x = w / 2 + Math.sin(t * 1.3) * w * 0.32, y = h / 2 + Math.sin(t * 2.1) * h * 0.28;
    circle(rgba(this.accent, 0.2), x, y, 22); ring(rgba(this.accent), x, y, 22, 3);
    circle('#000', w / 2 + Math.sin((t - 0.15) * 1.3) * w * 0.32, h / 2 + Math.sin((t - 0.15) * 2.1) * h * 0.28, 5);
  }
}

// ================================================================== COLLECT
class Collect extends Game {
  constructor() {
    super({
      id: 'collect', name: 'Collect', accent: [255, 160, 20],
      tag: ['Sammle Orbs, weiche den Punkten aus', 'Grab orbs, dodge the dots'],
      desc: ['Jeder Orb, den du einsammelst, bringt einen neuen Gegner ins Spiel. Wie weit kommst du?', 'Every orb you grab spawns another enemy. How far can you get?'],
      overTitle: ['Erwischt!', 'Caught!'],
      sliders: [
        { n: ['Gegnergröße', 'Enemy size'], min: 5, max: 40, step: 1, f: v => v.toFixed(0) + ' px' },
        { n: ['Gegner-Tempo', 'Enemy speed'], min: 40, max: 600, step: 10, f: v => v.toFixed(0) },
        { n: ['Start-Gegner', 'Start enemies'], min: 0, max: 15, step: 1, f: v => v.toFixed(0) },
        { n: ['Orb-Größe', 'Orb size'], min: 6, max: 40, step: 1, f: v => v.toFixed(0) + ' px' },
        { n: ['Deine Größe', 'Your size'], min: 3, max: 25, step: 1, f: v => v.toFixed(0) + ' px' }],
      presets: [[10, 130, 1, 22, 7], [12, 180, 2, 18, 8], [13, 235, 3, 15, 8], [14, 290, 4, 12, 8]]
    });
  }
  get playerR() { return this.V[4]; }
  fmt(s) { return s.toFixed(0) + ' Orbs'; }
  begin() { this.ens = []; this.got = 0; for (let i = 0; i < this.V[2]; i++) this.addEnemy(); this.placeOrb(); }
  addEnemy() {
    const r = this.V[0], e = { r, age: 0, col: gray(125 + Math.floor(Math.random() * 45)) };
    for (let k = 0; k < 60; k++) {
      e.x = this.rnd(r + 5, FW - r - 5); e.y = this.rnd(r + 5, FH - r - 5);
      if (dist2(e.x, e.y, this.mouse.x, this.mouse.y) > 260 * 260) break;
    }
    const a = this.rnd(0, Math.PI * 2), s = this.V[1] * (1 + this.got * 0.012) * this.rnd(0.85, 1.15);
    e.vx = Math.cos(a) * s; e.vy = Math.sin(a) * s;
    this.ens.push(e);
  }
  placeOrb() {
    const r = this.V[3];
    for (let k = 0; k < 80; k++) {
      this.ox = this.rnd(r + 20, FW - r - 20); this.oy = this.rnd(r + 20, FH - r - 20);
      let ok = dist2(this.ox, this.oy, this.mouse.x, this.mouse.y) > 180 * 180;
      for (const e of this.ens) if (dist2(this.ox, this.oy, e.x, e.y) < (e.r + r + 30) * (e.r + r + 30)) ok = false;
      if (ok) break;
    }
    this.orbAge = 0;
  }
  step(dt) {
    if (!this.dying) this.time += dt;
    this.orbAge += dt;
    const pr = this.V[4], m = this.mouse;
    for (const e of this.ens) {
      e.age += dt; e.x += e.vx * dt; e.y += e.vy * dt;
      if (e.x < e.r) { e.x = e.r; e.vx = Math.abs(e.vx); }
      if (e.x > FW - e.r) { e.x = FW - e.r; e.vx = -Math.abs(e.vx); }
      if (e.y < e.r) { e.y = e.r; e.vy = Math.abs(e.vy); }
      if (e.y > FH - e.r) { e.y = FH - e.r; e.vy = -Math.abs(e.vy); }
      if (!this.dying && e.age >= 0.9 && dist2(e.x, e.y, m.x, m.y) < (e.r + pr) * (e.r + pr)) {
        this.burst(m.x, m.y, '#000', 36, 330);
        this.lines = [L('Gegner im Feld: ', 'Enemies on field: ') + this.ens.length, L('Zeit: ', 'Time: ') + num(this.time, 1) + ' s'];
        Sfx.fail();
        this.die(this.got);
        return;
      }
    }
    if (this.dying) return;
    const orr = this.V[3] + pr;
    if (dist2(this.ox, this.oy, m.x, m.y) < orr * orr) {
      this.got++;
      this.burst(this.ox, this.oy, rgba(this.accent), 22, 280);
      this.floatText(this.ox, this.oy - this.V[3] - 8, '+1', rgba(this.accent));
      Sfx.hit(this.got);
      this.addEnemy(); this.placeOrb();
    }
  }
  orb(x, y, r, appear, T) {
    circle(rgba(this.accent, 0.16), x, y, (r + 11 + 4 * Math.sin(T * 6)) * appear);
    circle(rgba(this.accent), x, y, r * appear);
    circle('rgba(255,255,255,0.85)', x - r * 0.25, y - r * 0.25, r * 0.3 * appear);
  }
  render(now, T) {
    if (this.state === 'ready') return;
    this.bigNumber(String(this.got));
    this.hud(L('Gegner ', 'Enemies ') + this.ens.length);
    this.orb(this.ox, this.oy, this.V[3], easeOut(this.orbAge / 0.25), T);
    for (const e of this.ens) {
      if (e.age < 0.9) {
        const k = e.age / 0.9, blink = 0.5 + 0.5 * Math.sin(e.age * 30);
        ctx.globalAlpha = k; ring(e.col, e.x, e.y, e.r * (1.8 - 0.8 * k), 2);
        ctx.globalAlpha = 0.15 + 0.35 * blink * k; circle(e.col, e.x, e.y, e.r);
        ctx.globalAlpha = 1;
      } else circle(e.col, e.x, e.y, e.r);
    }
  }
  preview(w, h, t) {
    const tri = (x, len) => { const m = x % (2 * len); return m < len ? m : 2 * len - m; };
    this.orb(w * 0.7, h * 0.4, 13, 1, t);
    for (let i = 0; i < 4; i++) circle(gray(150), 10 + tri(t * (60 + i * 17) + i * 90, w - 20), 10 + tri(t * (45 + i * 23) + i * 60, h - 20), 9);
    circle('#000', w * 0.45 + Math.cos(t * 1.6) * 50, h * 0.55 + Math.sin(t * 1.6) * 30, 6);
  }
}

// ================================================================== TILT (3D-Plattform)
// Eine schwebende Holzplattform. Die Maus kippt sie (links/rechts = drehen, vor/zurück = kippen).
// Halte die Kugel oben, während Kisten, Fässer und Tiere landen, herumlaufen, rutschen und runterfallen.
// Steuerung: die Maus bewegt einen unsichtbaren "Hebel" (-1 … 1). Kleine Ausschläge kippen fein, grosse stark.
const GRAV = 9.81, TILT_K = 140, TILT_D = 22, TILT_C = 5.6, BALL_R = 0.11, PLAT_T = 0.12;
const CAM_E = 0.6, CAM_D = 4.7, CAM_F = 1180, CAM_X = FW / 2, CAM_Y = FH * 0.47;
const cE = Math.cos(CAM_E), sE = Math.sin(CAM_E), CAMP = [0, CAM_D * sE, -CAM_D * cE];   // CAMP = Kamera-Position
const TILT_TYPES = {
  crate:    { m: 2.0, r: 0.15, mu: 0.22, w: 0, slick: true },
  barrel:   { m: 3.0, r: 0.14, mu: 0.13, w: 0, slick: true },
  sheep:    { m: 4.0, r: 0.17, mu: 0.34, w: 0.22, snd: 'sheep',    say: ['Mäh!', 'Baa!'], panic: true },
  pig:      { m: 5.0, r: 0.18, mu: 0.36, w: 0.16, snd: 'pig',      say: ['Oink!', 'Oink!'], panic: true },
  penguin:  { m: 2.5, r: 0.13, mu: 0.12, w: 0.2,                say: ['Wiii!', 'Wheee!'] },
  duck:     { m: 1.2, r: 0.1,  mu: 0.3,  w: 0.25,                say: ['Quak!', 'Quack!'], panic: true },
  bird:     { m: 0.8, r: 0.1,  mu: 0.45, w: 0,                    say: ['Piep!', 'Tweet!'] },
  elephant: { m: 12,  r: 0.3,  mu: 0.4,  w: 0.1,                say: ['Törööö!', 'Toot!'], panic: true }
};
const OBJ_H = { crate: 0.285, barrel: 0.32, sheep: 0.31, pig: 0.27, penguin: 0.3, duck: 0.19, bird: 0.14, elephant: 0.52 };   // Höhe in m
const shade = (c, k) => `rgb(${Math.round(clamp(c[0] * k, 0, 255))},${Math.round(clamp(c[1] * k, 0, 255))},${Math.round(clamp(c[2] * k, 0, 255))})`;
function rotM(x, y, z, a) {   // Drehmatrix um die Achse (x, y, z)
  const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}
function mulM(A, B) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
  return o;
}
function poly(pts, col, stroke, lw) {
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  if (col) { ctx.fillStyle = col; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
}
const area2 = p => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a; };
class Tilt extends Game {
  constructor() {
    super({
      id: 'tilt', name: 'Tilt', accent: [20, 184, 166], hideDot: true, lock: true, scene: true,
      tag: ['Halte die Kugel auf der Plattform', 'Keep the ball on the platform'],
      desc: ['Kipp die schwebende 3D-Plattform mit der Maus. Kisten und Tiere landen darauf und bringen alles aus dem Gleichgewicht!', 'Tilt the floating 3D platform with your mouse. Crates and animals land on it and throw everything off balance!'],
      overTitle: ['Runtergefallen!', 'It fell off!'],
      sliders: [
        { n: ['Ballgewicht', 'Ball weight'], min: 0.5, max: 6, step: 0.1, f: v => num(v, 1) + ' kg' },
        { n: ['Plattformgröße', 'Platform size'], min: 1.2, max: 3.2, step: 0.1, f: v => num(v, 1) + ' m' },
        { n: ['Objekte pro Minute', 'Objects per minute'], min: 0, max: 40, step: 1, f: v => v.toFixed(0) },
        { n: ['Objektgewicht', 'Object weight'], min: 0.3, max: 3, step: 0.1, f: v => num(v, 1) + '×' },
        { n: ['Wind', 'Wind'], min: 0, max: 100, step: 5, f: v => v.toFixed(0) + ' %' },
        { n: ['Max. Objekte gleichzeitig', 'Max objects at once'], min: 1, max: 25, step: 1, f: v => v.toFixed(0) },
        { n: ['Reibung Kisten & Fässer', 'Crate & barrel friction'], min: 0.2, max: 2, step: 0.1, f: v => Math.round(v * 100) + ' %' },
        { n: ['Max. Neigung', 'Max tilt'], min: 10, max: 40, step: 1, f: v => v.toFixed(0) + '°' },
        { n: ['Kugel stösst an', 'Ball collides'], min: 0, max: 1, step: 1, f: v => v >= 0.5 ? L('An', 'On') : L('Aus', 'Off') }],
      presets: [[2.0, 2.6, 8, 0.7, 0, 5, 1, 25, 0], [2.0, 2.2, 14, 1.0, 15, 8, 1, 25, 0], [1.5, 1.9, 20, 1.25, 30, 10, 1, 25, 0], [1.3, 1.7, 26, 1.45, 45, 12, 1, 25, 0]]
    });
    this.sens = Store.get('tilt.sens', 1);
    this.begin();
  }
  fmt(s) { return num(s, 1) + ' s'; }
  get P() { return this.V[1] / 2; }
  begin() {
    this.rr = 0; this.rp = 0; this.wr = 0; this.wp = 0; this.tr = 0; this.tp = 0; this.sx = 0; this.sy = 0; this.recT = 0;
    this.ball = { u: 0, v: 0, vu: 0, vv: 0, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], off: false };
    this.objs = []; this.stars = []; this.next = 2.2; this.starT = 6; this.gust = null; this.gustT = 5; this.streaks = [];
    this.landed = 0; this.fell = 0; this.maxKg = 0; this.edge = 0; this.bonus = 0; this.starN = 0; this.bob = 0; this.cap = 2; this.voiceAt = 3; this.m0 = null;
    this.prep(0, 0);
  }
  // Mausbewegung (bei gesperrtem Mauszeiger) verschiebt den Hebel
  input(dx, dy) {
    if (this.time < 0.12 || Math.abs(dx) > 250 || Math.abs(dy) > 250) return;   // Sprung beim Sperren des Zeigers ignorieren
    const k = 0.0026 * this.sens;
    this.sx = clamp(this.sx + dx * k, -1, 1); this.sy = clamp(this.sy - dy * k, -1, 1);
  }
  get maxT() { return this.V[7] * Math.PI / 180; }   // grösste Neigung durch den Hebel (rad)
  stick(s) { return Math.sign(s) * Math.pow(Math.abs(s), 1.35) * this.maxT; }   // Hebel -> Neigung (fein in der Mitte)
  recenter() { this.recT = 0.25; }
  prep(r, p) {
    const cr = this.cr = Math.cos(r), sr = this.sr = Math.sin(r), cp = this.cp = Math.cos(p), sp = this.sp = Math.sin(p);
    this.PM = [cr, sr, 0, -sr * cp, cr * cp, -sp, -sr * sp, cr * sp, cp];   // Plattform-Richtungen -> Welt
  }
  // Plattform-Koordinaten (u = rechts, h = hoch, v = nach hinten) -> Welt
  l2w(u, h, v) {
    const x = u * this.cr + h * this.sr, y1 = -u * this.sr + h * this.cr;
    return [x, y1 * this.cp - v * this.sp + this.bob, y1 * this.sp + v * this.cp];
  }
  dir(u, h, v) { const p = this.l2w(u, h, v); p[1] -= this.bob; return p; }
  // Welt -> Bildschirm (Spielfeld-Koordinaten), [x, y, Tiefe]
  w2s(p) {
    const ry = p[1] - CAM_D * sE, rz = p[2] + CAM_D * cE;
    const yc = ry * cE + rz * sE, zc = Math.max(0.3, -ry * sE + rz * cE);
    return [CAM_X + p[0] / zc * CAM_F, CAM_Y - yc / zc * CAM_F, zc];
  }
  ls(u, h, v) { return this.w2s(this.l2w(u, h, v)); }
  torques() {
    let tu = 0, tv = 0;
    if (!this.ball.off) { tu += this.V[0] * this.ball.u; tv += this.V[0] * this.ball.v; }
    for (const o of this.objs) if (o.st === 'on') { tu += o.m * o.u; tv += o.m * o.v; }
    return [tu, tv];
  }
  count() { let n = 0; for (const o of this.objs) if (o.st === 'on' || o.st === 'drop' || o.st === 'fly') n++; return n; }
  kgOn() { let k = 0; for (const o of this.objs) if (o.st === 'on') k += o.m; return k; }
  say(o, s, col) { o.say = { s, t: 1.3, col }; }
  // Tierstimme: nie zwei gleichzeitig, danach mindestens 4 s Pause (unregelmässig)
  voice(o) {
    if (!o.T.snd || this.time < this.voiceAt) return false;
    const R = Math.random;   // nicht this.rng: sonst wäre die Tages-Challenge mit und ohne Ton verschieden
    const d = Sfx.sample(o.T.snd, 0.75, 0.93 + R() * 0.15);
    if (!d) return false;
    this.voiceAt = this.time + d + 4 + R() * 2.5;
    this.say(o, tr(o.T.say));
    return true;
  }
  impact(m, vol) {   // Aufprall: darf sich überlagern
    const k = clamp(m / 8, 0.1, 1.5);
    if (!Sfx.sample('impact', vol * (0.35 + 0.45 * Math.min(k, 1)), 1.18 - 0.3 * Math.min(k, 1))) Sfx.thud(m);
  }

  spawn() {
    const R = () => this.rng(), P = this.P, t = this.time;
    const pool = [['crate', 3], ['barrel', 2], ['sheep', 3], ['penguin', 2.5], ['duck', 2]];
    if (t > 10) pool.push(['bird', 2]);
    if (t > 15) pool.push(['pig', 2]);
    if (t > 40) pool.push(['elephant', 0.6]);
    let sum = 0; for (const p of pool) sum += p[1];
    let x = R() * sum, type = pool[0][0];
    for (const p of pool) { x -= p[1]; if (x <= 0) { type = p[0]; break; } }
    const T = TILT_TYPES[type];
    // freien Platz suchen, damit nichts ineinander landet
    let u = 0, v = 0, best = -1e9;
    for (let i = 0; i < 14; i++) {
      const cu = (R() * 2 - 1) * P * 0.72, cv = (R() * 2 - 1) * P * 0.72;
      let free = 1e9;
      for (const q of this.objs) if (q.st === 'on' || q.st === 'drop' || q.st === 'fly') free = Math.min(free, Math.hypot(q.u - cu, q.v - cv) - q.r - T.r);
      if (free > best) { best = free; u = cu; v = cv; }
      if (free > 0.05) break;
    }
    const o = { t: type, T, m: T.m * this.V[3] * (1 + 0.25 * Math.min(this.heat || 0, 3)), r: T.r, yaw: R() * Math.PI * 2, lean: 0, wad: 0, lift: 0, u, v, vu: 0, vv: 0, h: 4.5, vh: 0, st: 'drop', face: R() < 0.5 ? -1 : 1, ph: R() * 10, sq: 0, wait: 1, tu: u, tv: v, age: 0, a: 1 };
    if (type === 'bird') { o.st = 'fly'; o.from = [(R() < 0.5 ? -1 : 1) * 4, 2.6, -1 + R() * 3]; o.k = 0; o.life = 3 + R() * 4; o.face = o.from[0] < 0 ? 1 : -1; o.yaw = o.face > 0 ? 0 : Math.PI; }
    this.objs.push(o);
  }
  land(o, kick) {
    o.st = 'on'; o.h = 0; o.sq = 1; this.landed++;
    this.wr += TILT_C * o.m * o.u * kick / 100; this.wp += TILT_C * o.m * o.v * kick / 100;   // Aufprall bringt die Plattform ins Wanken
    const s = this.ls(o.u, 0, o.v);
    this.floatText(s[0], s[1] - 56, '+' + num(o.m, 1) + ' kg', 'rgb(70,75,90)', 17);
    this.burst(s[0], s[1], 'rgb(205,190,165)', 8 + Math.round(o.m), 140);
    this.impact(o.m, 1); o.onT = this.time;
    if (o.T.say && !this.voice(o)) this.say(o, tr(o.T.say));
    if (o.t === 'elephant') App.shake(10);
  }
  dropOff(o) {   // von der Plattform runter: ab jetzt Weltphysik
    const p = this.l2w(o.u, o.h, o.v), vel = this.dir(o.vu, 0, o.vv);
    Object.assign(o, { st: 'fall', x: p[0], y: p[1], z: p[2], vx: vel[0], vy: vel[1], vz: vel[2], spin: (Math.random() - 0.5) * 8, M: this.PM.slice(), ax: [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5] });
    this.fell++;
    const s = this.w2s(p);
    this.floatText(s[0], s[1] - 40, '−' + num(o.m, 1) + ' kg', 'rgb(220,80,80)', 17);
    Sfx.whoosh(); this.voice(o);
  }

  step(dt) {
    const P = this.P, b = this.ball, A = App;
    this.bob = Math.sin(this.time * 1.7) * 0.025;
    if (!this.dying) {
      this.time += dt;
      if (!this.demo) {
        if (!A.locked && !A.touch) {   // ohne gesperrten Zeiger: Weg der Maus seit dem Start = Hebel (Start also immer gerade)
          if (!this.m0) this.m0 = { x: this.mouse.x, y: this.mouse.y };
          this.sx = clamp((this.mouse.x - this.m0.x) / (FW * 0.4), -1, 1);
          this.sy = clamp(-(this.mouse.y - this.m0.y) / (FH * 0.4), -1, 1);
        }
        const K = A.keys, kx = (K.arrowright || K.d ? 1 : 0) - (K.arrowleft || K.a ? 1 : 0), ky = (K.arrowup || K.w ? 1 : 0) - (K.arrowdown || K.s ? 1 : 0);
        if (kx || ky) { this.sx = clamp(this.sx + kx * 1.5 * dt * this.sens, -1, 1); this.sy = clamp(this.sy + ky * 1.5 * dt * this.sens, -1, 1); }
        if (this.recT > 0) { this.recT -= dt; this.sx = damp(this.sx, 0, 28, dt); this.sy = damp(this.sy, 0, 28, dt); }
        this.tr = this.stick(this.sx); this.tp = this.stick(this.sy);
      }
    }
    // Plattform: folgt dem Hebel schnell; alle Gewichte ziehen sie zusätzlich auf ihre Seite
    const [tu, tv] = this.torques();
    this.wr += (TILT_K * (this.tr - this.rr) - TILT_D * this.wr + TILT_C * tu) * dt;
    this.wp += (TILT_K * (this.tp - this.rp) - TILT_D * this.wp + TILT_C * tv) * dt;
    this.rr += this.wr * dt; this.rp += this.wp * dt;
    const lim = this.maxT + 0.17;   // Gewichte können etwas weiter kippen als der Hebel
    if (Math.abs(this.rr) > lim) { this.rr = clamp(this.rr, -lim, lim); this.wr = 0; }
    if (Math.abs(this.rp) > lim) { this.rp = clamp(this.rp, -lim, lim); this.wp = 0; }
    this.prep(this.rr, this.rp);
    const gu = GRAV * this.sr * this.cp, gv = GRAV * this.sp;   // Hangabtrieb entlang der Plattform

    // Wind
    let wu = 0, wv = 0;
    if (this.V[4] > 0 && !this.dying) {
      this.gustT -= dt;
      if (!this.gust && this.gustT <= 0) {
        const a = this.rnd(0, Math.PI * 2), s = this.V[4] / 100 * this.rnd(1.2, 2.6) * (1 + 0.4 * Math.min(this.heat, 2)), d = this.rnd(1, 2.2);
        this.gust = { u: Math.cos(a) * s, v: Math.sin(a) * s, t: d, max: d };
        this.gustT = this.rnd(3, 7) * (1.4 - this.V[4] / 100);
      }
      if (this.gust) {
        const g = this.gust, k = Math.sin(Math.PI * clamp(1 - g.t / g.max, 0, 1));
        wu = g.u * k; wv = g.v * k; g.t -= dt; if (g.t <= 0) this.gust = null;
        if (Math.random() < dt * 40) this.streaks.push({ x: Math.random() * FW, y: Math.random() * FH, l: 1 });
      }
    }
    for (const s of this.streaks) { s.x += wu * 220 * dt; s.y -= wv * 220 * dt; s.l -= dt * 1.6; }
    this.streaks = this.streaks.filter(s => s.l > 0);
    this.wind = [wu, wv];

    // Kugel
    if (!b.off) {
      const wk = 2 / Math.max(0.5, this.V[0]);
      b.vu += (gu * 5 / 7 + wu * wk) * dt; b.vv += (gv * 5 / 7 + wv * wk) * dt;
      const fr = 1 - 0.45 * dt; b.vu *= fr; b.vv *= fr;
      const du = b.vu * dt, dv = b.vv * dt, d = Math.hypot(du, dv);
      b.u += du; b.v += dv;
      if (d > 1e-6) b.rot = mulM(rotM(dv, 0, -du, d / BALL_R), b.rot);
      this.edge = clamp(1 - (P - Math.max(Math.abs(b.u), Math.abs(b.v))) / 0.35, 0, 1);
      if (Math.abs(b.u) > P || Math.abs(b.v) > P) {
        const p = this.l2w(b.u, BALL_R, b.v), vel = this.dir(b.vu, 0, b.vv);
        Object.assign(b, { off: true, x: p[0], y: p[1], z: p[2], vx: vel[0], vy: vel[1], vz: vel[2] });
        if (!this.dying) {
          this.lines = [L('Gelandet: ', 'Landed: ') + this.landed + L('   ·   runtergefallen: ', '   ·   fell off: ') + this.fell + L('   ·   Sterne: ', '   ·   stars: ') + this.starN,
            L('Meiste Last: ', 'Heaviest load: ') + num(this.maxKg, 1) + ' kg' + (this.bonus ? L('   ·   Stern-Bonus: +', '   ·   star bonus: +') + this.bonus + ' s' : '')];
          Sfx.whoosh(); Sfx.fail();
          this.die(this.time + this.bonus);
        }
      }
    } else { b.vy -= GRAV * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; }

    // Sterne: drüberrollen = +2 Sekunden
    if (!this.dying) {
      this.starT -= dt;
      if (this.starT <= 0) { this.starT = this.rnd(6, 10); if (this.stars.length < 2) this.stars.push({ u: (this.rng() * 2 - 1) * P * 0.7, v: (this.rng() * 2 - 1) * P * 0.7, t: 0 }); }
      for (const st of this.stars) {
        st.t += dt;
        if (!b.off && Math.hypot(st.u - b.u, st.v - b.v) < 0.17) {
          st.got = true; this.bonus += 2; this.starN++;
          const s = this.ls(st.u, 0.2, st.v);
          this.burst(s[0], s[1], 'rgb(255,200,40)', 26, 300); this.floatText(s[0], s[1] - 30, '+2 s', 'rgb(230,160,10)', 24);
          Sfx.star();
        }
      }
      this.stars = this.stars.filter(st => !st.got && st.t < 8);
    }

    // Objekte. Es wird jede Sekunde ein wenig schwerer: mehr Objekte gleichzeitig, öfter, schwerer, stärkerer Wind.
    this.heat = this.time / 120;
    this.cap = Math.min(this.V[5], Math.max(2, Math.ceil(this.V[5] * (0.4 + 0.6 * Math.min(1, this.heat)))));
    if (!this.dying && this.V[2] > 0) {
      this.next -= dt;
      if (this.next <= 0) {
        if (this.count() < this.cap) this.spawn();
        this.next = 60 / this.V[2] * this.rnd(0.6, 1.4) / (1 + 0.6 * Math.min(this.heat, 2.5));
      }
    }
    if (!this.dying && this.time >= this.voiceAt && Math.random() < dt * 0.35) {
      const c = this.objs.filter(o => o.st === 'on' && o.T.snd && this.time - o.onT > 5);
      if (c.length) this.voice(c[Math.floor(Math.random() * c.length)]);
    }
    const slope = Math.hypot(gu, gv), coll = this.V[8] >= 0.5;
    for (const o of this.objs) {
      o.age += dt; o.ph += dt; o.sq = Math.max(0, o.sq - dt * 4);
      if (o.say) { o.say.t -= dt; if (o.say.t <= 0) o.say = null; }
      if (o.st === 'drop') { o.vh -= GRAV * 0.8 * dt; o.h += o.vh * dt; if (o.h <= 0) this.land(o, -o.vh); continue; }
      if (o.st === 'fly') { o.k = Math.min(1, o.k + dt / 1.4); if (o.k >= 1) this.land(o, 1); continue; }
      if (o.st === 'leave') { o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; o.vy += 1.5 * dt; continue; }
      if (o.st === 'fall') { if (!o.hit && o.y < -2.4) { o.hit = true; this.impact(o.m, 0.6); }   // schlägt unten auf
        o.vy -= GRAV * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; o.M = mulM(rotM(o.ax[0], o.ax[1], o.ax[2], o.spin * dt), o.M); continue; }
      const T = o.T;
      if (o.t === 'bird') {
        o.life -= dt;
        if (o.life <= 0) {   // fliegt weg: das Gewicht ist plötzlich weg
          const p = this.l2w(o.u, 0, o.v);
          const fx = this.dir(Math.cos(o.yaw), 0, Math.sin(o.yaw));
          Object.assign(o, { st: 'leave', x: p[0], y: p[1], z: p[2], vx: fx[0] * 2.5, vy: 1.2, vz: fx[2] * 2.5 + 0.5, M: this.PM.slice() });
          continue;
        }
      }
      if (T.w > 0) {
        let du = 0, dv = 0, sp = T.w;
        o.tired = Math.max(0, (o.tired || 0) - dt);
        if (T.panic && slope > T.mu * GRAV * 0.55 && o.tired <= 0) {   // läuft bergauf, wird aber nach ein paar Sekunden müde
          du = -gu / slope; dv = -gv / slope; sp = T.w * 1.7;
          if (!o.panic) this.say(o, '!', 'rgb(235,80,80)');
          o.panic = true; o.panicT = (o.panicT || 0) + dt;
          if (o.panicT > 2.5) { o.tired = 1.5 + this.rng() * 1.5; o.panicT = 0; }
        } else {
          o.panic = false;
          const dx = o.tu - o.u, dy = o.tv - o.v, d = Math.hypot(dx, dy);
          if (d < 0.05) { o.wait -= dt; if (o.wait <= 0) { o.tu = (this.rng() * 2 - 1) * P * 0.8; o.tv = (this.rng() * 2 - 1) * P * 0.8; o.wait = 0.5 + this.rng() * 1.8; } }
          else { du = dx / d; dv = dy / d; }
        }
        const grip = o.slide ? 1.5 : 6;   // beim Rutschen kaum Halt
        o.vu = damp(o.vu, du * sp, grip, dt); o.vv = damp(o.vv, dv * sp, grip, dt);
      }
      if (!T.w) {
        const mu = T.mu * (T.slick ? this.V[6] : 1), sp = Math.hypot(o.vu, o.vv);
        if (sp < 0.02 && slope < mu * GRAV) { o.vu = 0; o.vv = 0; o.slide = false; }   // haftet
        else {
          o.vu += gu * dt; o.vv += gv * dt; o.slide = true;
          const s2 = Math.hypot(o.vu, o.vv), fr = Math.min(s2, mu * 0.8 * GRAV * dt);   // Gleitreibung bremst
          if (s2 > 0) { o.vu -= o.vu / s2 * fr; o.vv -= o.vv / s2 * fr; }
        }
      } else if (slope > T.mu * GRAV) { const k = (slope - T.mu * GRAV * 0.8) / slope; o.vu += gu * k * dt; o.vv += gv * k * dt; o.slide = true; }
      else o.slide = false;
      if (o.m < 1.6 || o.t === 'penguin') { o.vu += wu * 0.6 * dt; o.vv += wv * 0.6 * dt; }
      o.u += o.vu * dt; o.v += o.vv * dt;
      // Tiere schauen dahin, wohin sie laufen; Pinguine rutschen auf dem Bauch; Enten und Pinguine watscheln
      const spd = Math.hypot(o.vu, o.vv);
      if (spd > 0.04 && (T.w > 0 || o.t === 'penguin')) { let d = Math.atan2(o.vv, o.vu) - o.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); o.yaw += d * (1 - Math.exp(-8 * dt)); }
      if (o.t === 'penguin') { o.lean = damp(o.lean, o.slide ? 1.35 : 0, 6, dt); o.lift = 0.085 * Math.sin(o.lean); }
      if (o.t === 'penguin' || o.t === 'duck') o.wad = spd > 0.04 && !o.slide ? Math.sin(o.ph * 12) * 0.14 : damp(o.wad, 0, 10, dt);
      if (Math.abs(o.u) > P || Math.abs(o.v) > P) this.dropOff(o);
    }
    // Zusammenstösse: Tiere und Objekte immer, die Kugel nur wenn eingeschaltet
    {
      const list = [];
      for (const o of this.objs) if (o.st === 'on') list.push({ ref: o, r: o.r, m: o.m });
      if (coll && !b.off) list.unshift({ ref: b, r: BALL_R, m: this.V[0] });
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const A1 = list[i], B1 = list[j], a = A1.ref, c = B1.ref;
        const dx = c.u - a.u, dy = c.v - a.v, d = Math.hypot(dx, dy), md = A1.r + B1.r;
        if (d >= md || d < 1e-6) continue;
        const nx = dx / d, ny = dy / d, ov = md - d, ta = B1.m / (A1.m + B1.m), tb = A1.m / (A1.m + B1.m);
        a.u -= nx * ov * ta * 0.8; a.v -= ny * ov * ta * 0.8; c.u += nx * ov * tb * 0.8; c.v += ny * ov * tb * 0.8;
        const rel = (c.vu - a.vu) * nx + (c.vv - a.vv) * ny;
        if (rel < 0) { const imp = -1.4 * rel / (1 / A1.m + 1 / B1.m); a.vu -= imp / A1.m * nx; a.vv -= imp / A1.m * ny; c.vu += imp / B1.m * nx; c.vv += imp / B1.m * ny; }
      }
    }
    this.objs = this.objs.filter(o => !((o.st === 'fall' && o.y < -8) || (o.st === 'leave' && (o.age > 30 || o.y > 6))));
    this.maxKg = Math.max(this.maxKg, this.kgOn());
  }

  // ---------------------------------------------------------------- Zeichnen
  render(now, T) {
    if (this.state === 'ready') { this.bob = Math.sin(T * 1.7) * 0.025; this.prep(Math.sin(T * 0.8) * 0.05, Math.sin(T * 0.6 + 1) * 0.04); }
    else this.prep(this.rr, this.rp);
    const P = this.P, b = this.ball, play = this.state !== 'ready';
    // weit unten ein weicher Schatten
    const gy = -2.6, gc = this.w2s([0, gy, 0]), gr = (this.w2s([P * 1.5, gy, 0])[0] - gc[0]) * (1 - this.bob * 2);
    const grd = ctx.createRadialGradient(gc[0], gc[1], 0, gc[0], gc[1], gr);
    grd.addColorStop(0, 'rgba(20,60,70,0.16)'); grd.addColorStop(1, 'rgba(20,60,70,0)');
    ctx.save(); ctx.translate(gc[0], gc[1]); ctx.scale(1, 0.3); ctx.translate(-gc[0], -gc[1]);
    ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(gc[0], gc[1], gr, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 3; i++) { const q = (T * 0.45 + i / 3) % 1; ctx.strokeStyle = rgba(this.accent, 0.3 * (1 - q) * q * 4 * 0.5); ctx.lineWidth = 3 / 0.3 * 0.5; ctx.beginPath(); ctx.arc(gc[0], gc[1], gr * (0.25 + 0.75 * q), 0, Math.PI * 2); ctx.stroke(); }   // Antigrav-Wellen
    ctx.restore();
    if (play) this.bigNumber(num(this.dying ? this.pending : this.time + this.bonus, 1));

    // Was hinter/unter der Plattform runterfällt, zuerst
    for (const o of this.objs) this.pose(o);
    const behind = it => it.y < -0.15 && it.z > -P * 0.9 && Math.abs(it.x) < P * 0.95;   // nur was wirklich unter/hinter der Plattform ist
    for (const o of this.objs) if (o.st === 'fall' && behind(o)) this.drawObj(o, T, 1);
    if (b.off && behind(b)) this.drawBall();

    this.topVis = this.facing(this.dir(0, 1, 0), this.l2w(0, 0, 0));   // sieht man die Oberseite?
    const under = !this.topVis;
    if (!under) this.drawPlatform(T);

    // Schatten auf der Plattform
    const shadow = (u, v, r, a) => {
      const pts = []; for (let i = 0; i < 14; i++) { const t = i / 14 * Math.PI * 2; pts.push(this.ls(u + Math.cos(t) * r, 0.002, v + Math.sin(t) * r * 0.85)); }
      poly(pts, `rgba(40,25,10,${a})`);
    };
    if (!under) for (const o of this.objs) {
      if (o.st === 'drop') shadow(o.u, o.v, o.r * (0.5 + 0.5 * (1 - o.h / 4.5)), 0.3 * (1 - o.h / 5));
      else if (o.st === 'on') shadow(o.u + 0.03, o.v + 0.03, o.r * 0.95, 0.2);
    }
    if (!under) for (const st of this.stars) shadow(st.u, st.v, 0.06, 0.15);
    if (!b.off && !under) shadow(b.u + 0.04, b.v + 0.05, BALL_R * 0.95, 0.3);

    // Alles auf der Plattform nach Tiefe sortiert; was vor der Kugel steht und sie verdeckt, wird durchsichtig
    const items = [];
    for (const o of this.objs) { if (o.st === 'fall' && behind(o)) continue; items.push([this.anchor(o)[2], o]); }
    for (const st of this.stars) items.push([this.ls(st.u, 0.2, st.v)[2], null, st]);
    const bc = b.off ? this.w2s([b.x, b.y, b.z]) : this.ls(b.u, BALL_R, b.v), br = BALL_R * CAM_F / bc[2];
    if (!b.off || !behind(b)) items.push([bc[2], 'ball']);
    items.sort((a, c) => c[0] - a[0]);
    const dtR = clamp(T - (this.lastT === undefined ? T : this.lastT), 0, 0.05); this.lastT = T;
    let ballDone = false, hidden = false;
    const free = it => it[1] === 'ball' ? b.off : it[1] && (it[1].st === 'fall' || it[1].st === 'leave');   // nicht (mehr) auf der Plattform
    for (const it of items) {
      if (under && free(it)) continue;
      if (it[1] === 'ball') { this.drawBall(); ballDone = true; continue; }
      if (it[2]) { this.drawStar(it[2], T); continue; }
      const o = it[1];
      let cover = false;   // nur durchsichtig, wenn es vor der Kugel steht und sie (fast) verdeckt
      if (ballDone && !b.off && o.st !== 'fall') {
        const q = this.sbox(o), hw = (q[2] - q[0]) / 2 + br * 0.6, hh = (q[3] - q[1]) / 2 + br * 0.6;   // Umriss ≈ Ellipse, etwas grösser ("fast verdeckt")
        cover = ((bc[0] - (q[0] + q[2]) / 2) / hw) ** 2 + ((bc[1] - (q[1] + q[3]) / 2) / hh) ** 2 < 1;
      }
      o.a = damp(o.a === undefined ? 1 : o.a, cover ? 0.35 : 1, 12, dtR);
      if (o.a < 0.9) hidden = true;
      this.drawObj(o, T, o.a);
    }
    if (under) {
      this.drawPlatform(T);   // Unterseite verdeckt alles darauf
      if (!b.off) {             // Kugel scheint durch (Röntgenblick)
        const ga = ctx.globalAlpha; ctx.globalAlpha = ga * 0.5; this.drawBall(); ctx.globalAlpha = ga;
        hidden = true;
      }
      for (const it of items) if (free(it)) { if (it[1] === 'ball') this.drawBall(); else this.drawObj(it[1], T, 1); }
    }
    if (hidden && !b.off) {   // Umriss der Kugel immer sichtbar
      ring('rgba(255,255,255,0.9)', bc[0], bc[1], br + 1.5, 2.5); ring(rgba(this.accent, 0.9), bc[0], bc[1], br + 3.5, 1.5);
    }
    // Sprechblasen
    for (const o of this.objs) if (o.say && (o.st === 'on' || o.st === 'fly')) this.drawSay(o);

    // Wind
    if (this.streaks.length) {
      ctx.lineCap = 'round'; ctx.lineWidth = 2;
      const [wu, wv] = this.wind || [0, 0], m = Math.hypot(wu, wv) || 1;
      for (const s of this.streaks) {
        ctx.strokeStyle = `rgba(120,150,180,${0.4 * s.l})`;
        ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - wu / m * 50, s.y + wv / m * 50); ctx.stroke();
      }
      ctx.lineCap = 'butt';
    }
    if (play && !this.demo) this.drawLevel();
    if (play) this.hud(L('Auf der Plattform: ', 'On the platform: ') + num(this.kgOn(), 1) + ' kg   ·   ' + this.count() + ' / ' + this.cap + (this.starN ? '   ·   ★ ' + this.starN : '') + (this.gust ? '   ·   WIND!' : ''));
  }
  drawPlatform(T) {
    const P = this.P, t = -PLAT_T;
    const C = [[-P, 0, -P], [P, 0, -P], [P, 0, P], [-P, 0, P], [-P, t, -P], [P, t, -P], [P, t, P], [-P, t, P]].map(c => this.ls(c[0], c[1], c[2]));
    const faces = [[[0, 4, 5, 1], [0, 0, -1]], [[2, 6, 5, 1], [1, 0, 0]], [[3, 7, 6, 2], [0, 0, 1]], [[0, 4, 7, 3], [-1, 0, 0]]];
    for (const [idx, n] of faces) {
      const pts = idx.map(i => C[i]);
      if (area2(pts) < 0) {
        poly(pts, shade([96, 66, 42], this.lit(n)), 'rgba(0,0,0,0.25)', 1);
        // leuchtender Streifen an der Kante (Hover-Technik)
        const m1 = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2], m2 = [(pts[3][0] + pts[2][0]) / 2, (pts[3][1] + pts[2][1]) / 2];
        ctx.strokeStyle = rgba(this.accent, 0.55 + 0.25 * Math.sin(T * 3)); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(m1[0], m1[1]); ctx.lineTo(m2[0], m2[1]); ctx.stroke();
      }
    }
    if (this.topVis === false) {   // Unterseite: Bretter mit drei Querbalken
      const bot = [4, 5, 6, 7].map(i => C[i]), kb = this.lit([0, -1, 0]);
      poly(bot, shade([150, 108, 70], kb), 'rgba(40,25,10,0.5)', 1.5);
      for (let i = 1; i < 7; i++) { const v = -P + 2 * P * i / 7, a1 = this.ls(-P, t, v), a2 = this.ls(P, t, v); ctx.strokeStyle = shade([96, 66, 40], kb); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a1[0], a1[1]); ctx.lineTo(a2[0], a2[1]); ctx.stroke(); }
      for (const u of [-P * 0.65, 0, P * 0.65]) poly([this.ls(u - 0.05, t - 0.002, -P), this.ls(u + 0.05, t - 0.002, -P), this.ls(u + 0.05, t - 0.002, P), this.ls(u - 0.05, t - 0.002, P)], shade([112, 78, 48], kb), 'rgba(40,25,10,0.45)', 1);
      if (this.edge > 0.01 && !this.ball.off) poly(bot, null, `rgba(255,70,85,${0.85 * this.edge})`, 3 + 4 * this.edge);
      return;
    }
    const topPts = [0, 1, 2, 3].map(i => C[i]), k = this.lit([0, 1, 0]);
    poly(topPts, shade([62, 68, 80], k));
    const n = 7, inset = 0.06, woods = [[216, 170, 114], [204, 156, 100], [224, 180, 124], [210, 162, 106]];
    for (let i = 0; i < n; i++) {
      const v1 = -P + inset + (2 * (P - inset)) * i / n, v2 = -P + inset + (2 * (P - inset)) * (i + 1) / n;
      const q = [this.ls(-P + inset, 0, v1), this.ls(P - inset, 0, v1), this.ls(P - inset, 0, v2), this.ls(-P + inset, 0, v2)];
      poly(q, shade(woods[i % 4], k), shade([118, 82, 50], k), 1);
      // Maserung
      ctx.strokeStyle = shade([170, 122, 76], k); ctx.globalAlpha *= 0.35; ctx.lineWidth = 1;
      for (const f of [0.3, 0.65]) {
        const vv = v1 + (v2 - v1) * f, a1 = this.ls(-P + inset + 0.1 + i * 0.07 % 0.3, 0, vv), a2 = this.ls(P - inset - 0.2, 0, vv);
        ctx.beginPath(); ctx.moveTo(a1[0], a1[1]); ctx.lineTo(a2[0], a2[1]); ctx.stroke();
      }
      ctx.globalAlpha /= 0.35;
      for (const u of [-P + 0.13, P - 0.13]) { const s = this.ls(u, 0, (v1 + v2) / 2); circle('rgba(70,50,30,0.55)', s[0], s[1], Math.max(1, 0.012 * CAM_F / s[2])); }
    }
    const ringPts = []; for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; ringPts.push(this.ls(Math.cos(a) * 0.16, 0.001, Math.sin(a) * 0.16)); }
    poly(ringPts, null, 'rgba(255,255,255,0.55)', 2);
    if (this.edge > 0.01 && !this.ball.off) poly(topPts, null, `rgba(255,70,85,${0.85 * this.edge})`, 3 + 4 * this.edge);
    else poly(topPts, null, 'rgba(40,44,52,0.6)', 1.5);
  }
  drawBall() {
    const b = this.ball, kg = this.V[0];
    const c = b.off ? this.w2s([b.x, b.y, b.z]) : this.ls(b.u, BALL_R, b.v), r = BALL_R * CAM_F / c[2];
    // Material je nach Gewicht: Gummi, Bowling, Stahl
    const mat = kg < 1.5 ? [[255, 170, 70], [225, 95, 20], [140, 50, 10]] : kg < 3.5 ? [[120, 150, 255], [45, 70, 190], [18, 26, 80]] : [[250, 252, 255], [150, 158, 172], [64, 70, 82]];
    const g = ctx.createRadialGradient(c[0] - r * 0.35, c[1] - r * 0.4, r * 0.1, c[0], c[1], r);
    g.addColorStop(0, rgba(mat[0])); g.addColorStop(0.55, rgba(mat[1])); g.addColorStop(1, rgba(mat[2]));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, Math.PI * 2); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = Math.max(1.2, r * 0.12); ctx.lineCap = 'round';
    const M = b.rot;
    for (const rg of [0, 1]) {
      let prev = null;
      for (let i = 0; i <= 32; i++) {
        const t = i / 32 * Math.PI * 2, q = rg ? [0, Math.cos(t), Math.sin(t)] : [Math.cos(t), 0, Math.sin(t)];
        const lu = M[0] * q[0] + M[1] * q[1] + M[2] * q[2], lh = M[3] * q[0] + M[4] * q[1] + M[5] * q[2], lv = M[6] * q[0] + M[7] * q[1] + M[8] * q[2];
        const w = b.off ? [lu, lh, lv] : this.dir(lu, lh, lv);
        const vis = w[1] * sE - w[2] * cE > 0;
        const s = [c[0] + w[0] * r, c[1] - (w[1] * cE + w[2] * sE) * r];
        if (vis && prev) { ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(s[0], s[1]); ctx.stroke(); }
        prev = vis ? s : null;
      }
    }
    ctx.restore();
    circle('rgba(255,255,255,0.75)', c[0] - r * 0.38, c[1] - r * 0.42, r * 0.22);
    ring('rgba(0,0,0,0.25)', c[0], c[1], r, 1);
  }
  drawStar(st, T) {
    const c = this.ls(st.u, 0.2 + Math.sin(T * 3 + st.u) * 0.03, st.v), s = 0.085 * CAM_F / c[2], blink = st.t > 6 && Math.sin(st.t * 20) > 0;
    if (blink) return;
    const g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], s * 2.2);
    g.addColorStop(0, 'rgba(255,220,90,0.45)'); g.addColorStop(1, 'rgba(255,220,90,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c[0], c[1], s * 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(c[0], c[1]); ctx.scale(Math.cos(T * 3), 1);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? s * 0.45 : s; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    ctx.closePath();
    const sg = ctx.createLinearGradient(0, -s, 0, s); sg.addColorStop(0, '#fff3a0'); sg.addColorStop(1, '#f5a400');
    ctx.fillStyle = sg; ctx.fill(); ctx.strokeStyle = '#c77d00'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
  }
  drawSay(o) {
    const a = this.anchor(o), s = CAM_F / a[2], y = a[1] - o.r * s * 2.4 - 14, al = Math.min(1, o.say.t / 0.3);
    font(12, 2); const w = ctx.measureText(o.say.s).width + 14;
    ctx.globalAlpha *= al;
    fillRR(o.say.col || '#fff', a[0] - w / 2, y - 11, w, 22, 11); strokeRR('rgba(0,0,0,0.2)', a[0] - w / 2, y - 11, w, 22, 11, 1);
    ctx.fillStyle = o.say.col || '#fff'; ctx.beginPath(); ctx.moveTo(a[0] - 4, y + 10); ctx.lineTo(a[0] + 4, y + 10); ctx.lineTo(a[0], y + 16); ctx.fill();
    text(o.say.s, 12, 2, o.say.col ? '#fff' : 'rgb(50,52,60)', a[0], y, 1);
    ctx.globalAlpha /= al || 1;
  }
  // ---------------------------------------------------------------- Objekte in 3D
  // Jedes Objekt hat ein eigenes Koordinatensystem: x = vorne (Blickrichtung), y = oben, z = seitlich.
  // pose() legt einmal pro Bild fest, wo es steht und wie es gedreht ist (mit der Plattform gekippt).
  pose(o) {
    let base, M;
    if (o.st === 'fall' || o.st === 'leave') { base = [o.x, o.y, o.z]; M = o.M; }
    else if (o.st === 'fly') { base = this.flyPos(o); M = this.PM; }
    else { base = this.l2w(o.u, o.h + (o.lift || 0), o.v); M = this.PM; }
    const p = o.P || (o.P = {});
    p.base = base; p.M = M; p.cy = Math.cos(o.yaw); p.sy = Math.sin(o.yaw);
    p.qy = 1 - 0.25 * (o.sq || 0); p.qx = 1 + 0.15 * (o.sq || 0);   // Landen: kurz platt gedrückt
    p.cl = Math.cos(o.lean || 0); p.sl = Math.sin(o.lean || 0); p.cw = Math.cos(o.wad || 0); p.sw = Math.sin(o.wad || 0);
  }
  flyPos(o) {
    const to = this.l2w(o.u, 0, o.v), k = easeOut(o.k), arc = Math.sin(o.k * Math.PI) * 1.2;
    return [o.from[0] + (to[0] - o.from[0]) * k, o.from[1] + (to[1] - o.from[1]) * k + arc, o.from[2] + (to[2] - o.from[2]) * k];
  }
  vec(o, x, y, z) {   // Richtung im Objekt -> Welt
    const P = o.P; x *= P.qx; z *= P.qx; y *= P.qy;
    const y1 = y * P.cw - z * P.sw, z1 = y * P.sw + z * P.cw;
    const x2 = x * P.cl + y1 * P.sl, y2 = -x * P.sl + y1 * P.cl;
    const u = x2 * P.cy - z1 * P.sy, v = x2 * P.sy + z1 * P.cy, M = P.M;
    return [M[0] * u + M[1] * y2 + M[2] * v, M[3] * u + M[4] * y2 + M[5] * v, M[6] * u + M[7] * y2 + M[8] * v];
  }
  pt(o, x, y, z) { const d = this.vec(o, x, y, z), b = o.P.base; return [b[0] + d[0], b[1] + d[1], b[2] + d[2]]; }
  ps(o, x, y, z) { return this.w2s(this.pt(o, x, y, z)); }
  anchor(o) { if (!o.P) this.pose(o); return this.w2s(o.P.base); }
  litW(n) {   // Helligkeit einer Fläche mit Welt-Normale n
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    return 0.58 + 0.42 * Math.max(0, (n[0] * -0.289 + n[1] * 0.825 + n[2] * -0.454) / l);
  }
  facing(n, p) { return n[0] * (CAMP[0] - p[0]) + n[1] * (CAMP[1] - p[1]) + n[2] * (CAMP[2] - p[2]) > 0; }
  lit(n) { return this.litW(this.dir(n[0], n[1], n[2])); }
  // Bildschirm-Rechteck um das Objekt (für "verdeckt es die Kugel?")
  sbox(o) {
    const r = o.r * 0.8, H = OBJ_H[o.t];
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const y of [0, H]) for (const x of [-r, r]) for (const z of [-r, r]) {
      const s = this.ps(o, x, y, z);
      if (s[0] < x0) x0 = s[0]; if (s[0] > x1) x1 = s[0]; if (s[1] < y0) y0 = s[1]; if (s[1] > y1) y1 = s[1];
    }
    return [x0, y0, x1, y1];
  }
  drawObj(o, T, alpha) {
    if (!o.P) this.pose(o);
    const ga = ctx.globalAlpha; ctx.globalAlpha = ga * alpha;
    if (o.t === 'crate') this.drawCrate(o);
    else if (o.t === 'barrel') this.drawBarrel(o);
    else this.drawAnimal(o, T);
    ctx.globalAlpha = ga;
  }
  drawCrate(o) {
    const a = o.r * 0.95, V = [[-a, 0, -a], [a, 0, -a], [a, 0, a], [-a, 0, a], [-a, 2 * a, -a], [a, 2 * a, -a], [a, 2 * a, a], [-a, 2 * a, a]].map(c => this.pt(o, c[0], c[1], c[2]));
    const S = V.map(p => this.w2s(p));
    const F = [[[0, 1, 5, 4], [0, 0, -1]], [[1, 2, 6, 5], [1, 0, 0]], [[2, 3, 7, 6], [0, 0, 1]], [[3, 0, 4, 7], [-1, 0, 0]], [[4, 5, 6, 7], [0, 1, 0]], [[0, 3, 2, 1], [0, -1, 0]]];
    for (const [idx, n] of F) {
      const w = this.vec(o, n[0], n[1], n[2]), c = this.pt(o, n[0] * a, a + n[1] * a, n[2] * a);
      if (!this.facing(w, c)) continue;
      const k = this.litW(w), p = idx.map(i => S[i]);
      const cx = (p[0][0] + p[1][0] + p[2][0] + p[3][0]) / 4, cy = (p[0][1] + p[1][1] + p[2][1] + p[3][1]) / 4;
      const inner = p.map(q => [q[0] + (cx - q[0]) * 0.2, q[1] + (cy - q[1]) * 0.2]);
      poly(p, shade([150, 98, 48], k), shade([84, 52, 22], 1), 1.5);          // Rahmen
      poly(inner, shade([208, 152, 86], k), shade([120, 78, 36], k), 1);      // Füllung
      ctx.strokeStyle = shade([150, 98, 48], k); ctx.lineWidth = Math.max(1.5, 0.018 * CAM_F / p[0][2]);   // Strebe
      ctx.beginPath(); ctx.moveTo(inner[0][0], inner[0][1]); ctx.lineTo(inner[2][0], inner[2][1]); ctx.stroke();
    }
  }
  drawBarrel(o) {
    const N = 14, R = 0.13, H = 0.32, hs = [0, 0.07, 0.15, 0.45, 0.55, 0.85, 0.93, 1];
    const rad = h => R * (0.86 + 0.16 * Math.sin(Math.PI * h));
    const ring = hs.map(h => { const r = rad(h), row = []; for (let k = 0; k < N; k++) { const a = k / N * Math.PI * 2; row.push(this.ps(o, Math.cos(a) * r, h * H, Math.sin(a) * r)); } return row; });
    for (let k = 0; k < N; k++) {
      const am = (k + 0.5) / N * Math.PI * 2, n = this.vec(o, Math.cos(am), 0, Math.sin(am));
      if (!this.facing(n, this.pt(o, Math.cos(am) * R, H / 2, Math.sin(am) * R))) continue;
      const lk = this.litW(n), k2 = (k + 1) % N;
      for (let j = 0; j < hs.length - 1; j++) {
        const hoop = j % 2 === 1, col = hoop ? shade([128, 134, 146], lk * 1.05) : shade(k % 2 ? [178, 114, 60] : [164, 102, 52], lk);
        poly([ring[j][k], ring[j][k2], ring[j + 1][k2], ring[j + 1][k]], col, col, 0.8);
      }
    }
    for (const [j, ny] of [[hs.length - 1, 1], [0, -1]]) {   // Deckel (unten nur beim Runterfallen sichtbar)
      const n = this.vec(o, 0, ny, 0);
      if (!this.facing(n, this.pt(o, 0, j ? H : 0, 0))) continue;
      const lk = this.litW(n);
      poly(ring[j], shade([200, 142, 86], lk), shade([110, 66, 30], 1), 1.5);
      const inner = []; for (let k = 0; k < N; k++) { const a = k / N * Math.PI * 2, r = rad(1) * 0.78; inner.push(this.ps(o, Math.cos(a) * r, j ? H : 0, Math.sin(a) * r)); }
      poly(inner, null, shade([140, 90, 46], lk), 1);
    }
  }
  // Tiere aus 3D-Körpern (Ellipsoide und Stäbe), nach Tiefe sortiert
  drawAnimal(o, T) {
    const parts = [], self = this;
    function E(c, ax, col, rz, rx, hl) {   // Ellipsoid: Mitte, Halbachsen, Farbe, Drehung um z / x
      let ex = [ax[0], 0, 0], ey = [0, ax[1], 0], ez = [0, 0, ax[2]];
      if (rz) { const C = Math.cos(rz), S = Math.sin(rz); ex = [ex[0] * C, ex[0] * S, 0]; ey = [-ey[1] * S, ey[1] * C, 0]; }
      if (rx) { const C = Math.cos(rx), S = Math.sin(rx); const f = v => [v[0], v[1] * C - v[2] * S, v[1] * S + v[2] * C]; ex = f(ex); ey = f(ey); ez = f(ez); }
      const s0 = self.ps(o, c[0], c[1], c[2]);
      let a = 0, b = 0, d = 0;
      for (const e of [ex, ey, ez]) {
        const s = self.ps(o, c[0] + e[0], c[1] + e[1], c[2] + e[2]), vx = s[0] - s0[0], vy = s[1] - s0[1];
        a += vx * vx; b += vx * vy; d += vy * vy;
      }
      const m = (a + d) / 2, q = Math.sqrt(((a - d) / 2) ** 2 + b * b);
      parts.push({ k: 0, x: s0[0], y: s0[1], d: s0[2], rx: Math.sqrt(m + q), ry: Math.sqrt(Math.max(0, m - q)), ang: 0.5 * Math.atan2(2 * b, a - d), col, hl });
    }
    function C(p1, p2, w, col) {   // Stab (Bein, Rüssel)
      const a = self.ps(o, p1[0], p1[1], p1[2]), b = self.ps(o, p2[0], p2[1], p2[2]);
      parts.push({ k: 1, a, b, d: (a[2] + b[2]) / 2, w: w * CAM_F / ((a[2] + b[2]) / 2), col });
    }
    function eyes(x, y, z, r) {
      for (const sd of [-1, 1]) { E([x, y, z * sd], [r, r, r], [255, 255, 255]); E([x + r * 0.6, y, z * sd * 1.05], [r * 0.45, r * 0.6, r * 0.6], [25, 25, 32], 0, 0, true); }
    }
    const walk = o.st === 'on' && Math.hypot(o.vu, o.vv) > 0.04, sw = walk ? Math.sin(o.ph * 14) * 0.03 : 0;
    const legs = (pts, top, w, col) => { for (const [x, z, d] of pts) C([x, top, z], [x + d * sw, 0.008, z], w, col); };
    const t = o.t;
    if (t === 'sheep') {
      const WO = [250, 248, 242], DK = [62, 62, 72];
      legs([[0.08, 0.05, 1], [0.08, -0.05, -1], [-0.08, 0.05, -1], [-0.08, -0.05, 1]], 0.12, 0.024, DK);
      E([0, 0.17, 0], [0.14, 0.085, 0.1], WO);
      for (const p of [[0.07, 0.215, 0.05], [0.07, 0.215, -0.05], [-0.02, 0.235, 0.045], [-0.02, 0.235, -0.045], [-0.1, 0.205, 0], [0, 0.17, 0.09], [0, 0.17, -0.09], [-0.1, 0.16, 0.065], [-0.1, 0.16, -0.065], [0.09, 0.155, 0.065], [0.09, 0.155, -0.065], [-0.13, 0.17, 0]]) E(p, [0.055, 0.05, 0.055], WO);
      E([0.17, 0.22, 0], [0.055, 0.045, 0.04], DK);
      E([0.15, 0.265, 0], [0.04, 0.025, 0.04], WO);
      for (const sd of [-1, 1]) E([0.14, 0.235, 0.05 * sd], [0.02, 0.008, 0.03], DK, 0, 0.4 * sd);
      eyes(0.205, 0.235, 0.024, 0.012);
      E([0.225, 0.205, 0], [0.008, 0.006, 0.012], [240, 160, 175]);
    } else if (t === 'pig') {
      const PK = [255, 184, 200], PD = [236, 136, 162];
      legs([[0.1, 0.055, 1], [0.1, -0.055, -1], [-0.1, 0.055, -1], [-0.1, -0.055, 1]], 0.09, 0.03, PD);
      E([0, 0.15, 0], [0.17, 0.09, 0.1], PK);
      E([-0.175, 0.18, 0], [0.02, 0.02, 0.02], PD);
      E([0.16, 0.185, 0], [0.065, 0.065, 0.065], PK);
      for (const sd of [-1, 1]) E([0.15, 0.25, 0.04 * sd], [0.02, 0.032, 0.014], PD, 0.5, 0.3 * sd);
      E([0.225, 0.175, 0], [0.018, 0.03, 0.035], PD);
      for (const sd of [-1, 1]) E([0.242, 0.177, 0.012 * sd], [0.004, 0.009, 0.006], [150, 70, 95]);
      eyes(0.208, 0.21, 0.03, 0.011);
    } else if (t === 'penguin') {
      const BK = [44, 52, 72], OR = [255, 160, 30];
      for (const sd of [-1, 1]) E([0.03 + (walk ? sd * sw : 0), 0.008, 0.035 * sd], [0.035, 0.008, 0.02], OR);
      E([0, 0.15, 0], [0.085, 0.15, 0.08], BK);
      E([0.035, 0.13, 0], [0.06, 0.12, 0.062], [250, 251, 253]);
      const fl = o.slide ? Math.sin(o.ph * 18) * 0.5 : 0;
      for (const sd of [-1, 1]) E([0, 0.15, 0.082 * sd], [0.03, 0.085, 0.012], BK, -0.25, (0.25 + fl) * sd);
      E([0.055, 0.205, 0], [0.03, 0.02, 0.05], [255, 214, 110]);
      eyes(0.07, 0.24, 0.028, 0.013);
      E([0.1, 0.222, 0], [0.035, 0.011, 0.016], OR);
    } else if (t === 'duck') {
      const YE = [255, 222, 60], YD = [240, 190, 20], OR = [255, 140, 30];
      for (const sd of [-1, 1]) E([0.02 + (walk ? sd * sw : 0), 0.006, 0.03 * sd], [0.03, 0.006, 0.02], OR);
      E([0, 0.065, 0], [0.09, 0.055, 0.065], YE);
      E([-0.085, 0.09, 0], [0.025, 0.015, 0.03], YD, 0.6);
      for (const sd of [-1, 1]) E([-0.01, 0.075, 0.06 * sd], [0.05, 0.03, 0.012], YD, 0.15);
      E([0.06, 0.14, 0], [0.045, 0.045, 0.045], YE);
      E([0.11, 0.132, 0], [0.032, 0.01, 0.022], OR);
      eyes(0.088, 0.152, 0.025, 0.01);
    } else if (t === 'bird') {
      const WH = [246, 248, 252], GR = [190, 198, 212], flying = o.st !== 'on', fl = flying ? Math.sin(o.ph * 22) * 0.9 : 0;
      if (!flying) for (const sd of [-1, 1]) C([0, 0.04, 0.012 * sd], [0.005, 0.004, 0.012 * sd], 0.006, [255, 170, 40]);
      E([-0.07, 0.08, 0], [0.03, 0.006, 0.02], GR, 0.2);
      E([0, 0.07, 0], [0.065, 0.042, 0.045], WH);
      for (const sd of [-1, 1]) E([-0.01, 0.085, 0.045 * sd], [0.05, 0.006, 0.04], GR, 0.1, (0.3 + fl) * sd);
      E([0.055, 0.105, 0], [0.032, 0.032, 0.032], WH);
      E([0.09, 0.1, 0], [0.02, 0.007, 0.008], [255, 176, 46]);
      eyes(0.075, 0.112, 0.02, 0.008);
    } else if (t === 'elephant') {
      const GY = [170, 179, 192], GD = [140, 149, 163];
      legs([[0.15, 0.09, 0.6], [0.15, -0.09, -0.6], [-0.15, 0.09, -0.6], [-0.15, -0.09, 0.6]], 0.24, 0.075, GD);
      C([-0.24, 0.33, 0], [-0.29, 0.2, 0], 0.012, GD);
      E([0, 0.3, 0], [0.25, 0.16, 0.16], GY);
      E([0.25, 0.36, 0], [0.12, 0.12, 0.12], GY);
      const ea = walk ? Math.sin(o.ph * 8) * 0.25 : 0;
      for (const sd of [-1, 1]) { E([0.2, 0.36, 0.115 * sd], [0.065, 0.105, 0.015], GD, 0, (0.15 + ea) * sd); E([0.205, 0.36, 0.125 * sd], [0.045, 0.075, 0.006], [240, 190, 200], 0, (0.15 + ea) * sd); }
      const tw = walk ? Math.sin(o.ph * 6) * 0.03 : 0;
      C([0.34, 0.33, 0], [0.4, 0.22, 0], 0.05, GY); C([0.4, 0.22, 0], [0.4 + tw, 0.1, 0], 0.04, GY);
      for (const sd of [-1, 1]) E([0.34, 0.27, 0.05 * sd], [0.04, 0.012, 0.012], [255, 250, 238], -0.6);
      eyes(0.33, 0.39, 0.06, 0.016);
    }
    parts.sort((p, q) => q.d - p.d);
    for (const p of parts) {
      if (p.k === 1) {
        ctx.lineCap = 'round';
        ctx.strokeStyle = shade(p.col, 0.6); ctx.lineWidth = p.w + 2; ctx.beginPath(); ctx.moveTo(p.a[0], p.a[1]); ctx.lineTo(p.b[0], p.b[1]); ctx.stroke();
        ctx.strokeStyle = shade(p.col, 1); ctx.lineWidth = p.w; ctx.stroke();
        ctx.lineCap = 'butt';
        continue;
      }
      if (p.rx < 0.4) continue;
      const R = Math.max(p.rx, p.ry), g = ctx.createRadialGradient(p.x - R * 0.35, p.y - R * 0.45, R * 0.08, p.x, p.y, R * 1.05);
      g.addColorStop(0, shade(p.col, 1.18)); g.addColorStop(0.6, shade(p.col, 0.95)); g.addColorStop(1, shade(p.col, 0.68));
      ctx.beginPath(); ctx.ellipse(p.x, p.y, p.rx, Math.max(0.3, p.ry), p.ang, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
      if (R > 5) { ctx.strokeStyle = shade(p.col, 0.6); ctx.lineWidth = 0.8; ctx.stroke(); }
      if (p.hl) circle('rgba(255,255,255,0.9)', p.x - p.rx * 0.3, p.y - p.ry * 0.35, Math.max(0.6, R * 0.35));
    }
  }
  drawLevel() {   // oben rechts: Ring = wohin du mit der Maus kippst, Punkt = echte Neigung der Plattform
    const x = FW - 62, y = 62, R = 36, mx = this.maxT * 1.15, sc = R * 0.85 / mx, m = Math.hypot(this.rr, this.rp) / mx;
    circle('rgba(255,255,255,0.88)', x, y, R + 4); ring('rgba(0,0,0,0.12)', x, y, R, 2); ring('rgba(0,0,0,0.08)', x, y, R * 0.5, 1);
    ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - R, y); ctx.lineTo(x + R, y); ctx.moveTo(x, y - R); ctx.lineTo(x, y + R); ctx.stroke();
    ring(rgba(this.accent, 0.9), x + clamp(this.tr * sc, -R, R), y - clamp(this.tp * sc, -R, R), 9, 2);
    const col = m < 0.35 ? 'rgb(46,190,110)' : m < 0.7 ? 'rgb(230,170,30)' : 'rgb(235,80,80)';
    circle(col, x + clamp(this.rr * sc, -R, R), y - clamp(this.rp * sc, -R, R), 6);
    text(L('NEIGUNG', 'TILT'), 10, 2, 'rgba(0,0,0,0.35)', x, y + R + 14, 1);
  }
  preview(w, h, t) { ctx.save(); ctx.scale(w / FW, h / FH); this.render(0, t); ctx.restore(); }
}

// ================================================================== Vorschau im Menü: echtes Gameplay, gespielt von einem Bot
const DEMO_V = { waves: [17, 210, 2.6, 12, 40], reflex: [5, 0.7, 1.7, 15], tracking: [58, 240, 30, 12], collect: [19, 180, 2, 26, 13], tilt: [2.0, 2.2, 26, 1.0, 10, 9, 1, 25, 0] };
const edgeRisk = (x, y) => Math.exp(-Math.min(x, FW - x, y, FH - y) / 30);
class Demo {
  constructor(G) {
    this.g = new G(); this.g.demo = true; this.clock = 0;
    this.g.finish = s => { this.g.score = s; this.g.state = 'over'; this.overT = 1.6; };
    this.cursor = this.g.id === 'reflex';
    DEMO = true; this.start(); DEMO = false;
  }
  start() {
    const g = this.g;
    g.diff = 1; g.V = DEMO_V[g.id].slice();
    this.m = { x: FW / 2, y: FH / 2 }; this.vx = this.vy = 0; this.clicks = []; this.cool = 0.5; this.tgt = null; this.ph = null; this.react = -1; this.mdx = 0; this.mdy = 0;
    this.life = 10 + Math.random() * 12;   // danach wird der Bot müde und macht Fehler, damit die Vorschau neu startet
    g.mouse = { x: this.m.x, y: this.m.y };
    g.startRun();
  }
  update(dt) {
    const g = this.g;
    DEMO = true;
    this.clock += dt * 1000;
    if (g.state === 'over') { this.overT -= dt; if (this.overT <= 0) this.start(); }
    else { this[g.id](dt); g.mouse.x = this.m.x; g.mouse.y = this.m.y; g.update(dt); }
    g.stepFx(dt);
    for (const c of this.clicks) c.t += dt;
    this.clicks = this.clicks.filter(c => c.t < 0.45);
    DEMO = false;
  }
  // weich zum Ziel bewegen, wie eine echte Hand
  steer(tx, ty, dt, maxSp, resp, smooth) {
    const dx = tx - this.m.x, dy = ty - this.m.y, d = Math.hypot(dx, dy) || 1, sp = Math.min(maxSp, d * resp);
    this.vx = damp(this.vx, dx / d * sp, smooth, dt); this.vy = damp(this.vy, dy / d * sp, smooth, dt);
    this.m.x = clamp(this.m.x + this.vx * dt, 0, FW); this.m.y = clamp(this.m.y + this.vy * dt, 0, FH);
  }
  click() { this.clicks.push({ x: this.m.x, y: this.m.y, t: 0 }); this.g.click({ x: this.m.x, y: this.m.y }, this.clock); }
  // sicherste Stelle in der Nähe suchen: Punkte werden ein Stück in die Zukunft vorausberechnet
  safest(list, pr, extra) {
    const m = this.m, V = 650;
    let bx = m.x, by = m.y, bs = Infinity;
    const cands = [[m.x, m.y]];
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; for (const R of [40, 90, 150]) cands.push([m.x + Math.cos(a) * R, m.y + Math.sin(a) * R]); }
    for (const c of cands) {
      const cx = clamp(c[0], pr, FW - pr), cy = clamp(c[1], pr, FH - pr), tc = Math.hypot(cx - m.x, cy - m.y) / V + 0.001;
      let s = extra(cx, cy);
      for (const d of list) {
        for (const tau of [0.08, 0.18, 0.32, 0.5]) {
          const f = Math.min(1, tau / tc), px = m.x + (cx - m.x) * f, py = m.y + (cy - m.y) * f;
          const dist = Math.hypot(px - d.x - d.vx * tau, py - d.y - d.vy * tau) - d.r - pr;
          s += Math.exp(-dist / 14) * (1.2 - tau);
        }
      }
      if (s < bs) { bs = s; bx = cx; by = cy; }
    }
    return [bx, by];
  }
  waves(dt) {
    const g = this.g, t = this.safest(g.dots, g.playerR + 4, (x, y) => (Math.hypot(x - FW / 2, y - FH / 2) / 400) ** 2 * 0.6 + edgeRisk(x, y));
    const tired = g.time > this.life;
    this.steer(t[0], t[1], dt, tired ? 25 : 750, 12, 18);
  }
  collect(dt) {
    const g = this.g, t = this.safest(g.ens, g.playerR + 6, (x, y) => Math.hypot(x - g.ox, y - g.oy) / 250 + edgeRisk(x, y) * 0.5);
    const tired = g.time > this.life + 4;
    this.steer(t[0], t[1], dt, tired ? 40 : 650, 10, 16);
  }
  reflex(dt) {
    const g = this.g;
    this.steer(FW / 2 + Math.sin(this.clock / 900) * 60, FH / 2 + 60 + Math.cos(this.clock / 1300) * 40, dt, 200, 2, 8);
    if (g.ph !== this.ph) { this.ph = g.ph; this.react = g.ph === 'decoy' && Math.random() < 0.15 ? 0.25 : g.ph === 'go' ? 0.17 + Math.random() * 0.12 : -1; }
    if (this.react > 0 && (g.ph !== 'go' || g.goShown)) { this.react -= dt; if (this.react <= 0) this.click(); }
  }
  tilt(dt) {
    const g = this.g, b = g.ball; if (b.off || g.dying) return;
    // Kugel zur Mitte steuern und das Gewicht der Objekte ausgleichen
    const awake = g.time < this.life;
    const du = -2.2 * b.u - 1.9 * b.vu, dv = -2.2 * b.v - 1.9 * b.vv;
    const [tu, tv] = g.torques();
    const wr = clamp(du / 7, -0.3, 0.3) - TILT_C * tu / TILT_K, wp = clamp(dv / 7, -0.3, 0.3) - TILT_C * tv / TILT_K;
    const otr = g.tr, otp = g.tp;
    if (awake) { g.tr = clamp(damp(g.tr, wr, 9, dt), -g.maxT, g.maxT); g.tp = clamp(damp(g.tp, wp, 9, dt), -g.maxT, g.maxT); }
    this.mdx = damp(this.mdx, clamp((g.tr - otr) / dt * 2, -1, 1), 10, dt); this.mdy = damp(this.mdy, clamp(-(g.tp - otp) / dt * 2, -1, 1), 10, dt);
  }
  tracking(dt) {
    const g = this.g, tr = g.trail, p = tr[Math.max(0, tr.length - 5)] || [g.tx, g.ty];
    this.steer(p[0] + Math.sin(this.clock / 300) * g.V[0] * 0.55, p[1] + Math.cos(this.clock / 410) * g.V[0] * 0.55, dt, 1400, 16, 24);
  }
  draw(w, h, T) { const k = w / FW; this.drawAt(k, 0, (h - FH * k) / 2, T, 1); }
  // k = Massstab, (ox, oy) = linke obere Ecke, cs = Grösse von Mauszeiger und Texten
  drawAt(k, ox, oy, T, cs) {
    const g = this.g, ga = ctx.globalAlpha, w = FW * k, h = FH * k;
    ctx.save(); ctx.translate(ox, oy); ctx.scale(k, k);
    DEMO = true; g.render(this.clock, T); g.drawFx(); DEMO = false;
    ctx.restore();
    const x = ox + this.m.x * k, y = oy + this.m.y * k, ac = g.id === 'reflex' ? '#fff' : rgba(g.accent);
    for (const c of this.clicks) {
      const q = c.t / 0.45, cx = ox + c.x * k, cy = oy + c.y * k;
      ctx.globalAlpha = ga * (1 - q); ring(ac, cx, cy, (4 + q * 20) * cs, 2.5 * cs);
      ctx.globalAlpha = ga * (1 - q) * 0.35; circle(ac, cx, cy, (4 + q * 12) * cs);
    }
    ctx.globalAlpha = ga;
    if (this.cursor) pointer(x, y, cs, this.clicks.some(c => c.t < 0.12));
    else if (g.id === 'tilt') mouseIcon(ox + w - 30 * cs, oy + h - 34 * cs, cs, this.mdx, this.mdy);
    else circle('#000', x, y, Math.max(3 * cs, g.playerR * k));
    if (g.state === 'over') {
      const a = clamp((1.6 - this.overT) / 0.2, 0, 1) * clamp(this.overT / 0.25, 0, 1);
      ctx.globalAlpha = ga * a;
      ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.fillRect(ox, oy, w, h);
      text(tr(g.overTitle || ['Fertig!', 'Done!']), 13 * cs, 2, 'rgb(140,140,146)', ox + w / 2, oy + h / 2 - 24 * cs, 1);
      text(g.fmt(g.score), 32 * cs, 2, rgba(g.accent), ox + w / 2, oy + h / 2 + 6 * cs, 1);
      ctx.globalAlpha = ga;
    }
  }
}

// ================================================================== Eintrag-Fenster (Name + Nachricht aus festen Listen)
const Modal = {
  el: document.getElementById('modal'), open: false, cb: null,
  $(id) { return document.getElementById(id); },
  fill(id, items, sel) {
    const el = this.$(id); el.innerHTML = '';
    items.forEach((t, i) => { const o = document.createElement('option'); o.value = i; o.textContent = t; el.appendChild(o); });
    el.value = sel;
  },
  pick() { return { n1: +this.$('mA').value, n2: +this.$('mB').value, nn: +this.$('mN').value }; },
  preview() { this.$('mPrev').textContent = nameOf(this.pick()); },
  roll() {
    const r = n => Math.floor(Math.random() * n);
    this.$('mA').value = r(NAME_A.length); this.$('mB').value = r(NAME_B.length); this.$('mN').value = 1 + r(99);
    this.preview();
  },
  show(g, kind, cb) {
    this.cb = cb; this.open = true;
    const ac = rgba(g.accent);
    this.el.style.setProperty('--ac', ac);
    const badge = this.$('mBadge');
    badge.textContent = kind === 'all' ? L('NEUER ALL-TIME-REKORD!', 'NEW ALL-TIME RECORD!') : L('NEUER TAGESREKORD!', 'NEW DAILY RECORD!');
    badge.style.background = kind === 'all' ? 'linear-gradient(90deg,#4f8cff,#b36bff)' : ac;
    this.$('mScore').textContent = g.fmt(g.score);
    this.$('mScore').style.color = ac;
    this.$('mSub').textContent = g.name + ' · Impossible · ' + (Board.remote ? L('Alle Spieler sehen deinen Eintrag.', 'Every player will see your entry.') : L('Wird auf diesem Gerät gespeichert.', 'Saved on this device.'));
    this.$('mNameL').textContent = L('DEIN NAME', 'YOUR NAME');
    this.$('mMsgL').textContent = L('NACHRICHT', 'MESSAGE');
    this.$('mNote').textContent = L('Name und Nachricht stammen aus festen Listen, damit niemand beleidigt werden kann.', 'Names and messages come from fixed lists so nobody can be insulted.');
    this.$('mOk').textContent = L('Eintragen', 'Submit');
    this.$('mSkip').textContent = L('Anonym eintragen', 'Stay anonymous');
    this.$('mDice').title = L('Zufälliger Name', 'Random name');
    const saved = Store.get('nameIds', null);
    this.fill('mA', NAME_A.map(tr), 0); this.fill('mB', NAME_B.map(tr), 0);
    this.fill('mN', ['–'].concat(Array.from({ length: 99 }, (_, i) => String(i + 1))), 0);
    this.fill('mMsg', MSGS.map(tr), Store.get('msgId', 1));
    if (saved && isIdx(saved.n1, NAME_A.length) && isIdx(saved.n2, NAME_B.length)) { this.$('mA').value = saved.n1; this.$('mB').value = saved.n2; this.$('mN').value = isIdx(saved.nn, 100) ? saved.nn : 0; this.preview(); }
    else this.roll();
    this.el.classList.add('show');
    setTimeout(() => this.$('mOk').focus(), 50);
  },
  submit() {
    const who = this.pick(), msg = +this.$('mMsg').value;
    Store.set('nameIds', who); Store.set('msgId', msg);
    this.close(who, msg);
  },
  close(who, msg) {
    this.el.classList.remove('show'); this.open = false;
    const cb = this.cb; this.cb = null;
    if (cb) cb(who, msg);
    cv.focus();
  },
  init() {
    this.$('mOk').onclick = () => this.submit();
    this.$('mSkip').onclick = () => this.close(null, 0);
    this.$('mDice').onclick = () => this.roll();
    this.$('mA').onchange = this.$('mB').onchange = this.$('mN').onchange = () => this.preview();
    this.el.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter' && e.target.tagName !== 'SELECT') { e.preventDefault(); this.submit(); }
      if (e.key === 'Escape') { e.preventDefault(); this.close(null, 0); }
    });
  }
};

// ================================================================== App: Menü, Layout, Eingabe, Spielschleife
const LW = 290, RW = 290;
// Archivierte Spiele: nur noch als Eintrag sichtbar
const ARCHIVE = [
  { name: 'Aim', icon: (x, y) => { circle('rgb(70,74,86)', x, y, 15); circle('rgb(24,26,33)', x, y, 10); circle('rgb(70,74,86)', x, y, 5); } },
  { name: 'Tunnels', icon: (x, y) => { for (const r of [16, 10, 5]) ring('rgb(70,74,86)', x, y, r, 2.5); } }
];
const sGap = g => g.sliders.length > 7 ? 39 : g.sliders.length > 6 ? 42 : g.sliders.length > 5 ? 48 : 56;   // Abstand der Regler im Menü
const App = {
  keys: {},
  games: [], cur: null, t: 0, dt: 0, now: 0,
  scale: 1, offX: 0, offY: 0, dpr: 1,
  field: { x: LW + 10, y: 0, w: FW, h: FH, s: 1 },
  mv: { x: -1, y: -1 }, hots: [], detached: false, locked: false, touch: false, compact: false, tp: null, tgt: null, toast: null, anims: {}, drag: null, screenA: 1,
  shakeAmt: 0, shakeX: 0, shakeY: 0, overCd: 0, cover: null,

  init() {
    this.games = [new Waves(), new Reflex(), new Tracker(), new Collect(), new Tilt()];
    this.demos = [Waves, Reflex, Tracker, Collect, Tilt].map(G => new Demo(G));
    this.bg = Array.from({ length: 34 }, () => ({ x: Math.random() * 3000, y: Math.random() * VH, v: 8 + Math.random() * 22, r: 2 + Math.random() * 9 }));
    Modal.init();
    window.addEventListener('resize', () => this.resize());
    this.touch = !!(window.matchMedia && matchMedia('(hover: none) and (pointer: coarse)').matches);   // erste Annahme, danach zählt der echte Finger/Maus
    this.resize();
    cv.addEventListener('pointermove', e => this.onMove(e));
    cv.addEventListener('pointerdown', e => this.onDown(e));
    window.addEventListener('pointerup', e => this.onUp(e));
    window.addEventListener('pointercancel', e => this.onUp(e));
    cv.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('keydown', e => { this.keys[e.key.toLowerCase()] = true; this.onKey(e); });
    window.addEventListener('keyup', e => { this.keys[e.key.toLowerCase()] = false; });
    window.addEventListener('blur', () => { this.keys = {}; });
    // Tilt sperrt den Mauszeiger (unsichtbar, nur Bewegung zählt). Wird die Sperre aufgehoben (z. B. ESC): Pause
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === cv;
      const g = this.cur;
      if (!this.locked && g && g.lock && this.playing) this.pause();
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(true); });
    window.addEventListener('blur', () => this.pause(true));
    for (const g of this.games) Board.fetch(g);
    requestAnimationFrame(t => this.frame(t));
  },

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = window.innerWidth, h = window.innerHeight;
    cv.width = Math.round(w * this.dpr); cv.height = Math.round(h * this.dpr);
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    this.scale = Math.min(w / VW, h / VH);
    this.offX = (w - VW * this.scale) / 2; this.offY = (h - VH * this.scale) / 2;
    this.compact = this.touch && this.scale < 0.75;
    const c = this.compact, ax = c ? 110 : LW + 10, ar = c ? VW - 110 : VW - RW - 10, ay = c ? 10 : 16, ab = c ? VH - 10 : VH - 16;
    const s = Math.min((ar - ax) / FW, (ab - ay) / FH);
    this.field = { x: ax + (ar - ax - FW * s) / 2, y: ay + (ab - ay - FH * s) / 2, w: FW * s, h: FH * s, s };
    if (this.rotate) this.pause();
  },
  setTouch(e) { const t = e.pointerType === 'touch' || e.pointerType === 'pen'; if (t !== this.touch) { this.touch = t; this.resize(); } },
  get rotate() { return this.touch && window.innerHeight > window.innerWidth; },   // Handy hochkant: Hinweis zum Drehen

  toVirtual(e) { return { x: (e.clientX - this.offX) / this.scale, y: (e.clientY - this.offY) / this.scale }; },
  inRect(p, r) { return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h; },
  toField(p) { const f = this.field; return { x: clamp((p.x - f.x) / f.s, 0, FW), y: clamp((p.y - f.y) / f.s, 0, FH) }; },
  get playing() { return this.cur && this.cur.state === 'play'; },

  anim(key, on, speed) { return this.animTo(key, on ? 1 : 0, speed); },
  animTo(key, target, speed) {
    let v = key in this.anims ? this.anims[key] : target;
    v = damp(v, target, speed, this.dt);
    this.anims[key] = v;
    return v;
  },
  shake(a) { if (DEMO) return; this.shakeAmt = Math.max(this.shakeAmt, a); },

  // ---------------------------------------------------------------- Eingabe
  onMove(e) {
    if (this.locked) { const g = this.cur; if (g && g.lock && this.playing && !g.paused && !g.dying) g.input(e.movementX || 0, e.movementY || 0); return; }
    this.setTouch(e);
    this.mv = this.toVirtual(e); if (this.drag) this.setSlider(this.mv);
    // Finger: relativ ziehen (der Finger verdeckt den Punkt nicht, Absetzen lässt ihn stehen)
    const tp = this.tp, g = this.cur;
    if (!tp || e.pointerId !== tp.id) return;
    const dx = e.clientX - tp.x, dy = e.clientY - tp.y;
    tp.x = e.clientX; tp.y = e.clientY;
    if (!g || !this.playing || g.paused || g.dying) return;
    if (g.lock) g.input(dx * 2.4, dy * 2.4);
    else { const m = this.tgt || g.mouse, k = 1.25 / (this.scale * this.field.s); this.tgt = { x: clamp(m.x + dx * k, 0, FW), y: clamp(m.y + dy * k, 0, FH) }; }
  },
  lock() { if (this.touch) return; try { const r = cv.requestPointerLock(); if (r && r.catch) r.catch(() => { }); } catch (e) { } },
  unlock() { if (document.pointerLockElement) try { document.exitPointerLock(); } catch (e) { } },
  onDown(e) {
    Sfx.resume();
    if (Modal.open) return;
    this.setTouch(e);
    if (this.rotate) return;
    const p = this.toVirtual(e);
    this.mv = p;
    const g = this.cur;
    const pad = this.touch ? 8 : 0, hit = h => p.x >= h.x - pad && p.x <= h.x + h.w + pad && p.y >= h.y - pad && p.y <= h.y + h.h + pad;
    for (let i = this.hots.length - 1; i >= 0; i--) { const h = this.hots[i]; if (h.top && hit(h)) { Sfx.click(); h.act(); e.preventDefault(); return; } }   // Knöpfe im Feld
    if (g && this.inRect(p, this.field)) {
      if (this.touch && this.tp && this.tp.id !== e.pointerId && g.recenter && this.playing && !g.paused) { g.recenter(); e.preventDefault(); return; }   // zweiter Finger = gerade stellen
      if (this.touch) this.tp = { id: e.pointerId, x: e.clientX, y: e.clientY };
      if (e.pointerType !== 'mouse' && g.state !== 'play') g.mouse = this.toField(p);
      if (g.state === 'ready') this.startGame();
      else if (g.state === 'play') {
        if (e.button === 2 && g.recenter) { if (!g.paused) g.recenter(); }
        else if (g.paused) { if (g.resumeT <= 0) { g.resumeT = 1; if (g.lock) this.lock(); } }
        else if (!g.dying) g.click(this.toField(p), e.timeStamp || performance.now());
      } else if (g.state === 'over' && this.overCd <= 0) { if (g.lock) this.lock(); this.restart(); }
      e.preventDefault();
      return;
    }
    for (let i = this.hots.length - 1; i >= 0; i--) {
      const h = this.hots[i];
      if (!hit(h)) continue;
      if (this.playing && !h.keep) this.abortGame();   // während einer Runde: direkt beenden und ausführen
      if (h.slider !== undefined) { this.drag = h; this.setSlider(p); try { cv.setPointerCapture(e.pointerId); } catch (x) { } }
      else if (h.act) { Sfx.click(); h.act(); }
      break;
    }
  },
  onUp(e) {
    if (this.tp && e.pointerId === this.tp.id) this.tp = null;
    if (e.pointerType === 'touch') { Sfx.resume(); if (!this.drag) this.mv = { x: -1, y: -1 }; }   // iOS: Ton erst nach dem Loslassen; keine "Hover"-Reste
    this.drag = null;
  },
  setSlider(p) {
    const g = this.cur, h = this.drag;
    if (!g || !h) return;
    if (h.sens) { g.sens = Math.round(clamp(0.4 + (p.x - h.tx) / h.tw * 1.6, 0.4, 2) * 10) / 10; Store.set(g.id + '.sens', g.sens); return; }
    if (this.playing) return;
    const s = g.sliders[h.slider];
    const f = clamp((p.x - h.tx) / h.tw, 0, 1);
    let v = Math.round((s.min + f * (s.max - s.min)) / s.step) * s.step;
    v = Math.round(clamp(v, s.min, s.max) * 100) / 100;
    if (v !== g.V[h.slider]) g.setSlider(h.slider, v);
  },
  onKey(e) {
    if (Modal.open) return;
    const g = this.cur;
    if (/^arrow/i.test(e.key)) e.preventDefault();   // im iFrame der Spieleseite nicht scrollen
    if (e.key === 'Escape') {
      if (this.playing) this.abortGame();
      else if (g) this.goHome();
    } else if (e.key === ' ' || e.key === 'Enter') {
      if (g && g.state === 'ready') this.startGame();
      else if (g && g.state === 'over' && this.overCd <= 0) this.restart();
      else if (g && g.paused && g.resumeT <= 0) g.resumeT = 1;
      e.preventDefault();
    } else if (/^[1-5]$/.test(e.key) && g && !this.playing) g.setDiff(+e.key - 1);
    else if (e.key === 'm' || e.key === 'M') this.toggleSound();
    else if ((e.key === 'p' || e.key === 'P') && g && g.state === 'play' && !g.dying) { if (!g.paused) this.pause(); else if (g.resumeT <= 0) g.resumeT = 1; }
    else if (e.key === 'f' || e.key === 'F') this.toggleFullscreen();
  },

  // ---------------------------------------------------------------- Ablauf
  open(g) { this.cur = g; g.state = 'ready'; g.parts = []; this.screenA = 0; delete this.anims.over; delete this.anims.ready; Board.fetch(g); },
  goHome() { this.unlock(); if (this.cur) this.cur.abort(); Platform.gameplayStop(); this.cur = null; this.screenA = 0; for (const g of this.games) Board.fetch(g); },
  startGame() {
    Sfx.resume();
    const g = this.cur;
    if (g.lock && !this.locked) this.lock();
    g.startRun();
    this.tgt = { x: g.mouse.x, y: g.mouse.y };
    Store.set('stat.runs', Store.get('stat.runs', 0) + 1);
    Platform.gameplayStart();
    if (g.ranked) Board.fetch(g);
  },
  restart() { Platform.breakThen(() => this.startGame()); },
  abortGame() { this.unlock(); this.cur.abort(); Platform.gameplayStop(); },
  pause(focusLost) {   // focusLost: Fenster verlassen -> pausieren, aber der Plattform nichts melden (das erledigt sie selbst)
    const g = this.cur;
    if (g && g.state === 'play' && !g.paused && !g.dying) { g.paused = true; g.resumeT = 0; g.pauseAt = Date.now(); if (!focusLost) Platform.gameplayStop(); }
  },
  toggleSound() { Sfx.on = !Sfx.on; Store.set('sound', Sfx.on); },
  ownFs() { return Platform.name === 'none' && !!document.fullscreenEnabled; },
  toggleFullscreen() {
    if (!this.ownFs()) return;
    try {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen();
    } catch (e) { }
  },
  toggleLang() { LANG = LANG === 'de' ? 'en' : 'de'; Store.set('lang', LANG); },

  async onFinish(g) {
    Platform.gameplayStop();
    this.unlock();
    this.overCd = 0.8;
    Store.set('stat.time', Store.get('stat.time', 0) + g.time);
    if (!g.ranked || g.invalid) return;
    const score = g.score, runP = g.runP; g.runP = null;   // Lauf-Nummer gehört nur zu dieser einen Runde
    if (!g.lowerBetter && score <= 0) return;           // 0 Punkte zählen nicht
    const pbKey = 'pb.' + g.id, pb = Store.get(pbKey, null);
    if (pb === null || Board.better(g, score, pb)) { Store.set(pbKey, score); g.personalBest = true; }
    const b = await Board.fetch(g);
    const day = b.day[0], all = b.all[0];
    const isAll = !all || Board.better(g, score, all.score);
    const isDay = isAll || !day || Board.better(g, score, day.score);
    const who = Store.get('nameIds', null);
    if (isDay) {
      g.record = isAll ? 'all' : 'day';
      Sfx.record(); Platform.happy(); this.shake(6);
      setTimeout(() => {
        if (this.cur !== g || g.state !== 'over') { Board.submit(g, score, who, 0, runP); return; }
        Modal.show(g, g.record, (w, msg) => Board.submit(g, score, w, msg, runP));
      }, 900);
    } else Board.submit(g, score, who, 0, runP);
  },

  // ---------------------------------------------------------------- Schleife
  frame(now) {
    this.dt = this.now ? Math.min(0.05, (now - this.now) / 1000) : 1 / 60;
    this.now = now;
    this.update();
    this.render();
    requestAnimationFrame(t => this.frame(t));
  },
  update() {
    const dt = this.dt;
    this.t += dt; this.overCd -= dt;
    this.screenA = damp(this.screenA, 1, 9, dt);
    this.shakeAmt = damp(this.shakeAmt, 0, 9, dt);
    this.shakeX = (Math.random() * 2 - 1) * this.shakeAmt; this.shakeY = (Math.random() * 2 - 1) * this.shakeAmt;
    const g = this.cur;
    this.inField = !!g && !Modal.open && this.inRect(this.mv, this.field);
    if (!g) for (const d of this.demos) d.update(dt);
    if (g) {
      // Ausserhalb des Feldes bleibt dein Punkt, wo er zuletzt war. Kommst du zurück, gleitet er
      // schnell (aber nicht sofort) zur Maus – so kann niemand durch Raus- und Reinfahren springen.
      const target = this.toField(this.mv);
      if (g.state !== 'play') { g.mouse = target; this.detached = false; }
      else if (this.touch) { if (this.tgt) g.mouse = { x: this.tgt.x, y: this.tgt.y }; this.detached = false; }
      else if (!this.inField || g.paused) this.detached = true;
      else if (this.detached) {
        const dx = target.x - g.mouse.x, dy = target.y - g.mouse.y, d = Math.hypot(dx, dy), stp = 2600 * dt;
        if (d <= stp) { g.mouse = target; this.detached = false; }
        else g.mouse = { x: g.mouse.x + dx / d * stp, y: g.mouse.y + dy / d * stp };
      } else g.mouse = target;
      if (g.state === 'play') {
        if (g.paused) {
          if (g.resumeT > 0) { g.resumeT -= dt; if (g.resumeT <= 0) { g.paused = false; g.pauseWall += Date.now() - g.pauseAt; g.onResume(); Platform.gameplayStart(); } }
        } else g.update(dt);
      }
      g.stepFx(dt);
    }
    let cur = 'default';
    if (this.inField) cur = 'none';
    else { for (const h of this.hots) if (this.inRect(this.mv, h)) { cur = 'pointer'; break; } }
    if (cv.style.cursor !== cur) cv.style.cursor = cur;
  },

  render() {
    const d = this.dpr;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.fillStyle = '#0c0d11';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.setTransform(d * this.scale, 0, 0, d * this.scale, d * this.offX, d * this.offY);
    this.hots = [];
    const a = easeOut(this.screenA);
    ctx.globalAlpha = a;
    ctx.save(); ctx.translate(0, (1 - a) * 16);
    if (this.cur) this.drawGame(); else this.drawHome();
    ctx.restore();
    ctx.globalAlpha = 1;
    if (this.rotate) {
      ctx.setTransform(d, 0, 0, d, 0, 0);
      const w = window.innerWidth, h = window.innerHeight, a = clamp(Math.sin(this.t * 2.2) * 1.4 + 0.5, 0, 1);
      ctx.fillStyle = '#0c0d11'; ctx.fillRect(0, 0, w, h);
      ctx.save(); ctx.translate(w / 2, h / 2 - 60); ctx.rotate(-a * Math.PI / 2);
      strokeRR('#fff', -24, -40, 48, 80, 9, 3); circle('#fff', 0, 31, 3);
      ctx.restore();
      text(L('Bitte Gerät drehen', 'Please rotate your device'), 22, 2, '#fff', w / 2, h / 2 + 30, 1);
      text(L('Dodge Dash spielt man im Querformat', 'Dodge Dash is played in landscape'), 15, 0, 'rgb(150,155,168)', w / 2, h / 2 + 62, 1);
    }
  },

  // ---------------------------------------------------------------- UI-Bausteine
  label(s, x, y) { text(s, 11, 2, 'rgb(124,130,146)', x, y, 0); },
  panel(x, y, w, h) { fillRR('rgb(20,22,28)', x, y, w, h, 16); strokeRR('rgba(255,255,255,0.06)', x + 0.5, y + 0.5, w - 1, h - 1, 16, 1); },
  hot(x, y, w, h, act, extra) { const r = Object.assign({ x, y, w, h, act }, extra || {}); this.hots.push(r); return r; },
  button(id, x, y, w, h, s, act, accent, keep) {
    const hov = this.anim('b' + id, this.inRect(this.mv, { x, y, w, h }), 16);
    fillRR(accent ? rgba(accent, 0.85 + 0.15 * hov) : 'rgb(29,32,40)', x, y, w, h, 9);
    if (!accent) fillRR(rgba([44, 48, 60], hov), x, y, w, h, 9);
    text(s, 14, 1, accent ? '#fff' : 'rgb(232,234,240)', x + w / 2, y + h / 2, 1);
    this.hot(x, y, w, h, act, keep ? { keep: true } : null);
  },
  soundButton(id, x, y, w, h) {
    const hov = this.anim('b' + id, this.inRect(this.mv, { x, y, w, h }), 16), on = this.anim('sndOn', Sfx.on, 20);
    const bg = [29 + 15 * hov, 32 + 16 * hov, 40 + 20 * hov];
    fillRR(rgba(bg), x, y, w, h, 9);
    speaker(x + w / 2, y + h / 2, 17 + on, Sfx.on && !Sfx.platMute, rgba(bg));
    this.hot(x, y, w, h, () => this.toggleSound(), { keep: true });
  },

  drawHome() {
    const t = this.t;
    for (const b of this.bg) circle('rgba(255,255,255,0.045)', ((b.x + t * b.v) % (VW + 40)) - 20, b.y + Math.sin(t * 0.5 + b.r) * 10, b.r);

    // Titel
    const cy = 150;
    font(92, 2);
    const wa = ctx.measureText('DODGE').width, wb = ctx.measureText('DASH').width, tx = VW / 2 - (wa + wb) / 2;
    text('DODGE', 92, 2, '#fff', tx, cy, 0);
    const grad = ctx.createLinearGradient(tx + wa, 0, tx + wa + wb, 0);
    grad.addColorStop(0, 'rgb(79,140,255)'); grad.addColorStop(1, 'rgb(179,107,255)');
    text('DASH', 92, 2, grad, tx + wa, cy, 0);
    circle('rgb(255,90,95)', tx + wa + wb + 16, cy + 26, 9 + Math.sin(t * 4) * 1.5);
    text(this.touch ? L('Reflex-Training für deine Finger', 'Reflex training for your fingers') : L('Reflex-Training für deine Maus', 'Reflex training for your mouse'), 20, 0, 'rgb(124,130,146)', VW / 2, cy + 70, 1);

    // oben rechts: Sprache, Sound, Vollbild
    const tb = (id, x, s, act) => this.button(id, x, 24, s.length > 3 ? 76 : 44, 34, s, act);
    tb('lang', VW - 260, LANG.toUpperCase(), () => this.toggleLang());
    this.soundButton('snd', VW - 208, 24, 44, 34);
    if (this.ownFs()) this.button('fsh', VW - 156, 24, 132, 34, L('Vollbild', 'Fullscreen'), () => this.toggleFullscreen());

    // Spielkarten
    const n = this.games.length, gap = 20, cw = 272, ch = 400;
    const x0 = VW / 2 - (n * cw + (n - 1) * gap) / 2, y0 = 270;
    this.games.forEach((g, i) => {
      const x = x0 + i * (cw + gap), hov = this.anim('card' + i, this.inRect(this.mv, { x, y: y0, w: cw, h: ch }), 14);
      const y = y0 - 7 * hov;
      fillRR('rgba(0,0,0,0.3)', x, y + 10 * hov + 2, cw, ch, 18);
      fillRR('rgb(20,22,28)', x, y, cw, ch, 18);
      fillRR(rgba([31, 34, 43], hov), x, y, cw, ch, 18);
      strokeRR('rgba(255,255,255,0.06)', x + 0.5, y + 0.5, cw - 1, ch - 1, 18, 1);
      if (hov > 0.01) strokeRR(rgba(g.accent, hov), x + 1, y + 1, cw - 2, ch - 2, 17, 2);
      // Vorschau
      const px = x + 12, py = y + 12, pw = cw - 24, ph = 165;
      fillRR('#fff', px, py, pw, ph, 12);
      ctx.save(); rrPath(px, py, pw, ph, 12); ctx.clip(); ctx.translate(px, py);
      this.demos[i].draw(pw, ph, t);
      ctx.restore();
      text(g.name, 26, 2, '#fff', x + 18, y + 207, 0);
      fillRR(rgba(g.accent), x + 19, y + 228, 26 + 16 * hov, 4, 2);
      wrap(tr(g.desc), 13, 0, 'rgb(124,130,146)', x + 18, y + 242, cw - 32, 18, 4);
      // Rekorde (nur Impossible)
      const b = Board.get(g), by = y + ch - 76;
      fillRR('rgba(255,255,255,0.035)', x + 12, by - 8, cw - 24, 72, 10);
      text(L('HEUTE', 'TODAY'), 10.5, 2, 'rgb(124,130,146)', x + 24, by + 9, 0);
      text('ALL-TIME', 10.5, 2, 'rgb(124,130,146)', x + 24, by + 39, 0);
      const row = (e, yy) => {
        if (!b) { text('…', 14, 2, 'rgb(124,130,146)', x + cw - 24, yy, 2); return; }
        if (!e) { text('–', 14, 2, 'rgb(90,95,110)', x + cw - 24, yy, 2); return; }
        const sc = g.fmt(e.score), sw = textW(sc, 14, 2);
        text(sc, 14, 2, rgba(g.accent), x + cw - 24, yy, 2);
        const full = nameOf(e); let nm = full; while (nm.length > 1 && textW(nm, 12.5, 0) > cw - 120 - sw) nm = nm.slice(0, -1);
        text(nm + (nm !== full ? '…' : ''), 12.5, 0, 'rgb(200,203,212)', x + cw - 32 - sw, yy, 2);
      };
      row(b && b.day[0], by + 9); row(b && b.all[0], by + 39);
      this.hot(x, y0, cw, ch, () => this.open(g));
    });
    text(L('Rekorde zählen auf Impossible', 'Records count on Impossible') + '   ·   ' + L('Tagesrekord neu in ', 'Daily record resets in ') + fmtCountdown(msUntilUtcMidnight()), 14, 0, 'rgb(124,130,146)', VW / 2, y0 + ch + 44, 1);
    // Archiv: alte Spiele, nicht mehr spielbar
    const ay = y0 + ch + 82;
    this.label(L('ARCHIV', 'ARCHIVE'), x0, ay);
    ARCHIVE.forEach((a, i) => {
      const w = 230, h = 54, x = x0 + i * (w + 14), y = ay + 14, hov = this.anim('ar' + i, this.inRect(this.mv, { x, y, w, h }), 14);
      fillRR(rgba([24 + 8 * hov, 26 + 9 * hov, 33 + 11 * hov]), x, y, w, h, 12); strokeRR('rgba(255,255,255,0.05)', x + 0.5, y + 0.5, w - 1, h - 1, 12, 1);
      a.icon(x + 30, y + h / 2);
      text(a.name, 16, 2, 'rgb(150,154,166)', x + 58, y + 20, 0);
      text(L('Archiviert', 'Archived'), 12, 0, 'rgb(98,103,116)', x + 58, y + 38, 0);
      this.hot(x, y, w, h, () => { this.toast = { s: L('Dieses Spiel ist im Archiv und kann nicht mehr gespielt werden.', 'This game is archived and can no longer be played.'), t: 2.8 }; });
    });
    if (this.toast) {
      this.toast.t -= this.dt;
      const a = clamp(this.toast.t / 0.3, 0, 1) * clamp((2.8 - this.toast.t) / 0.15, 0, 1), tw = textW(this.toast.s, 16, 1) + 48;
      ctx.globalAlpha *= a;
      fillRR('rgb(34,37,46)', VW / 2 - tw / 2, ay - 16, tw, 46, 23); strokeRR('rgba(255,255,255,0.1)', VW / 2 - tw / 2, ay - 16, tw, 46, 23, 1);
      text(this.toast.s, 16, 1, '#fff', VW / 2, ay + 7, 1);
      ctx.globalAlpha /= a || 1;
      if (this.toast.t <= 0) this.toast = null;
    }
    const runs = Store.get('stat.runs', 0), mins = Math.round(Store.get('stat.time', 0) / 60);
    text(L('Gespielt: ', 'Played: ') + runs + L(' Runden', ' rounds') + '   ·   ' + mins + ' min' + (this.touch ? '' : '   ·   ' + (this.ownFs() ? L('M = Sound   F = Vollbild', 'M = sound   F = fullscreen') : L('M = Sound   P = Pause', 'M = sound   P = pause'))), 13, 0, 'rgb(85,90,104)', VW / 2, VH - 26, 1);
    if (Board.remote && Platform.name !== 'crazygames') {
      const ps = L('Datenschutz', 'Privacy'), pw = textW(ps, 13, 1), hov = this.anim('priv', this.inRect(this.mv, { x: VW - 40 - pw, y: VH - 42, w: pw + 16, h: 32 }), 16);
      text(ps, 13, 1, rgba([110 + 80 * hov, 116 + 80 * hov, 132 + 80 * hov]), VW - 32, VH - 26, 2);
      this.hot(VW - 40 - pw, VH - 42, pw + 16, 32, () => { try { window.open(PRIVACY_URL, '_blank', 'noopener'); } catch (e) { } });
    }
  },

  drawGame() {
    const g = this.cur;
    if (this.compact) this.drawSide(g);
    else { this.drawLeft(g); this.drawRight(g); }
    const f = this.field, glow = this.anim('glow', this.playing, 5);
    for (let i = 5; i >= 1; i--) fillRR(rgba(g.accent, 0.025 + 0.035 * glow), f.x - i * 4, f.y - i * 4, f.w + i * 8, f.h + i * 8, 16 + i * 4);
    ctx.save();
    ctx.translate(this.shakeX, this.shakeY);
    fillRR('#fff', f.x, f.y, f.w, f.h, 16);
    rrPath(f.x, f.y, f.w, f.h, 16); ctx.clip();
    ctx.translate(f.x, f.y); ctx.scale(f.s, f.s);
    g.render(this.now, this.t);
    g.drawFx();
    const ra = this.anim('ready', g.state === 'ready', 12);
    if (ra > 0.01) { ctx.globalAlpha = ra * ctx.globalAlpha; this.drawReady(g); ctx.globalAlpha = easeOut(this.screenA); }
    if (g.state === 'play' && g.paused) this.drawPaused(g);
    const oa = this.anim('over', g.state === 'over', 10);
    if (oa > 0.01) { ctx.globalAlpha = oa * easeOut(this.screenA); this.drawOver(g, oa); ctx.globalAlpha = easeOut(this.screenA); }
    if (!g.hideDot && (this.inField || g.state === 'play') && !(g.state === 'play' && g.paused && g.resumeT <= 0)) circle('#000', g.mouse.x, g.mouse.y, g.playerR);
    ctx.restore();
  },

  drawSide(g) {   // Handy/Tablet: große Knöpfe links und rechts neben dem Feld
    const f = this.field, bw = Math.min(88, f.x - 20), x1 = (f.x - bw) / 2, x2 = VW - f.x + (f.x - bw) / 2, bg = 'rgb(32,35,44)';
    const ib = (x, y, draw, act, keep) => { fillRR(bg, x, y, bw, bw, 16); draw(x + bw / 2, y + bw / 2); this.hot(x, y, bw, bw, act, keep ? { keep: true } : null); };
    if (this.playing && !g.paused) ib(x1, f.y, (cx, cy) => { fillRR('#fff', cx - 13, cy - 17, 9, 34, 3); fillRR('#fff', cx + 4, cy - 17, 9, 34, 3); }, () => this.pause(), true);
    else ib(x1, f.y, (cx, cy) => text('‹', 60, 2, '#fff', cx - 3, cy - 4, 1), () => this.goHome());
    ib(x2, f.y, (cx, cy) => speaker(cx, cy, 30, Sfx.on && !Sfx.platMute, bg), () => this.toggleSound(), true);
    if (!this.playing) ib(x2, f.y + bw + 16, (cx, cy) => text(LANG.toUpperCase(), 26, 2, '#fff', cx, cy, 1), () => this.toggleLang(), true);
  },

  drawReady(g) {
    if (g.scene) { ctx.fillStyle = 'rgba(255,255,255,0.72)'; ctx.fillRect(0, 0, FW, FH); }
    text(g.name.toUpperCase(), 72, 2, rgba(g.accent), FW / 2, FH / 2 - 92, 1);
    text(tr(g.tag), 22, 0, 'rgb(120,120,126)', FW / 2, FH / 2 - 30, 1);
    const c = this.compact, f = this.field;
    if (c) {   // Schwierigkeit direkt im Feld wählen (Custom gibt es nur mit Seitenleiste)
      const bw = 200, bh = 60, gap = 16, x0 = FW / 2 - (4 * bw + 3 * gap) / 2, y = FH / 2 + 4;
      for (let d = 0; d < 4; d++) {
        const x = x0 + d * (bw + gap), on = g.diff === d;
        fillRR(on ? rgba(DIFF_COL[d]) : 'rgb(236,237,241)', x, y, bw, bh, 14);
        text(DIFFS[d], 22, 2, on ? '#fff' : 'rgb(70,72,80)', x + bw / 2, y + bh / 2, 1);
        if (g.state === 'ready') this.hot(f.x + x * f.s, f.y + y * f.s, bw * f.s, bh * f.s, () => g.setDiff(d), { top: true });
      }
    } else chip(DIFFS[g.diff].toUpperCase(), 15, rgba(DIFF_COL[g.diff]), '#fff', FW / 2, FH / 2 + 22);
    if (g.lock && this.touch) { text(L('Finger nach links/rechts = drehen, hoch/runter = kippen', 'Drag left/right to roll, up/down to tilt'), c ? 19 : 15, 1, 'rgb(90,90,96)', FW / 2, FH / 2 + (c ? 204 : 168), 1); text(L('Mit zweitem Finger tippen = Plattform gerade stellen', 'Tap with a second finger to level the platform'), c ? 17 : 13, 0, 'rgb(130,130,138)', FW / 2, FH / 2 + (c ? 234 : 192), 1); }
    else if (g.lock) { text(L('Maus nach links/rechts = drehen, vor/zurück = kippen', 'Move the mouse left/right to roll, forward/back to tilt'), 15, 1, 'rgb(90,90,96)', FW / 2, FH / 2 + 168, 1); text(L('Rechtsklick = Plattform gerade stellen  ·  Pfeiltasten/WASD gehen auch', 'Right-click = level the platform  ·  arrow keys/WASD work too'), 13, 0, 'rgb(130,130,138)', FW / 2, FH / 2 + 192, 1); }
    if (g.ranked) text(L('Tages-Challenge: Heute spielen alle denselben Ablauf', 'Daily challenge: everyone plays the same run today'), c ? 18 : 15, 1, rgba(g.accent, 0.9), FW / 2, FH / 2 + (c ? 98 : 62), 1);
    if (c && g.ranked) {   // Handy: keine Seitenleiste, also Rekorde hier zeigen
      const b = Board.get(g), line = (lbl, e) => lbl + ": " + (e ? g.fmt(e.score) + " · " + nameOf(e) : "–");
      if (b) text("🏆 " + line(L("Heute", "Today"), b.day[0]) + "      " + line("All-Time", b.all[0]), 18, 1, "rgb(100,100,108)", FW / 2, FH - 34, 1);
    }
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 4);
    text(this.touch ? L('Tippe ins Feld, um zu starten', 'Tap the field to start') : L('Klicke ins Feld, um zu starten', 'Click the field to start'), c ? 26 : 21, 1, `rgba(40,40,46,${0.45 + 0.5 * pulse})`, FW / 2, FH / 2 + (c ? 150 : 122), 1);
  },

  drawPaused(g) {
    ctx.fillStyle = 'rgba(255,255,255,0.82)'; ctx.fillRect(0, 0, FW, FH);
    if (g.resumeT > 0) {
      arc(rgba(g.accent), 8, FW / 2, FH / 2, 46, g.resumeT);
      text(L('Weiter …', 'Resuming …'), 20, 1, 'rgb(90,90,96)', FW / 2, FH / 2 + 86, 1);
    } else {
      text(L('PAUSE', 'PAUSED'), 60, 2, rgba(g.accent), FW / 2, FH / 2 - 30, 1);
      text(this.touch ? L('Tippe ins Feld, um weiterzuspielen', 'Tap the field to continue') : L('Klicke ins Feld, um weiterzuspielen', 'Click the field to continue'), this.compact ? 26 : 20, 1, 'rgb(90,90,96)', FW / 2, FH / 2 + 30, 1);
    }
  },

  drawOver(g, a) {
    if (g.score === undefined || g.score === null) return;
    ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.fillRect(0, 0, FW, FH);
    const s = 0.92 + 0.08 * easeOut(a);
    ctx.save(); ctx.translate(FW / 2, FH / 2); ctx.scale(s, s); ctx.translate(-FW / 2, -FH / 2);
    text(tr(g.overTitle || ['Fertig!', 'Done!']), 30, 2, 'rgb(140,140,146)', FW / 2, FH / 2 - 170, 1);
    text(g.fmt(g.score), 92, 2, rgba(g.accent), FW / 2, FH / 2 - 96, 1);
    let y = FH / 2 - 28;
    if (g.record === 'all') chip(L('NEUER ALL-TIME-REKORD!', 'NEW ALL-TIME RECORD!'), 17, `rgba(140,90,255,${0.85 + 0.15 * Math.sin(this.t * 8)})`, '#fff', FW / 2, y);
    else if (g.record === 'day') chip(L('NEUER TAGESREKORD!', 'NEW DAILY RECORD!'), 17, rgba(g.accent, 0.85 + 0.15 * Math.sin(this.t * 8)), '#fff', FW / 2, y);
    else if (g.ranked && g.personalBest) chip(L('Persönliche Bestleistung', 'Personal best'), 15, 'rgb(60,64,76)', '#fff', FW / 2, y);
    else if (g.ranked && g.invalid) text(L('Nicht gewertet: Spielzeit passte nicht zur echten Zeit', 'Not counted: game time did not match real time'), 16, 1, 'rgb(220,80,80)', FW / 2, y, 1);
    else if (!g.ranked) text(L('Rekorde zählen nur auf Impossible', 'Records only count on Impossible'), 16, 1, 'rgb(160,160,166)', FW / 2, y, 1);
    y += 52;
    for (const l of g.lines) { if (l) { text(l, 19, 0, 'rgb(90,90,96)', FW / 2, y, 1); y += 32; } }
    ctx.restore();
    if (this.overCd <= 0) text(this.touch ? L('Tippe für eine neue Runde', 'Tap to play again') : L('Klicke oder drücke Leertaste für eine neue Runde   ·   ESC = Menü', 'Click or press Space to play again   ·   ESC = menu'), this.compact ? 24 : 17, 1, 'rgb(150,150,156)', FW / 2, FH - 44, 1);
  },

  drawLeft(g) {
    this.panel(16, 16, LW - 26, VH - 32);
    const x = 34, w = LW - 62;
    this.button('back', x, 32, 110, 34, '‹  ' + L('Menü', 'Menu'), () => this.goHome());
    text(g.name, 36, 2, rgba(g.accent), x - 1, 104, 0);
    wrap(tr(g.tag), 13.5, 0, 'rgb(124,130,146)', x, 126, w, 18, 2);
    this.label(L('SCHWIERIGKEIT', 'DIFFICULTY'), x, 186);
    for (let d = 0; d < 5; d++) {
      const y = 202 + d * 40, h = 34, r = { x, y, w, h };
      const hov = this.anim('dh' + d, this.inRect(this.mv, r), 16), act = this.anim('da' + g.id + d, g.diff === d, 14);
      const dc = DIFF_COL[d];
      fillRR('rgb(29,32,40)', x, y, w, h, 9);
      fillRR(rgba([44, 48, 60], hov * (1 - act)), x, y, w, h, 9);
      fillRR(rgba(dc, 0.18 * act), x, y, w, h, 9);
      if (act > 0.01) strokeRR(rgba(dc, act), x + 0.75, y + 0.75, w - 1.5, h - 1.5, 8.5, 1.5);
      circle(rgba(dc), x + 16, y + h / 2, 4.5 + 1.5 * act);
      text(DIFFS[d], 14, 1, 'rgb(232,234,240)', x + 30, y + h / 2, 0);
      if (d === IMPOSSIBLE) text('🏆', 13, 0, '#fff', x + w - 30, y + h / 2, 2);
      text(String(d + 1), 12, 0, 'rgb(124,130,146)', x + w - 12, y + h / 2, 2);
      this.hot(x, y, w, h, () => g.setDiff(d));
    }
    this.label(L('EINSTELLUNGEN', 'SETTINGS'), x, 428);
    if (g.diff !== 4) text(L('Regler → Custom', 'Slider → Custom'), 11, 0, 'rgb(124,130,146)', x + w, 428, 2);
    const custom = this.anim('cu' + g.id, g.diff === 4, 10);
    g.sliders.forEach((s, i) => {
      const y = 444 + i * sGap(g), v = g.V[i];
      const fr = this.animTo('sl' + g.id + i, (v - s.min) / (s.max - s.min), this.drag && this.drag.slider === i ? 40 : 14);
      text(tr(s.n), 13.5, 0, 'rgb(232,234,240)', x, y + 8, 0);
      text(g.fmtSlider(i, v), 13.5, 2, custom > 0.5 ? rgba(g.accent) : 'rgb(232,234,240)', x + w, y + 8, 2);
      fillRR('rgb(44,48,60)', x, y + 28, w, 6, 3);
      fillRR(rgba(g.accent, 0.45 + 0.55 * custom), x, y + 28, Math.max(6, w * fr), 6, 3);
      const hit = { x: x - 8, y: y + 14, w: w + 16, h: 34 };
      const h = this.anim('sh' + i, (this.drag && this.drag.slider === i) || this.inRect(this.mv, hit), 18);
      circle(rgba(g.accent, 0.25 * h), x + w * fr, y + 31, 13 * h);
      circle('#fff', x + w * fr, y + 31, 7 + 2 * h);
      this.hot(hit.x, hit.y, hit.w, hit.h, null, { slider: i, tx: x, tw: w });
    });
    if (g.sens !== undefined) {   // persönliche Maus-Empfindlichkeit (zählt nicht als Custom)
      const y = 444 + g.sliders.length * sGap(g) + 2, fr = (g.sens - 0.4) / 1.6;
      text(L('Maus-Empfindlichkeit', 'Mouse sensitivity'), 12.5, 0, 'rgb(150,156,172)', x, y + 8, 0);
      text(num(g.sens, 1) + '×', 12.5, 2, 'rgb(150,156,172)', x + w, y + 8, 2);
      fillRR('rgb(44,48,60)', x, y + 26, w, 4, 2); fillRR('rgb(150,156,172)', x, y + 26, Math.max(4, w * fr), 4, 2);
      circle('#d8dbe3', x + w * fr, y + 28, 6);
      this.hot(x - 8, y + 12, w + 16, 30, null, { slider: -1, sens: true, keep: true, tx: x, tw: w });
    }
    if (g.sliders.length > 7) return;   // kein Platz mehr für die Tastenliste
    let by = VH - 112;
    this.label(L('STEUERUNG', 'CONTROLS'), x, by); by += 24;
    [[L('Leertaste', 'Space'), L('Start / neue Runde', 'Start / play again')], ['ESC', L('Abbrechen / Menü', 'Cancel / menu')], ['1 – 5', L('Schwierigkeit', 'Difficulty')]].forEach(k => {
      text(k[0], 12, 2, 'rgb(232,234,240)', x, by, 0); text(k[1], 12, 0, 'rgb(124,130,146)', x + w, by, 2); by += 21;
    });
  },

  recordBlock(g, title, e, x, y, w, extra) {
    this.label(title, x, y);
    if (extra) text(extra, 11, 0, 'rgb(124,130,146)', x + w, y, 2);
    if (!e) { wrap(L('Noch kein Eintrag – hol ihn dir!', 'No entry yet – claim it!'), 13.5, 0, 'rgb(150,155,168)', x, y + 18, w, 18, 2); return 64; }
    text(g.fmt(e.score), 30, 2, rgba(g.accent), x - 1, y + 34, 0);
    text(nameOf(e), 15, 1, '#fff', x, y + 62, 0);
    let h = 76;
    const msg = msgOf(e);
    if (msg) h += wrap('„' + msg + '“', 13, 0, 'rgb(170,174,186)', x, y + 74, w, 17, 3) + 2;
    return h;
  },

  drawRight(g) {
    const px = VW - RW + 10;
    this.panel(px, 16, RW - 26, VH - 32);
    const x = px + 18, w = RW - 62;
    let y = 44;
    if (g.ranked) {
      const b = Board.get(g);
      if (!b) { text(L('Lade Rekorde …', 'Loading records …'), 14, 0, 'rgb(124,130,146)', x, y, 0); y += 30; }
      else {
        y += this.recordBlock(g, L('TAGESREKORD', "TODAY'S RECORD"), b.day[0], x, y, w, L('neu in ', 'new in ') + fmtCountdown(msUntilUtcMidnight())) + 18;
        y += this.recordBlock(g, L('ALL-TIME-REKORD', 'ALL-TIME RECORD'), b.all[0], x, y, w) + 18;
        this.label(L('HEUTE TOP 5', 'TODAY TOP 5'), x, y); y += 24;
        for (let i = 0; i < 5; i++) {
          const e = b.day[i];
          text((i + 1) + '.', 13, 2, i === 0 ? rgba(g.accent) : 'rgb(124,130,146)', x, y, 0);
          if (e) {
            const sc = g.fmt(e.score), sw = textW(sc, 13, 2);
            let nm = nameOf(e); while (nm.length > 1 && textW(nm, 13, 0) > w - 40 - sw) nm = nm.slice(0, -1);
            text(nm, 13, 0, 'rgb(220,223,230)', x + 24, y, 0);
            text(sc, 13, 2, 'rgb(232,234,240)', x + w, y, 2);
          } else text('–', 13, 0, 'rgb(80,85,98)', x + 24, y, 0);
          y += 23;
        }
        y += 8;
      }
      const pb = Store.get('pb.' + g.id, null);
      this.label(L('DEIN BESTER', 'YOUR BEST'), x, y); this.label(L('LETZTE RUNDE', 'LAST RUN'), x + w / 2 + 6, y); y += 24;
      text(pb === null ? '–' : g.fmt(pb), 17, 2, '#fff', x, y, 0);
      text(g.lastScore === null ? '–' : g.fmt(g.lastScore), 17, 2, '#fff', x + w / 2 + 6, y, 0);
      y += 26;
      if (Board.remote) text(Board.offline ? L('● Offline – nur lokal', '● Offline – local only') : L('● Online-Bestenliste', '● Online leaderboard'), 11.5, 1, Board.offline ? 'rgb(230,170,30)' : 'rgb(46,190,110)', x, y, 0);
      else text(L('● Lokale Bestenliste', '● Local leaderboard'), 11.5, 1, 'rgb(124,130,146)', x, y, 0);
    } else {
      fillRR('rgba(255,70,85,0.08)', x - 6, y - 14, w + 12, 132, 12);
      text('🏆', 22, 0, '#fff', x + 4, y + 8, 0);
      wrap(Board.remote ? L('Tages- und All-Time-Rekorde gibt es nur auf Impossible – mit Namen und Nachricht für alle sichtbar.', 'Daily and all-time records only count on Impossible – with your name and message for everyone to see.') : L('Tages- und All-Time-Rekorde gibt es nur auf Impossible – jeden Tag eine neue Herausforderung.', 'Daily and all-time records only count on Impossible – a new challenge every day.'), 13.5, 0, 'rgb(205,208,218)', x, y + 26, w, 18, 4);
      this.button('toimp', x, y + 80, w, 30, L('Zu Impossible', 'Switch to Impossible'), () => g.setDiff(IMPOSSIBLE), DIFF_COL[IMPOSSIBLE]);
      y += 150;
      this.label(L('LETZTE RUNDE', 'LAST RUN'), x, y); y += 26;
      text(g.lastScore === null ? '–' : g.fmt(g.lastScore), 22, 2, '#fff', x, y, 0);
    }
    let oy = VH - 128;
    this.label(L('OPTIONEN', 'OPTIONS'), x, oy - 18);
    this.soundButton('snd2', x, oy, w / 2 - 4, 32);
    this.button('lang2', x + w / 2 + 4, oy, w / 2 - 4, 32, LANG === 'de' ? 'Deutsch' : 'English', () => this.toggleLang(), null, true);
    if (this.ownFs()) this.button('fs2', x, oy + 40, w, 32, document.fullscreenElement ? L('Vollbild beenden', 'Exit fullscreen') : L('Vollbild', 'Fullscreen'), () => this.toggleFullscreen(), null, true);
  },

  // ---------------------------------------------------------------- Titelbilder für die Plattformen (index.html?cover=1920x1080)
  drawCover(w, h) {
    cv.width = w; cv.height = h; cv.style.width = w + 'px'; cv.style.height = h + 'px';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const bg = ctx.createRadialGradient(w / 2, h * 0.35, 10, w / 2, h / 2, Math.max(w, h) * 0.8);
    bg.addColorStop(0, '#1b1e28'); bg.addColorStop(1, '#0a0b0e');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    const r = mulberry32(7);
    for (let i = 0; i < 60; i++) circle(`rgba(255,255,255,${0.03 + r() * 0.05})`, r() * w, r() * h, 2 + r() * 14);
    const u = Math.min(w / 1600, h / 900) * (w < h ? 1.55 : 1);
    const portrait = h > w * 1.2, square = !portrait && h > w * 0.8;
    const ty = portrait ? h * 0.2 : square ? h * 0.24 : h * 0.3;
    let size = (portrait ? w * 0.19 : square ? w * 0.15 : 150 * u);
    font(100, 2);
    size = Math.min(size, w * 0.8 / (ctx.measureText('DODGEDASH').width / 100));
    font(size, 2);
    const wa = ctx.measureText('DODGE').width, wb = ctx.measureText('DASH').width, tx = w / 2 - (wa + wb) / 2;
    text('DODGE', size, 2, '#fff', tx, ty, 0);
    const grad = ctx.createLinearGradient(tx + wa, 0, tx + wa + wb, 0);
    grad.addColorStop(0, 'rgb(79,140,255)'); grad.addColorStop(1, 'rgb(179,107,255)');
    text('DASH', size, 2, grad, tx + wa, ty, 0);
    circle('rgb(255,90,95)', tx + wa + wb + size * 0.16, ty + size * 0.28, size * 0.1);
    // Spiel-Kacheln
    const tiles = this.games;
    let cols = portrait ? 2 : square ? 3 : 5, tw, th, gap;
    gap = (portrait ? w * 0.04 : w * 0.02);
    tw = (w * (portrait ? 0.86 : 0.9) - gap * (cols - 1)) / cols; th = tw * 0.62;
    const rows = Math.ceil(tiles.length / cols);
    const top = portrait ? h * 0.33 : square ? h * 0.42 : h * 0.5;
    tiles.forEach((g, i) => {
      const row = Math.floor(i / cols), col = i % cols, inRow = Math.min(cols, tiles.length - row * cols);
      const rowW = inRow * tw + (inRow - 1) * gap;
      const x = w / 2 - rowW / 2 + col * (tw + gap), y = top + row * (th + gap * 1.1);
      ctx.save();
      ctx.shadowColor = rgba(g.accent, 0.55); ctx.shadowBlur = tw * 0.12;
      fillRR('#fff', x, y, tw, th, tw * 0.06);
      ctx.restore();
      ctx.save(); rrPath(x, y, tw, th, tw * 0.06); ctx.clip(); ctx.translate(x, y);
      const k = tw / 248; ctx.scale(k, k);
      if (g.id === 'tilt') {   // echtes Gameplay vom Bot
        const d = this.demos[i];
        if (!d.warm) { d.warm = true; d.life = 999; for (let f = 0; f < 420; f++) d.update(1 / 60); }
        d.draw(248, th / k, 3);
      } else g.preview(248, th / k, g.id === 'reflex' ? 2.1 : 2.3 + i * 1.1);
      ctx.restore();
    });
    void rows;
  }
};

// ------------------------------------------------------------------ Start
// Entwickler-Zugang nur mit ?dev in der Adresse (dann wird nichts online gespeichert)
if (DEV) window.DD = { App, Demo, Waves, Reflex, Tracker, Collect, Tilt, cv, ctx, FW, FH, circle, text, textW, font, rgba, fillRR, rrPath, tr,
  Sfx, Board, Modal, setLang: l => { LANG = l; }, setDemo: v => { DEMO = v; } };

(async function main() {
  const m = /cover=(\d+)x(\d+)/.exec(location.search);
  App.init();
  if (m) { LANG = 'en'; App.render = () => App.drawCover(+m[1], +m[2]); App.update = () => { }; return; }
  await Platform.init();
  Platform.loadingFinished();
})();
})();
