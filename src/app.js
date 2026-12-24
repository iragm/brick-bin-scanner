(() => {
'use strict';
const $ = s => document.querySelector(s);
const E = Core.esc;
const now = () => Date.now();
const ICON = (n, c = 'ico') => `<svg class="${c}"><use href="#i-${n}"/></svg>`;
const SRC_COL = ['#79C0FF', '#FFA657', '#D2A8FF', '#7EE787', '#FF7B72', '#F2CC60'];
const DAY = 864e5;

// ---------------- storage ----------------
const DB = {
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('binscanner', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { this.db = r.result; res() };
      r.onerror = () => rej(r.error);
    });
  },
  get(k) {
    return new Promise((res, rej) => { const r = this.db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) });
  },
  set(k, v) {
    return new Promise((res, rej) => { const t = this.db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error) });
  },
};
const KEYS = ['cfg', 'bins', 'lists', 'session', 'stats', 'exc', 'history', 'ui', 'catParts', 'catColors', 'outbox', 'sentRefs', 'places'];
const DEF = () => ({ cfg: { nextTag: 27, labelMm: 40, count: 1, paper: 'letter', endpoint: '', token: '', duplo: false, decor: false, skipped: [], introOff: false, backupAt: 0, mapAt: 0, nagAt: 0, dpmm: 0 }, bins: {}, lists: [], session: null, stats: {},
  exc: [], history: [], ui: { tab: 'scan', page: null, assign: null, sel: [], fresh: [], hand: [] }, catParts: null, catColors: null, outbox: [], sentRefs: {}, places: {} });
let S = DEF();
const dirty = new Set();
let flushT = 0;
// One tab at a time: each tab saves whole keys, so two tabs would overwrite each
// other's bins. A newer tab takes over and the older one stops saving.
let retired = false;
function save(...keys) {
  if (retired) return;
  // Undo puts whole keys back, so a newer change to one of them ends the older undo.
  if (toastUndo && keys.some(k => k !== 'ui' && undoKeys.includes(k))) dropToast();
  // When the oldest change not in a backup was made, for the backup reminder.
  if (keys.includes('bins') && !S.cfg.mapAt) { S.cfg.mapAt = now(); dirty.add('cfg') }
  keys.forEach(k => dirty.add(k));
  flushT ||= setTimeout(flush, 250);
}
async function flush() {
  clearTimeout(flushT); flushT = 0;
  if (retired) return;
  const ks = [...dirty]; dirty.clear();
  for (const k of ks) {
    try { await DB.set(k, S[k]) }
    catch (e) {
      // Out of space: drop the kept pictures, which can be fetched again, and try once more.
      try { await caches.delete('bin-scanner-img-v1'); await DB.set(k, S[k]); continue } catch (e2) {}
      dirty.add(k); console.error(e); if (!saveWarned) { saveWarned = true; toast('Not saved: phone storage is full or blocked. Export a backup.') } }
  }
}
let saveWarned = false;
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush() });

// ---------------- catalog ----------------
let VAR = new Map(), ALIAS = new Map(), LDID = new Map(), NAMES = new Map(), FLAGS = new Map(), COLORS = new Map(Core.BUILTIN_COLORS), INDEX = null, BUILTIN = null;
// Part names ship with the app (parts.json.gz, from Rebrickable with BrickLink
// numbers) so search by name works without any setup. A BrickLink catalog
// file loaded in Data › Catalog takes priority.
let builtinErr = '', namesReady = null;
const typing = () => { const a = document.activeElement; return !!a && a.tagName === 'INPUT' && a.type !== 'checkbox' };
async function loadBuiltin() {
  if (typeof DecompressionStream === 'undefined') { builtinErr = 'Part names need a newer browser'; return }
  try {
    const r = await fetch('parts.json.gz');
    if (!r.ok) return;
    let buf = new Uint8Array(await r.arrayBuffer());
    if (buf[0] === 0x1f && buf[1] === 0x8b) buf = new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    const o = JSON.parse(new TextDecoder().decode(buf));
    BUILTIN = Array.isArray(o) ? { p: o, a: {} } : o;
    loadCatalog(); relook(); remap(); ver++;
    if (!$('#results').hidden) showResults();
    const m = mode();
    if (m === 'assign') drawAssignBar(); else if (m === 'pick') drawPickBar(); else if (m === 'scan') drawIntro();
    else if (m === 'page' && !['bin', 'server'].includes(S.ui.page.t) || m === 'page' && !typing()) drawPage();
  } catch (e) { console.warn('part names', e); builtinErr = 'Part names did not load' }
}
function loadCatalog() {
  NAMES = new Map(); FLAGS = new Map(); ALIAS = new Map(); LDID = new Map(); VAR = new Map();
  if (BUILTIN) for (const g of BUILTIN.m || []) for (const id of g) VAR.set(id, g);
  if (BUILTIN) for (const k in BUILTIN.a) { const b = BUILTIN.a[k]; ALIAS.set(k, b); if (!LDID.has(b)) LDID.set(b, k) }
  if (S.catParts) for (const [t, id] of S.catParts) if (t === 'P') ALIAS.delete(id);
  if (BUILTIN) for (const [id, n, f] of BUILTIN.p) { NAMES.set('P|' + id, n); if (f) FLAGS.set('P|' + id, f) }
  if (S.catParts) for (const [t, id, n] of S.catParts) NAMES.set(t + '|' + id, n);
  COLORS = new Map(Core.BUILTIN_COLORS);
  if (S.catColors) for (const [id, n, h] of S.catColors) COLORS.set(+id, { n: String(n), h: Core.hex6(h) || (COLORS.get(+id) || {}).h || '888888' });
  INDEX = null;
}
// One part, one number: 3069b in a Studio file is BrickLink's 3069. Stored
// lists and bins keep the number they came with; looking up uses this one.
const canon = (t, id) => t === 'P' ? ALIAS.get(id) ?? ALIAS.get(String(id).toLowerCase()) ?? id : id;
const pkey = (t, id) => t + '|' + canon(t, id);
function index() {
  if (!INDEX) { INDEX = []; for (const [k, n] of NAMES) { const j = k.indexOf('|'); INDEX.push(Core.indexPart(k.slice(j + 1), n, k.slice(0, j), FLAGS.get(k) ?? Core.nameFlags(n))) } }
  return INDEX;
}
// Search hides Duplo and printed or stickered parts unless Data › Search shows them.
// A part number typed in full is always found.
function find(q, limit) {
  q = canon('P', q.trim());
  const hide = (S.cfg.duplo ? 0 : Core.DUPLO) | (S.cfg.decor ? 0 : Core.DECOR), ql = q.toLowerCase();
  return Core.search(index(), q, limit, e => !(e.f & hide) || e.idl === ql);
}
const pname = (t, id) => NAMES.get(pkey(t, id)) || '';
// What to call a part in a toast or on a card: its short name, or the number if there is none.
const nm = (t, id) => Core.shortName(pname(t, id)) || String(id);
const cname = c => c ? (COLORS.get(c) || {}).n || 'Color ' + c : 'Any color';
const chex = c => '#' + (Core.hex6((COLORS.get(c) || {}).h) || '888888');
const IMGT = { P: 'P', M: 'M', S: 'S', G: 'G', B: 'B', C: 'C', I: 'I', O: 'O' };
// Picture sources in order: BrickLink in the color, Rebrickable's render in
// the color, BrickLink without a color, then a plain brick icon.
function imgSrcs(t, id, c) {
  const k = IMGT[t] || 'P';
  id = String(canon(t, id) ?? ''); c = Math.max(0, Math.round(+c) || 0);
  const e = encodeURIComponent(id), plain = `https://img.bricklink.com/ItemImage/${k}L/${e}.png`;
  if (!c) return [plain];
  const ld = k === 'P' ? Core.BL_TO_LDRAW.get(c) : null;
  return [`https://img.bricklink.com/ItemImage/${k}N/${c}/${e}.png`, ...(ld != null ? [`https://cdn.rebrickable.com/media/parts/ldraw/${ld}/${encodeURIComponent((LDID.get(id) || id).toLowerCase())}.png`] : []), plain];
}
// Pictures on tag cards load right away: lazy loading can wait forever inside a 3D transform.
function img(t, id, c, eager) {
  const [src, ...alt] = imgSrcs(t, id, c);
  c = Math.max(0, Math.round(+c) || 0);
  return `<img src="${src}" alt=""${eager ? '' : ' loading="lazy"'} data-alt="${alt.join(' ')}" onerror="const a=this.dataset.alt.split(' ').filter(Boolean);if(a.length){this.dataset.alt=a.slice(1).join(' ');this.src=a[0]}else this.outerHTML='<svg viewBox=&quot;0 0 28 20&quot; style=&quot;width:26px;height:20px;fill:${c ? chex(c) : '#9AA3AE'};stroke:#56616E;stroke-width:.8&quot;><use href=&quot;#i-brick&quot;/></svg>'">`;
}
// Fetch pictures ahead of time, a few at a time, so they are already kept on
// the phone when a bin or list needs them. Only the first source is fetched.
const warmQ = [], warmed = new Set();
let warming = 0;
function warm(parts) {
  for (const [t, id, c] of parts) { const u = imgSrcs(t, id, c)[0]; if (!warmed.has(u)) { warmed.add(u); warmQ.push(u) } }
  while (warming < 3 && warmQ.length && navigator.onLine !== false) {
    warming++;
    const im = new Image();
    im.onload = im.onerror = () => { warming--; warm([]) };
    im.src = warmQ.shift();
  }
}
const warmItems = items => warm(items.map(i => [i.type, i.id, i.color]));
const warmBins = () => warm(Object.values(S.bins).flatMap(b => b.parts.map(p => [p.t, p.id, p.c === 'all' ? 0 : p.c[0]])));

// ---------------- bins ----------------
let LOOK = new Map();
function relook() {
  LOOK = new Map();
  for (const b of Object.values(S.bins)) for (const p of b.parts) {
    const k = pkey(p.t, p.id);
    let o = LOOK.get(k); if (!o) LOOK.set(k, o = { all: null, c: new Map() });
    if (p.c === 'all') o.all = b.id; else for (const c of p.c) o.c.set(c, b.id);
  }
}
// The part itself, then its mold variants: an older or newer mold of a part is
// in the same bin unless it was given a bin of its own.
const kin = (t, id) => { const c = canon(t, id), g = t === 'P' && VAR.get(c); return g ? [c, ...g.filter(x => x !== c)] : [c] };
const firstBin = (t, id, get) => { for (const x of kin(t, id)) { const o = LOOK.get(t + '|' + x), b = o ? get(o) : null; if (b != null) return b } return null };
// No color given means any color: whichever bin has the part will do.
const binFor = (t, id, c) => firstBin(t, id, o => o.c.get(c) ?? o.all ?? (c ? null : [...o.c.values()][0] ?? null));
const binOf = (t, id) => firstBin(t, id, o => o.all ?? [...o.c.values()][0] ?? null);
// Every bin the part is in, in any color.
function binsOf(t, id) { for (const x of kin(t, id)) { const o = LOOK.get(t + '|' + x); if (o) return [...new Set([...(o.all != null ? [o.all] : []), ...o.c.values()])] } return [] }
// How many other molds of the part are found in this bin through it.
const molds = (t, id, tag) => kin(t, id).slice(1).filter(x => !LOOK.has(t + '|' + x) && binOf(t, x) === tag).length;
const same = (p, t, id) => p.t === t && canon(t, p.id) === canon(t, id);
function ensureBin(tag) { return S.bins[tag] || (S.bins[tag] = { id: tag, parts: [], at: now() }) }
// A part and color lives in one bin. A specific color beats "all colors" elsewhere.
function assign(tag, t, id, colors) {
  const moved = [];
  for (const b of Object.values(S.bins)) {
    if (b.id === tag) continue;
    for (const p of b.parts) {
      if (!same(p, t, id)) continue;
      if (colors === 'all' && p.c === 'all') { p.c = []; moved.push(b.id) }
      else if (colors !== 'all' && p.c !== 'all') {
        const n = p.c.length; p.c = p.c.filter(c => !colors.includes(c)); if (p.c.length < n) moved.push(b.id);
      }
    }
    b.parts = b.parts.filter(p => p.c === 'all' || p.c.length);
  }
  const b = ensureBin(tag);
  const p = b.parts.find(p => same(p, t, id));
  if (!p) b.parts.push({ t, id, c: colors === 'all' ? 'all' : [...colors] });
  else if (colors === 'all') p.c = 'all';
  else if (p.c !== 'all') p.c = [...new Set([...p.c, ...colors])];
  // A mapped part is no longer an exception, in any color "all colors" covers.
  const n = S.exc.length;
  S.exc = S.exc.filter(x => !(x.kind !== 'color' && same(x, t, id) && (colors === 'all' || colors.includes(x.c))));
  relook(); save('bins');
  S.exc = S.exc.filter(x => !(x.kind === 'unassigned' && binFor(x.t, x.id, x.c) != null));
  if (S.exc.length !== n) save('exc');
  return moved;
}
let undoKeys = [];
function snap(...keys) { undoKeys = keys; const o = {}; for (const k of keys) o[k] = structuredClone(S[k]); return o }
function restore(o) { for (const k in o) { S[k] = o[k]; save(k) } relook(); draw() }

// ---------------- UI helpers ----------------
let toastT = 0, toastUndo = null;
// extra: a second button, {label, fn}.
function toast(text, undo, ms = 6000, extra = null) {
  const t = $('#toast');
  clearTimeout(toastT); toastUndo = undo || null;
  t.innerHTML = `<span>${E(text)}</span>${extra ? `<button id="textra">${E(extra.label)}</button>` : ''}${undo ? '<button id="undo">Undo</button>' : ''}<i></i>`;
  if (extra) t.querySelector('#textra').onclick = () => { dropToast(); extra.fn() };
  t.hidden = false;
  const bar = t.querySelector('i');
  bar.animate([{ width: '100%' }, { width: '0%' }], { duration: undo ? ms : 2500, easing: 'linear' });
  if (undo) $('#undo').onclick = () => { const u = toastUndo; toastUndo = null; t.hidden = true; u && u() };
  toastT = setTimeout(() => { t.hidden = true; toastUndo = null }, undo ? ms : 2500);
}
function confirmBox(title, ok = 'Delete', danger = true, cancel = 'Cancel') {
  return new Promise(res => {
    const m = $('#modal'), s = $('#mscrim');
    m.innerHTML = `<h2>${E(title)}</h2><div class="row2"><button class="btn sec" data-v="0">${E(cancel)}</button><button class="btn ${danger ? 'dang' : 'pri'}" data-v="1">${E(ok)}</button></div>`;
    m.hidden = s.hidden = false;
    const done = v => { m.hidden = s.hidden = true; res(v) };
    m.onclick = e => { const b = e.target.closest('[data-v]'); if (b) done(b.dataset.v === '1') };
    s.onclick = () => done(false);
    m.querySelector('[data-v="0"]').focus(); guard();
  });
}
// Asks for a whole number from 0 to max. Null when cancelled.
function askNumber(title, max) {
  return new Promise(res => {
    const m = $('#modal'), s = $('#mscrim');
    m.innerHTML = `<h2>${E(title)}</h2><div style="display:flex;gap:8px"><button class="ib" data-d="-1" aria-label="Less" style="font-size:22px">−</button><input id="mNum" type="number" inputmode="numeric" min="0" max="${max}" step="1" placeholder="0" aria-label="Number found" style="text-align:center;font-weight:700"><button class="ib" data-d="1" aria-label="More" style="font-size:22px">+</button></div>
     <div class="row2"><button class="btn sec" data-v="0">Cancel</button><button class="btn pri" data-v="1">Save</button></div>`;
    m.hidden = s.hidden = false;
    const inp = $('#mNum'), val = () => Math.min(max, Math.max(0, Math.round(+inp.value) || 0));
    const done = v => { m.hidden = s.hidden = true; res(v) };
    m.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.d) inp.value = Math.min(max, Math.max(0, val() + +b.dataset.d)); else done(b.dataset.v === '1' ? val() : null) };
    inp.onkeydown = e => { if (e.key === 'Enter') done(val()) };
    s.onclick = () => done(null);
    inp.focus(); guard();
  });
}
let sheetClose = null;
function sheet(html, onClose) {
  dropToast();
  const sh = $('#sheet'), sc = $('#scrim');
  sh.innerHTML = '<div class="grab"></div>' + html;
  sh.hidden = sc.hidden = false;
  sheetClose = onClose || null;
  sc.onclick = closeSheet; guard();
  return sh;
}
function closeSheet() { $('#sheet').hidden = $('#scrim').hidden = true; const f = sheetClose; sheetClose = null; f && f() }
function download(name, data, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
// Name first, then the number small and muted. [title, number] as HTML.
const label = (t, id) => { const n = pname(t, id); return n ? [E(n), E(id)] : [E(id), ''] };
const sub = (...a) => a.filter(Boolean).join(' · ');
const qtyTxt = it => '×' + it.qty + (it.cond === 'U' ? ' used' : it.cond === 'N' ? ' new' : '');
const fileName = s => String(s).replace(/[^\w .-]+/g, '').trim().replace(/\s+/g, '-') || 'list';
const mins = ms => { if (ms < 60000) return ms < 1000 ? '0m' : '<1m'; const m = Math.round(ms / 60000); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm' };
const clock = ms => { const s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') };
const ago = t => { const d = now() - t; return d < 36e5 ? Math.max(1, Math.round(d / 6e4)) + 'm' : d < DAY ? Math.round(d / 36e5) + 'h' : Math.round(d / DAY) + 'd' };
const buzz = () => { try { navigator.vibrate && navigator.vibrate(12) } catch (e) {} };

// ---------------- navigation ----------------
function dropToast() { clearTimeout(toastT); toastUndo = null; $('#toast').hidden = true }
function go(tab) { dropToast(); S.ui.tab = tab; S.ui.page = null; save('ui'); closeResults(); draw() }
// A page opened from another page goes back to it.
function open(page) { dropToast(); if (S.ui.page && S.ui.page.t !== page.t) page.from = S.ui.page; S.ui.page = page; save('ui'); closeResults(); draw() }
function back() { dropToast(); S.ui.page = S.ui.page && S.ui.page.from || null; save('ui'); draw() }
// The phone's Back button closes what is open instead of leaving the scanner:
// one extra history entry stands in for it.
const nested = () => !$('#modal').hidden || !$('#sheet').hidden || !$('#results').hidden || !!S.ui.page || !!S.ui.assign;
function guard() { if (nested() && !(history.state && history.state.in)) history.pushState({ in: 1 }, '') }
addEventListener('popstate', () => {
  if (retired || /^#(import|connect)=/.test(location.hash) || history.state && history.state.in) return;
  if (!$('#modal').hidden) $('#mscrim').click();
  else if (!$('#sheet').hidden) closeSheet();
  else if (!$('#results').hidden) closeResults();
  else if (S.ui.page) ($('#rClose') || { click: back }).click();
  else if (S.ui.assign) endAssign();
  guard();
});
$('#tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { if (S.ui.assign) S.ui.assign = null; go(b.dataset.tab) } };

function mode() {
  if (S.ui.page) return 'page';
  if (S.ui.assign) return 'assign';
  if (S.ui.tab === 'scan') return 'scan';
  if (S.ui.tab === 'pick') return S.session && !S.session.done ? 'pick' : 'nopick';
  return S.ui.tab;
}
function draw() {
  const m = mode();
  const cam = m === 'scan' || m === 'pick' || m === 'assign';
  $('#cam').hidden = !cam;
  $('#scanBar').hidden = m !== 'scan';
  $('#pickBar').hidden = m !== 'pick';
  $('#assignBar').hidden = m !== 'assign';
  $('#vPick').hidden = m !== 'nopick';
  $('#vLabels').hidden = m !== 'labels';
  $('#vData').hidden = m !== 'data';
  $('#full').hidden = m !== 'page';
  $('#tabs').hidden = m === 'page' || m === 'assign';
  $('#cam').style.bottom = m === 'assign' ? '0' : '';
  for (const b of $('#tabs').children) { if (b.dataset.tab === S.ui.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current') }
  document.body.classList.toggle('nofull', $('#tabs').hidden);
  badge();
  if (m === 'scan') drawIntro();
  if (m === 'pick') drawPickBar();
  if (m === 'assign') drawAssignBar();
  if (m === 'nopick') drawNoPick();
  if (m === 'labels') drawLabels();
  if (m === 'data') drawData();
  if (m === 'page') drawPage();
  ver++;
  if (cam) Cam.want(); else Cam.stop();
  layout(); guard();
}

// ---------------- camera + tag reader ----------------
const vid = $('#vid');
const reader = (() => {
  const raw = atob($('#wasm').textContent), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const w = new Worker(URL.createObjectURL(new Blob([$('#lib').textContent + '\n' + $('#wk').textContent], { type: 'text/javascript' })));
  let done = null;
  const ask = (m, t) => new Promise(r => { done = r; w.postMessage(m, t) });
  w.onmessage = e => { const r = done; done = null; r && r(e.data) };
  w.onerror = e => { const r = done; done = null; r && r({ err: e.message || 'worker' }) };
  const ready = ask({ wasm: bytes.buffer }, [bytes.buffer]);
  return { ask, ready };
})();
const vis = new Map();       // tag -> {c: corners, t}
const shelfSt = {};          // scratch for Core.shelfSee
const way = { tag: null, pin: null, frame: [], at: 0, lost: 0, key: '', spots: [], later: new Map() };
const seenSince = new Map(); // tag -> first seen since the last pick action
let ver = 0;
const Cam = {
  stream: null, busy: false, wantOn: false, lock: null, torch: false,
  async want() {
    this.wantOn = true;
    if (this.stream || this.starting || document.hidden) return;
    if (!navigator.mediaDevices?.getUserMedia || !isSecureContext) return camMsg('Camera needs https');
    this.starting = true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    } catch (e) {
      this.starting = false;
      return camMsg(e.name === 'NotAllowedError' ? 'Camera blocked. Allow it for this site in the browser settings.' : 'No camera');
    }
    this.starting = false;
    if (!this.wantOn) return this.stop();
    $('#camMsg').hidden = true;
    vid.srcObject = this.stream;
    try { await vid.play() } catch (e) {}
    if (!this.stream) return;  // stopped meanwhile
    try { this.lock = await navigator.wakeLock?.request('screen') } catch (e) {}
    if (!this.stream) { try { this.lock?.release() } catch (e) {} return }
    const tr = this.stream.getVideoTracks()[0], cap = tr.getCapabilities?.() || {};
    $('#torch').hidden = !cap.torch;
    this.loop();
  },
  stop() {
    this.wantOn = false;
    if (!this.stream) return;
    this.stream.getTracks().forEach(t => t.stop());
    this.stream = null; vid.srcObject = null; this.torch = false;
    try { this.lock?.release() } catch (e) {}
    vis.clear(); way.frame = []; way.spots = []; layout();
  },
  async setTorch(on) {
    const tr = this.stream?.getVideoTracks()[0]; if (!tr) return;
    try { await tr.applyConstraints({ advanced: [{ torch: on }] }); this.torch = on } catch (e) {}
    $('#torch').style.color = this.torch ? 'var(--acc)' : '';
  },
  async loop() {
    if (this.busy) return;
    this.busy = true;
    try {
    const r0 = await reader.ready;
    if (r0.err) return camMsg('Tag reader failed');
    while (this.stream) {
      await new Promise(r => vid.requestVideoFrameCallback ? vid.requestVideoFrameCallback(() => r()) : requestAnimationFrame(r));
      if (!this.stream || vid.readyState < 2 || !vid.videoWidth) continue;
      let b; try { b = await createImageBitmap(vid) } catch (e) { continue }
      const r = await reader.ask({ bmp: b }, [b]);
      if (r.err) { camMsg('Tag reader stopped'); break }
      const t = now(), frame = [];
      for (const g of r.tags) {
        if (!g.corners || g.id > 586) continue;
        frame.push(Core.shelfTag(g.id, quadOf(g.corners).map(p => [p.x, p.y])));
        vis.set(g.id, { c: g.corners, t });
        if (!seenSince.has(g.id)) seenSince.set(g.id, t);
      }
      for (const [id, v] of vis) if (t - v.t > 700) vis.delete(id);
      try {
        if (frame.length) { way.frame = frame; way.at = t; if (Core.shelfSee(S.places, frame, shelfSt, t)) save('places') }
        layout();
      } catch (e) { console.error(e) }
    }
    } finally { this.busy = false }
  },
};
function camMsg(text) { $('#camErr').textContent = text; $('#camMsg').hidden = false }
$('#camGo').onclick = () => { $('#camMsg').hidden = true; Cam.want() };
$('#torch').onclick = () => Cam.setTorch(!Cam.torch);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { const w = Cam.wantOn; Cam.stop(); Cam.wantOn = w }
  else if (Cam.wantOn) Cam.want();
});

// ---------------- overlays ----------------
// Each tag gets a 100px card mapped onto the tag itself with a perspective
// transform, so cards never cover other tags and shrink with distance. What a
// card shows depends on how big the tag is on screen.
const cards = new Map();
const BOX = 100, MIN_SIDE = 56;
function topInset() {
  for (const id of ['#scanBar', '#pickBar', '#assignBar']) { const e = $(id); if (!e.hidden) return e.offsetHeight + 4 }
  return 8;
}
// Detector corners come as top-right, top-left, bottom-left, bottom-right of the printed tag.
const quadOf = c => [c[1], c[0], c[3], c[2]];
function homography(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  let g = 0, h = 0;
  if (Math.abs(den) > 1e-9) { g = (sx * dy2 - dx2 * sy) / den; h = (dx1 * sy - sx * dy1) / den }
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  if (![a, b, d, e, g, h, x0, y0].every(Number.isFinite)) return 'scale(0)';
  return `matrix3d(${a / BOX},${d / BOX},0,${g / BOX},${b / BOX},${e / BOX},0,${h / BOX},0,0,1,0,${x0},${y0},0,1)`;
}
// Firefox on Android cuts letters off when it draws text inside a 3D transform,
// so a card's words are drawn once, flat, onto a canvas that tilts like a picture.
// The real text stays in place, unpainted, for layout and screen readers.
function paintText(el, k) {
  el.style.transform = 'none';
  const box = el.getBoundingClientRect(), cv = document.createElement('canvas'), x = cv.getContext('2d', { willReadFrequently: true });
  if (!x) return;
  cv.className = 'tx'; cv.width = cv.height = BOX * k;
  x.scale(k, k); x.translate(-box.left, -box.top);
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange();
  for (let n; (n = walk.nextNode());) {
    if (!n.data.trim()) continue;
    const p = n.parentElement, cs = getComputedStyle(p), b = p.getBoundingClientRect(), cut = cs.overflowX !== 'visible';
    // A bin's name covers whatever is under it.
    if (p.className === 'bnm') x.clearRect(b.left, b.top, b.width, b.height);
    const lines = [];
    for (let i = 0; i < n.data.length; i++) {
      range.setStart(n, i); range.setEnd(n, i + 1);
      const c = range.getBoundingClientRect(), l = lines[lines.length - 1];
      if (l && (!c.width || Math.abs(c.top - l.top) < 2)) l.s += n.data[i];
      else if (c.width) lines.push({ s: n.data[i], left: c.left, top: c.top, h: c.height });
    }
    const shown = cut ? lines.filter(l => l.top + l.h / 2 < b.bottom) : lines;
    x.save();
    if (cut) { x.beginPath(); x.rect(b.left, b.top, b.width, b.height); x.clip() }
    x.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; x.fillStyle = cs.color;
    shown.forEach((l, i) => {
      let t = l.s.trimEnd();
      const max = b.right - parseFloat(cs.paddingRight) - l.left + .5, last = i === shown.length - 1 && shown.length < lines.length;
      if (cut && (last || x.measureText(t).width > max)) { while (t && x.measureText(t + '…').width > max) t = t.slice(0, -1); t = t.trimEnd() + '…' }
      const f = x.measureText(t), a = f.fontBoundingBoxAscent, d = f.fontBoundingBoxDescent;
      x.fillText(t, l.left, l.top + (l.h - a - d) / 2 + a);
    });
    x.restore();
  }
  // Buttons and color marks sit on top of the text.
  for (const c of el.querySelectorAll('.x,.z,.s')) { const b = c.getBoundingClientRect(); x.clearRect(b.left, b.top, b.width, b.height) }
  cv.style.left = -el.clientLeft + 'px'; cv.style.top = -el.clientTop + 'px';
  el.appendChild(cv);
}
// The font can arrive after the first cards are drawn.
if (document.fonts) document.fonts.addEventListener('loadingdone', () => { ver++; layout() });
// A tag at the edge of a size keeps its card until it is clearly past it.
const tierOf = (side, was) => { const t = v => v < 72 ? 0 : v < 150 ? 1 : 2, n = t(side); return was != null && n !== was && (t(side - 5) === was || t(side + 5) === was) ? was : n };
function layout() {
  const ov = $('#ov'), svg = $('#rings');
  const m = mode();
  if (!(m === 'scan' || m === 'pick' || m === 'assign') || !vid.videoWidth) {
    for (const el of cards.values()) el.remove(); cards.clear(); svg.innerHTML = ''; $('#way').hidden = $('#openList').hidden = true; way.spots = []; return;
  }
  const W = ov.clientWidth, H = ov.clientHeight, vw = vid.videoWidth, vh = vid.videoHeight;
  const s = Math.max(W / vw, H / vh), ox = (W - vw * s) / 2, oy = (H - vh * s) / 2;
  const top = topInset();
  const solo = vis.size === 1;
  let rings = '', under = null;
  const on = new Set();
  for (const [id, el] of cards) if (!vis.has(id)) { el.remove(); cards.delete(id) }
  for (const [id, v] of vis) try {
    let q = quadOf(v.c).map(p => [ox + p.x * s, oy + p.y * s]);
    const cx = q.reduce((t, p) => t + p[0], 0) / 4, cy = q.reduce((t, p) => t + p[1], 0) / 4;
    if (cx < 0 || cx > W || cy < top || cy > H) { const el = cards.get(id); if (el) { el.remove(); cards.delete(id) } continue }
    on.add(id);
    const area = Math.abs(q.reduce((t, p, i) => { const n = q[(i + 1) % 4]; return t + p[0] * n[1] - n[0] * p[1] }, 0)) / 2;
    let side = Math.sqrt(area);
    const st = tagState(id, m);
    const pts = q.map(p => p.join(',')).join(' ');
    rings += `<polygon points="${pts}" fill="none" stroke="#0E1116" stroke-width="7" stroke-linejoin="round"/>` +
      `<polygon points="${pts}" fill="none" stroke="${st.ring}" stroke-width="${st.w || 3}" stroke-linejoin="round" ${st.dash ? 'stroke-dasharray="8 6"' : ''}/>`;
    // Small tags get a card a little bigger than the tag so it can still be tapped.
    if (side < MIN_SIDE && side > 1) { const k = MIN_SIDE / side; q = q.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]); side = MIN_SIDE }
    let el = cards.get(id);
    const tier = tierOf(side, el && el.dataset.tier ? +el.dataset.tier : null), key = m + ':' + ver + ':' + tier + ':' + solo;
    if (!el) { el = document.createElement('div'); el.dataset.tag = id; ov.appendChild(el); cards.set(id, el) }
    if (el.dataset.k !== key) {
      el.dataset.k = key; el.dataset.tier = tier;
      const c = card(id, m, tier, solo);
      el.hidden = !c;
      if (c) { el.className = 'oc ' + c.cls; el.innerHTML = c.html; el.dataset.act = c.act || ''; el.setAttribute('aria-label', c.label || ''); paintText(el, tier === 2 ? 8 : 4) }
    }
    if (!el.hidden) el.style.transform = homography(q);
    if (m === 'pick' && solo) { const its = binItems(id); if (its.length > 1 && its.some(([it]) => it.st === 'open')) under = { id, x: cx, y: Math.max(...q.map(p => p[1])) } }
  } catch (e) { console.error(e) }
  // One bin in view with several parts: a button under its tag, clear of the toast.
  const ol = $('#openList'); ol.hidden = !under;
  if (under) { ol.dataset.tag = under.id; ol.style.left = Math.min(W - 70, Math.max(70, under.x)) + 'px'; ol.style.top = Math.min(H - 124, under.y + 12) + 'px' }
  rings += drawWay(m, on, { W, H, s, ox, oy, top });
  svg.innerHTML = rings;
}
addEventListener('resize', layout);
// ---------------- the way to a bin ----------------
// Bins wanted right now: parts left to pick, or parts in hand to put away.
function wayWants(m) {
  if (m === 'pick') return [...new Set(S.session.items.filter(it => it.st === 'open' && it.bin != null).map(it => it.bin))];
  return m === 'scan' ? [...new Set(S.ui.hand.flatMap(h => binsOf(h.t, h.id)))] : [];
}
// The button at the bottom of the camera: which bin is next and which way it
// is, from where its tag was last seen next to the tags in view. Hidden while a
// wanted bin is in view, since that one is lit.
function drawWay(m, on, g) {
  const el = $('#way'), wants = wayWants(m);
  if (way.pin != null && !wants.includes(way.pin)) way.pin = null;
  const t = now(), cx = (g.W / 2 - g.ox) / g.s, cy = ((g.top + g.H) / 2 - g.oy) / g.s;
  const frame = t - way.at < 1500 ? way.frame : [];
  const found = wants.map(id => { const h = Core.shelfFind(S.places, frame, id); return h && { id, ...h, far: Math.hypot(h.x - cx, h.y - cy) / Math.max(1, Math.hypot(...h.tag.u)) } }).filter(Boolean);
  // A wanted bin that should be in view but doesn't scan gets a circle where its
  // tag was last seen. Tapping the circle works like tapping the tag.
  way.spots = found.filter(h => !on.has(h.id)).map(h => ({ id: h.id, x: g.ox + h.x * g.s, y: g.oy + h.y * g.s, r: Math.max(26, Math.hypot(...h.tag.u) * g.s * .6) }))
    .filter(p => p.x > 0 && p.x < g.W && p.y > g.top && p.y < g.H);
  const ring = way.spots.map(p => `<circle cx="${p.x}" cy="${p.y}" r="${p.r}" fill="rgba(14,17,22,.55)" stroke="#F5C518" stroke-width="3" stroke-dasharray="6 7"/><text x="${p.x}" y="${p.y}" fill="#F5C518" font-size="15" font-weight="700" text-anchor="middle" dominant-baseline="central">#${p.id}</text>`).join('');
  if (way.pin != null && on.has(way.pin)) { way.pin = null; el.hidden = true; return ring }
  if (!wants.length || way.pin == null && wants.some(b => on.has(b))) { el.hidden = true; return ring }
  // Looked at for a while without scanning: lead to the other bins first. Its
  // place is kept; only seeing the tag somewhere else changes that.
  const target = way.spots.find(p => p.id === way.tag);
  if (target && t - way.at < 300) { way.lost ||= t; if (t - way.lost > 4000) { way.later.set(way.tag, t + 30000); way.lost = 0; way.pin = null } } else way.lost = 0;
  const fresh = found.filter(h => !(way.later.get(h.id) > t));
  const hits = (way.pin != null ? found.filter(h => h.id === way.pin) : fresh.length ? fresh : found).sort((a, b) => a.far - b.far);
  // Stay with the same bin unless another is clearly closer.
  const was = hits.find(h => h.id === way.tag);
  const hit = was && was.far < hits[0].far * 1.5 ? was : hits[0];
  const from = frame.find(a => S.places[a.id]);
  const tag = hit ? hit.id : way.pin ?? (wants.includes(way.tag) && !from ? way.tag : Core.shelfRoute(S.places, wants, from ? from.id : null)[0]);
  if (tag !== way.tag) { way.tag = tag; way.lost = 0 }
  const b = S.bins[tag], n = m === 'pick' ? wants.length : 0, key = [tag, b && b.name, n, m].join('|');
  if (way.key !== key) { way.key = key; el.innerHTML = `<span id="wayA">${ICON('arrow')}</span><b>#${tag}${b && b.name ? ' ' + E(b.name) : ''}</b>${n > 1 ? `<span class="sm muted">${n} bins left</span>` : ''}` }
  el.hidden = false; el.setAttribute('aria-label', `Next bin ${tag}`);
  const a = $('#wayA'); a.hidden = !hit;
  if (hit) a.style.transform = `rotate(${Math.atan2(hit.y - cy, hit.x - cx)}rad)`;
  return ring;
}
$('#cam').addEventListener('click', e => {
  if (e.target.closest('button, .oc')) return;
  const box = $('#cam').getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
  const p = way.spots.find(p => Math.hypot(p.x - x, p.y - y) <= p.r); if (!p) return;
  if (mode() === 'pick') binList(p.id); else open({ t: 'bin', tag: p.id });
});
$('#openList').onclick = e => binList(+e.currentTarget.dataset.tag);
$('#way').onclick = () => {
  if (mode() !== 'pick') return open({ t: 'bin', tag: way.tag });
  // Bins left, in walking order from here. Tap one to be led to it.
  const from = way.frame.find(a => S.places[a.id]);
  const ids = Core.shelfRoute(S.places, wayWants('pick'), from ? from.id : null);
  const sh = sheet(`<div class="hd"><h1>${ids.length} bins left</h1></div><div class="list">${ids.map(id => {
    const its = binItems(id).filter(([it]) => it.st === 'open'), b = S.bins[id];
    return `<button class="li" data-way="${id}"><b>#${id}</b><span class="grow"><b>${E(b && b.name || nm(its[0][0].type, its[0][0].id))}</b><span class="sm muted">${its.length} part${its.length > 1 ? 's' : ''}${S.places[id] ? '' : ' · not seen yet'}</span></span></button>` }).join('')}</div>`);
  sh.onclick = e => { const b = e.target.closest('[data-way]'); if (b) { way.pin = +b.dataset.way; closeSheet(); layout() } };
};

// ---------------- put away ----------------
// Parts in hand (S.ui.hand): each one found in search lights up its bin. With
// several, every bin lights up and the button leads to the nearest.
function takeInHand(t, id) {
  if (!S.ui.hand.some(h => same(h, t, id))) S.ui.hand.push({ t, id: canon(t, id) });
  $('#q').value = ''; way.pin = null; save('ui'); draw();
}
function putAway(k) {
  const before = snap('ui'), h = S.ui.hand[k]; if (!h) return;
  S.ui.hand.splice(k, 1); save('ui'); buzz(); draw();
  toast(`${nm(h.t, h.id)} put away`, () => restore(before));
}
function drawHand() {
  const el = $('#hand');
  // Other part numbers load a moment later: until then a part can look unmapped.
  if (BUILTIN) S.ui.hand = S.ui.hand.filter(h => binsOf(h.t, h.id).length);
  const hand = S.ui.hand;
  el.hidden = !hand.length;
  el.innerHTML = hand.map((h, k) => `<div class="chip hnd"><button data-hb="${k}" aria-label="Open bin of ${E(nm(h.t, h.id))}"><span class="th" style="width:32px;height:32px">${img(h.t, h.id, 0)}</span><span class="hn">${E(nm(h.t, h.id))}</span><b>#${binsOf(h.t, h.id).join(' #')}</b></button><button data-hx="${k}" aria-label="Remove ${E(nm(h.t, h.id))}">${ICON('x')}</button></div>`).join('');
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.hx != null) { S.ui.hand.splice(+b.dataset.hx, 1); save('ui'); draw() }
    else { const h = S.ui.hand[+b.dataset.hb]; open({ t: 'bin', tag: binOf(h.t, h.id), hl: pkey(h.t, h.id) }) }
  };
}

// ---------------- real size ----------------
const sizeOf = (t, id) => t === 'P' ? Core.studSize(pname(t, id)) : null;
const sizeBtn = (t, id, cls = 'ib') => sizeOf(t, id) ? `<button class="${cls}" data-size="${E(t)}|${E(id)}" aria-label="Real size of ${E(nm(t, id))}">${ICON('ruler')}</button>` : '';
document.addEventListener('click', e => {
  const b = e.target.closest('[data-size]'); if (!b) return;
  e.stopPropagation(); const [t, id] = b.dataset.size.split('|'); sizeSheet(t, id);
}, true);
// The part's length at real size, to hold a piece against. A page can't know how
// big a screen's pixels are, so the first time a 2 x 4 brick sets the scale.
// It is kept in device pixels, and zoom is taken back out, so neither pinching
// nor the browser's own zoom changes the size of what is drawn.
const pinched = () => window.visualViewport && visualViewport.scale || 1;
const density = () => window.devicePixelRatio || 1;
let sizeDraw = null;
const sizeZoom = () => { if (sizeDraw && !$('#sheet').hidden && $('#szB')) sizeDraw() };
addEventListener('resize', sizeZoom);
if (window.visualViewport) visualViewport.addEventListener('resize', sizeZoom);
function sizeSheet(t, id, fit = !S.cfg.dpmm) {
  const [w, l] = sizeOf(t, id), STUD = 8;
  if (fit) {
    let v = S.cfg.dpmm || 6.3 * density();
    const at = density(), r = v / at;
    sheet(`<div class="hd"><h1>Set screen size with a 2×4 brick</h1></div><div id="szB" style="align-self:center;border-radius:4px;background:var(--acc)"></div>
     <input type="range" id="szR" min="${Math.min(3, r / 2)}" max="${Math.max(10, r * 1.5)}" step="any" value="${r}" aria-label="Size" style="padding:0"><span class="sm muted">Lay the brick on the box, then slide until they match</span><button class="btn pri" id="szOk">Done</button>`);
    sizeDraw = () => { const k = v / density(), b = $('#szB').style; b.width = k * 31.8 + 'px'; b.height = k * 15.8 + 'px'; b.transform = `scale(${1 / pinched()})` };
    $('#szR').oninput = () => { v = +$('#szR').value * at; sizeDraw() }; sizeDraw();
    $('#szOk').onclick = () => { S.cfg.dpmm = v; save('cfg'); sizeSheet(t, id, false) };
    return;
  }
  sheet(`<div class="hd"><h1>${E(nm(t, id))}</h1><button class="btn ghost" id="szFit" style="height:36px;padding:0 12px;font-size:13px">Set size</button></div><div id="szB" style="transform-origin:0 0"></div>`);
  const n = Math.floor(l); let last = '';
  sizeDraw = () => {
    const k = S.cfg.dpmm / density() * STUD, long = l * k, up = long > innerWidth - 32, fits = !up || long < innerHeight * .85 - 150;
    const marks = Array.from({ length: n }, (_, i) => `<i style="${up ? 'top' : 'left'}:${(i + 1) * k}px"><em>${i + 1}</em></i>`).join('');
    const html = fits ? `<div class="size ${up ? 'up' : ''}" style="${up ? `height:${long}px;width:${Math.min(w * k, innerWidth - 80)}px` : `width:${long}px;height:${Math.min(w * k, innerHeight * .5)}px`}">${marks}</div>` : `<span class="muted">${l} studs, ${Math.round(l * STUD)} mm. Longer than this screen.</span>`;
    if (html !== last) $('#szB').innerHTML = last = html;
    $('#szB').style.transform = fits ? `scale(${1 / pinched()})` : '';
  };
  sizeDraw();
  $('#szFit').onclick = () => sizeSheet(t, id, true);
}

function binItems(id) {
  const s = S.session; if (!s) return [];
  return s.items.map((it, i) => [it, i]).filter(([it]) => it.bin === id);
}
function tagState(id, m) {
  if (m === 'scan' && S.ui.hand.length) return S.ui.hand.some(h => binsOf(h.t, h.id).includes(id)) ? { ring: '#F5C518', w: 6 } : { ring: 'rgba(154,163,174,.5)', w: 2 };
  if (m === 'scan') return S.bins[id] ? { ring: '#E6E8EB' } : { ring: '#F5C518', dash: 1 };
  if (m === 'assign') return { ring: '#F5C518', w: 4 };
  const its = binItems(id);
  if (!its.length) return { ring: 'rgba(154,163,174,.5)', w: 2 };
  if (its.some(([it]) => it.st === 'open')) return { ring: '#F5C518', w: 5 };
  return { ring: '#3FB950', w: 5, fill: 'rgba(63,185,80,.25)' };
}
// Up to four cells: 1, 2 or 4 across. More than four shows three and "+n".
function cells(list, render, moreAct) {
  const n = list.length;
  const show = n > 4 ? list.slice(0, 3) : list;
  const g = n === 1 ? 'g1' : n === 2 ? 'g2' : 'g4';
  let html = show.map(render).join('');
  if (n > 4) html += `<button class="c more" ${moreAct}>+${n - 3}</button>`;
  return { g, html };
}
// A bin's name shows only when it is the one tag in view.
const binName = (id, solo) => { const n = solo && S.bins[id] && S.bins[id].name; return n ? `<span class="bnm">${E(n)}</span>` : '' };
function card(id, m, tier, solo) {
  if (m === 'assign') {
    const a = S.ui.assign, cur = mapCur(); if (!cur) return null;
    // Just mapped here: green for a moment, and a second tap does nothing.
    if (flash && flash.tag === id && now() < flash.until) return { cls: 'done g1', act: '', label: `Mapped to bin ${id}`, html: ICON('check') };
    const b = S.bins[id], here = b && b.parts.some(p => same(p, cur.t, cur.id) && (p.c === 'all' || p.c.includes(cur.c)));
    return { cls: 'map g1' + (here ? ' here' : ''), act: 'map', label: `Map ${nm(cur.t, cur.id)} to bin ${id}`, html: here ? ICON('check') : '<span class="lb">Map</span>' };
  }
  if (m === 'scan' && S.ui.hand.length) {
    const mine = S.ui.hand.map((h, k) => [h, k]).filter(([h]) => binsOf(h.t, h.id).includes(id));
    if (!mine.length) return null;
    const r = cells(mine, ([h, k]) => `<button class="c nmd" data-act="put" data-i="${k}" aria-label="${E(nm(h.t, h.id))} put away"><span class="p">${img(h.t, h.id, 0, 1)}</span>${tier ? `<span class="t">${E(nm(h.t, h.id))}</span>` : ''}</button>`, 'data-act="put" data-i="' + mine[0][1] + '"');
    return { cls: r.g + ' lit', act: 'put', label: `Bin ${id}`, html: r.html };
  }
  if (m === 'scan') {
    const b = S.bins[id];
    if (!b || !b.parts.length && !b.img) return { cls: 'new g1', act: 'bin', label: `New bin ${id}`, html: (tier ? ICON('plus') : '+') + binName(id, solo) };
    if (b.img) return { cls: 'g1', act: 'bin', label: `Bin ${id}`, html: `<span class="c"><img class="pic" src="${Core.safeImg(b.img)}" alt=""></span>` + binName(id, solo) };
    const parts = tier === 0 ? b.parts.slice(0, 1) : b.parts;
    const r = cells(parts, p => {
      const c = p.c === 'all' ? 0 : p.c[0];
      return `<span class="c">${img(p.t, p.id, c, 1)}${tier === 2 ? `<span class="n">${E(nm(p.t, p.id))}</span>` : ''}${p.c !== 'all' && tier ? `<span class="s" style="background:${chex(c)}"></span>` : ''}</span>`;
    }, '');
    return { cls: r.g, act: 'bin', label: `Bin ${id}`, html: r.html + binName(id, solo) };
  }
  const its = binItems(id);
  if (!its.length) return null;
  const open = its.filter(([it]) => it.st === 'open');
  if (!open.length) return { cls: 'done g1', act: 'binlist', label: `Bin ${id} done`, html: ICON('check') };
  // Too small or too many to show every part: only say how many there are, so
  // the number can't be read as a quantity.
  if (open.length > 1 && tier === 0 || open.length > 4)
    return { cls: 'g1', act: 'binlist', label: `${open.length} parts in bin ${id}`, html: `<span class="c cnt"><b>${open.length}</b>parts</span>` + (tier ? binName(id, solo) : '') };
  const multi = S.session.src.length > 1;
  const r = cells(open, ([it, i]) => {
    const name = tier === 2 || Core.lookalike(pname(it.type, it.id)) ? nm(it.type, it.id) : '';
    return `<span class="cw">${tier === 2 ? sizeBtn(it.type, it.id, 'z') : ''}<button class="c${name ? ' nmd' : ''}" data-act="pick" data-i="${i}" aria-label="Pick ${E(nm(it.type, it.id))}"><span class="p">${img(it.type, it.id, it.color, 1)}<span class="q">${E(tier ? qtyTxt(it) : '×' + it.qty)}</span></span>` +
      (name ? `<span class="t">${E(name)}</span>` : '') + (multi && tier ? `<span class="s" style="background:${SRC_COL[it.src % 6]}"></span>` : '') + `</button></span>`;
  }, '');
  const x = tier === 2 && open.length === 1 ? `<button class="x" data-act="miss" data-i="${open[0][1]}" aria-label="Not available">${ICON('x')}</button>` : '';
  return { cls: r.g, act: open.length === 1 ? 'pick' : '', label: `Bin ${id}`, html: r.html + x + (open.length > 1 ? binName(id, solo) : '') };
}
$('#ov').onclick = e => {
  const card = e.target.closest('.oc'); if (!card) return;
  const b = e.target.closest('[data-act]');
  const a = b && b.dataset.act || card.dataset.act; if (!a) return;
  const tag = +card.dataset.tag;
  const i = +((b && b.dataset.i) ?? card.querySelector('[data-i]')?.dataset.i);
  if (a === 'bin') open({ t: 'bin', tag });
  else if (a === 'pick') pickItem(i);
  else if (a === 'miss') missItem(i);
  // A second tap right after picking the last part must not open anything.
  else if (a === 'binlist') { if (now() - lastPick > 1200) binList(tag) }
  else if (a === 'map') mapHere(tag);
  else if (a === 'put') putAway(i);
};

// ---------------- scan search ----------------
let qT = 0;
$('#q').oninput = () => { clearTimeout(qT); qT = setTimeout(showResults, 120) };
$('#q').onfocus = () => { if ($('#q').value.trim()) showResults() };
function closeResults() { $('#results').hidden = true }
function showResults() {
  const q = $('#q').value.trim(), r = $('#results');
  if (!q) return closeResults();
  let html = '';
  const bm = q.match(/^#?(\d+)$/), ql0 = q.toLowerCase();
  const bins = Object.values(S.bins).filter(b => bm ? b.id === +bm[1] : b.name && b.name.toLowerCase().includes(ql0)).slice(0, 5);
  for (const b of bins) html += `<button data-bin="${b.id}"><span class="th">${ICON('scan')}</span><span style="display:flex;flex-direction:column;flex:1"><b>${b.name ? E(b.name) : 'Bin #' + b.id}</b><span class="nm">${sub(b.name ? '#' + b.id : '', b.parts.length + ' parts')}</span></span></button>`;
  const hits = find(q, 40);
  const ql = q.toLowerCase();
  if (!hits.some(h => h.idl === ql) && /^[\w.-]+$/.test(q) && /\d/.test(q) && !/\d\s*x\s*\d/i.test(q)) hits.unshift({ type: 'P', id: q, name: '' });
  for (const h of hits) {
    const b = binOf(h.type, h.id);
    const [ti, no] = label(h.type, h.id);
    html += `<button data-t="${E(h.type)}" data-id="${E(h.id)}"><span class="th">${img(h.type, h.id, 0)}</span><span style="display:flex;flex-direction:column;flex:1"><b>${ti}</b><span class="nm">${no}</span></span><span class="bn">${b != null ? '#' + b : '+'}</span></button>`;
  }
  r.innerHTML = html || `<div class="muted" style="padding:16px">${NAMES.size ? 'No match' : builtinErr ? builtinErr + ' · type a part number' : 'Loading part names…'}</div>`;
  r.hidden = false;
}
$('#results').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  closeResults(); $('#q').blur();
  if (b.dataset.bin) return open({ t: 'bin', tag: +b.dataset.bin });
  const t = b.dataset.t, id = b.dataset.id, bin = binOf(t, id);
  if (bin != null) takeInHand(t, id);
  else startAssign({ t, id, c: 0, from: 'search' });
};
document.addEventListener('pointerdown', e => { if (!e.target.closest('#results,#scanBar')) closeResults() });

// ---------------- map mode (scan a bin for each part) ----------------
// S.ui.assign = {q:[{t,id,cs:[colors],force}], i, total, one, from}. Each part
// is shown above the camera; tapping Map on a bin puts it there and moves on.
const unmappedCs = it => it.cs.filter(c => binFor(it.t, it.id, c) == null);
const needsMap = it => it.force || unmappedCs(it).length > 0;
function mapCur() {
  const a = S.ui.assign; if (!a || !a.q) return null;
  const it = a.q[a.i]; if (!it) return null;
  const c = unmappedCs(it)[0] ?? it.cs[0] ?? 0;
  return { t: it.t, id: it.id, c };
}
function startMap(q, from) {
  q = q.filter(needsMap);
  if (!q.length) return false;
  S.ui.assign = { q, i: 0, total: q.length, one: false, from };
  S.ui.page = null;
  warm(q.map(it => [it.t, it.id, it.cs[0]]));
  save('ui'); closeResults(); draw();
  return true;
}
function startAssign(a) { startMap([{ t: a.t, id: a.id, cs: [a.c || 0], force: true }], a.from) }
// Mapping started from Exceptions goes back there.
function endMap(a) { S.ui.assign = null; if (a && a.from === 'exc') S.ui.page = { t: 'exc' }; save('ui'); draw() }
function endAssign() { endMap(S.ui.assign) }
function mapNext() {
  const a = S.ui.assign;
  while (a.i < a.q.length && !needsMap(a.q[a.i])) a.i++;
  if (a.i >= a.q.length) { endMap(a); return false }
  save('ui'); ver++; draw(); return true;
}
let flash = null;
function mapHere(tag) {
  const a = S.ui.assign, cur = mapCur(); if (!cur) return;
  if (flash && flash.tag === tag && now() < flash.until) return;
  const before = snap('bins', 'session', 'ui', 'exc', 'cfg');
  const it = a.q[a.i];
  const moved = assign(tag, cur.t, cur.id, a.one && cur.c ? [cur.c] : 'all');
  remap(); buzz();
  it.force = false;
  flash = { tag, until: now() + 1000 };
  const fl = flash;
  setTimeout(() => { if (flash === fl) flash = null; ver++; layout() }, 1000);
  // "Only this color" leaves the part's other colors in the list to map next.
  if (!unmappedCs(it).length) { a.i++; a.one = false }
  const more = mapNext();
  toast(`${nm(cur.t, cur.id)} → #${tag}${moved.length ? ' (was #' + moved.join(', #') + ')' : ''}${more ? '' : ' · all mapped'}`, () => restore(before));
}
function mapSkip() {
  const a = S.ui.assign, cur = mapCur(); if (!cur) return;
  const before = snap('exc', 'ui', 'cfg');
  const it = a.q[a.i];
  // Skipping a common part means "don't have it": nothing to fix later, and it is not asked again.
  if (a.from === 'common') { S.cfg.skipped = [...new Set([...S.cfg.skipped, cur.id])]; save('cfg') }
  else for (const c of unmappedCs(it).length ? unmappedCs(it) : [cur.c]) addExc('unassigned', { t: cur.t, id: cur.id, c });
  a.q[a.i].force = false; a.i++; a.one = false;
  mapNext();
  toast(`${nm(cur.t, cur.id)} skipped`, () => restore(before));
}
function drawAssignBar() {
  const a = S.ui.assign, cur = mapCur();
  if (!cur) { S.ui.assign = null; save('ui'); return draw() }
  const [ti, no] = label(cur.t, cur.id);
  const done = a.i, pct = a.total ? done / a.total * 100 : 0;
  $('#assignBar').innerHTML = `<b class="sm" style="font-size:14px">Scan the bin for this part</b><div class="l1"><button class="ib" id="aClose" aria-label="Stop mapping">${ICON('x')}</button>
    <span class="th big">${img(cur.t, cur.id, cur.c)}</span>
    <span style="display:flex;flex-direction:column;flex:1;min-width:0"><b style="font-size:17px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${ti}</b><span class="sm muted">${no}</span></span>
    ${a.total > 1 ? `<button class="btn ghost" id="aSkip" style="height:44px;flex:none;padding:0 14px">Skip</button>` : ''}</div>
   <div style="display:flex;align-items:center;gap:8px">${cur.c ? `<button class="chip ${a.one ? '' : 'on'}" data-one="0" style="height:32px">All colors</button><button class="chip ${a.one ? 'on' : ''}" data-one="1" style="height:32px"><span class="dot" style="background:${chex(cur.c)}"></span>${E(cname(cur.c))} only</button>` : ''}
    ${a.total > 1 ? `<span class="bar6"><i style="width:${pct}%"></i></span><b class="sm">${done}/${a.total}</b>` : ''}</div>`;
  $('#aClose').onclick = endAssign;
  if ($('#aSkip')) $('#aSkip').onclick = mapSkip;
  $('#assignBar').querySelectorAll('[data-one]').forEach(b => b.onclick = () => { a.one = b.dataset.one === '1'; save('ui'); ver++; drawAssignBar(); layout() });
}
// Unmapped parts of these lists, one entry per part with its colors.
function mapQueue(lists, sort = true) {
  const m = new Map();
  for (const l of lists) for (const i of l.items) {
    if (!Core.wanted(i) || binFor(i.type, i.id, i.color) != null) continue;
    const k = pkey(i.type, i.id);
    const o = m.get(k) || m.set(k, { t: i.type, id: canon(i.type, i.id), cs: [] }).get(k);
    if (!o.cs.includes(i.color)) o.cs.push(i.color);
  }
  const q = [...m.values()];
  return sort ? q.sort((x, y) => x.id.localeCompare(y.id, undefined, { numeric: true })) : q;
}
async function offerMap() {
  await namesReady; // other part numbers must be known first, or mapped parts look unmapped
  const keys = S.ui.fresh || [];
  if (!keys.length) return;
  if (S.ui.assign || !$('#modal').hidden || !(mode() === 'data' || mode() === 'nopick')) return;
  S.ui.fresh = []; save('ui');
  const lists = S.lists.filter(l => keys.includes(l.key));
  const q = mapQueue(lists);
  if (!q.length) return;
  const n = q.length;
  if (!await confirmBox(`${lists.length > 1 ? 'These lists contain' : 'This list contains'} ${n} part${n === 1 ? '' : 's'} with no known bin location${n === 1 ? '' : 's'}. Map ${n === 1 ? 'it' : 'them'} now?`, 'Map', false, 'Not now')) return;
  startMap(q, 'list');
}
function addExc(kind, a, note) {
  const k = kind + '|' + pkey(a.t, a.id) + '|' + (a.c || 0);
  if (S.exc.some(x => x.k === k)) return;
  S.exc.unshift({ k, kind, t: a.t, id: a.id, c: a.c || 0, note: note || '', at: now() });
  save('exc');
}

// ---------------- pick session ----------------
function remap() {
  const s = S.session; if (!s) return;
  for (const it of s.items) if (it.st === 'open' || it.bin == null) it.bin = binFor(it.type, it.id, it.color);
  save('session'); ver++;
}
function avgFor(bin) {
  const st = S.stats[bin];
  if (st && st.n) return st.ms / st.n;
  let n = 0, ms = 0; for (const v of Object.values(S.stats)) { n += v.n; ms += v.ms }
  return n ? ms / n : 20000;
}
const estimate = items => items.reduce((a, it) => a + avgFor(it.bin), 0);
function startPick(keys) {
  const lists = S.lists.filter(l => keys.includes(l.key));
  if (!lists.length) return;
  // Only what is still wanted: a list can say some are already filled.
  const items = [], full = [];
  lists.forEach((l, src) => { for (const i of l.items) {
    const o = { ...i, src }, left = Core.wanted(i);
    if (left) items.push({ ...o, qty: left, st: 'open', bin: binFor(i.type, i.id, i.color) }); else full.push(o);
  } });
  if (!items.length) return toast('Nothing left to pick');
  if (S.session && S.session.done) keepReport();
  const at = new Map(Core.shelfRoute(S.places, [...new Set(items.map(i => i.bin).filter(b => b != null))]).map((b, k) => [b, k]));
  items.sort((a, b) => (at.get(a.bin) ?? 1e9) - (at.get(b.bin) ?? 1e9));
  S.session = { at: now(), last: now(), active: 0, src: lists.map(l => ({ key: l.key, name: l.name, ref: l.ref ?? null })), items, full, est: 0, choice: {} };
  S.session.est = estimate(items);
  seenSince.clear(); way.tag = way.pin = null; way.later.clear();
  save('session'); go('pick');
}
// Finished picks move to Reports, newest first.
function keepReport() { S.history = [S.session, ...S.history].sort((a, b) => b.done - a.done).slice(0, 20); S.session = null; save('history', 'session') }
let lastPick = 0;
function timing(it) {
  lastPick = now();
  const s = S.session, t = now();
  const from = Math.max(s.last, seenSince.get(it.bin) ?? s.last);
  const dur = Math.min(300000, Math.max(0, t - from));
  s.active += Math.min(300000, t - s.last);
  s.last = t;
  for (const [id] of vis) seenSince.set(id, t);
  for (const id of [...seenSince.keys()]) if (!vis.has(id)) seenSince.delete(id);
  return dur;
}
// quiet: the bin list shows its own undo instead of the toast.
function pickItem(i, quiet) {
  const s = S.session, it = s.items[i]; if (!it || it.st !== 'open') return;
  const before = snap('session', 'stats');
  const dur = timing(it);
  it.st = 'picked'; it.dur = dur; it.t = now();
  if (it.bin != null) { const st = S.stats[it.bin] || (S.stats[it.bin] = { n: 0, ms: 0, picks: 0 }); st.n++; st.ms += dur; st.picks++ }
  save('session', 'stats'); buzz(); ver++; layout(); drawPickBar(); badge();
  if (!quiet) toast(`${nm(it.type, it.id)} · ${cname(it.color)} ×${it.qty}`, () => restore(before));
}
function missItem(i, quiet) {
  const s = S.session, it = s.items[i]; if (!it || it.st !== 'open') return;
  const before = snap('session');
  timing(it);
  it.st = 'missing'; it.t = now();
  save('session'); buzz(); ver++; layout(); drawPickBar(); badge();
  if (!quiet) toast(`${nm(it.type, it.id)} missing`, () => restore(before), 6000, it.qty > 1 ? { label: 'Found some', fn: () => foundSome(i, before) } : null);
}
// Fewer than wanted: it.got is how many were found, and only the rest is missing.
const lack = it => it.qty - (it.st === 'picked' ? it.qty : it.got || 0);
async function foundSome(i, before, quiet) {
  const s = S.session, n = await askNumber(`Found how many of ${s.items[i].qty}?`, s.items[i].qty);
  const it = s.items[i];
  if (n == null || S.session !== s || it.st !== 'missing') return;
  delete it.got;
  if (n >= it.qty) it.st = 'picked'; else if (n) it.got = n;
  undoKeys = ['session', 'stats'];
  save('session'); ver++; if (S.ui.page) drawPage(); else { layout(); drawPickBar() } badge();
  if (!quiet) toast(`${nm(it.type, it.id)} · ${n} of ${it.qty} found`, () => restore(before));
}
// Undo a pick after its toast is gone.
function reopenItem(i) {
  const s = S.session, it = s.items[i]; if (!it || it.st === 'open') return;
  const st = S.stats[it.bin];
  if (it.st === 'picked' && st && it.dur != null) { st.n = Math.max(0, st.n - 1); st.ms = Math.max(0, st.ms - it.dur); st.picks = Math.max(0, st.picks - 1) }
  it.st = 'open'; delete it.dur; delete it.t; delete it.got; it.bin = binFor(it.type, it.id, it.color);
  save('session', 'stats'); ver++; layout(); drawPickBar(); badge();
}
function badge() { const n = S.session && !S.session.done ? S.session.items.filter(i => i.st === 'open').length : 0; $('#pickBadge').hidden = !n; $('#pickBadge').textContent = n }
function drawPickBar() {
  const s = S.session, its = s.items;
  const done = its.filter(i => i.st !== 'open').length, todo = its.filter(i => i.st === 'open');
  const un = todo.filter(i => i.bin == null).length;
  const left = estimate(todo.filter(i => i.bin != null));
  $('#pickBar').innerHTML = `<div class="l1"><span style="flex:1;display:flex;align-items:center;gap:6px;min-width:0"><b style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${E(s.src[0].name)}</b>${s.src.length > 1 ? `<span class="chip" style="height:24px;padding:0 6px">+${s.src.length - 1}</span>` : ''}</span>
   ${un ? `<button class="ib" id="pUn" aria-label="${un} parts without a bin" style="position:relative;color:var(--warn)">${ICON('warn')}<span class="badge" style="position:absolute;top:-6px;right:-6px">${un}</span></button>` : ''}
   <button class="ib" id="pDis" aria-label="Discard pick">${ICON('trash')}</button><button class="btn pri" id="pFin" style="height:44px">Finish</button></div>
   <div style="display:flex;align-items:center;gap:10px"><span class="bar6"><i style="width:${its.length ? done / its.length * 100 : 0}%"></i></span><b class="sm">${done}/${its.length}</b><span class="sm muted">${mins(s.active)} · ~${mins(left)}</span></div>`;
  $('#pFin').onclick = finish;
  $('#pDis').onclick = async () => {
    const orders = s.src.some(x => x.ref != null);
    if (!await confirmBox(`Discard this pick? Picked marks are cleared${orders ? ' and orders stay open' : ''}. Lists stay.`, 'Discard')) return;
    S.session = null; save('session'); go('data');
  };
  if (un) $('#pUn').onclick = () => open({ t: 'unassigned' });
}
function drawNoPick() {
  const s = S.session;
  $('#vPick').innerHTML = `<div class="stack" style="min-height:100%;justify-content:center;align-items:center;text-align:center">
    ${s && s.done ? `<button class="btn pri" id="npRep">Report</button>` : `<span class="muted">No pick running</span><button class="btn sec" id="npData">Choose lists</button>`}</div>`;
  if ($('#npData')) $('#npData').onclick = () => go('data');
  if ($('#npRep')) $('#npRep').onclick = () => open({ t: 'report' });
  if ((S.ui.fresh || []).length) setTimeout(offerMap, 0);
}
async function finish() {
  const s = S.session, todo = s.items.filter(i => i.st === 'open');
  if (todo.length && !await confirmBox(`Finish with ${todo.length} not picked? ${todo.length === 1 ? 'It counts' : 'They count'} as missing.`, 'Finish', false)) return;
  for (const it of s.items) {
    if (it.st !== 'picked' && it.bin == null) addExc('unassigned', { t: it.type, id: it.id, c: it.color });
    else if (it.st === 'missing') addExc('missing', { t: it.type, id: it.id, c: it.color }, '#' + it.bin);
  }
  // Never looked for, so not an exception: only missing from this pick.
  for (const it of todo) { it.st = 'missing'; it.t = now() }
  s.done = now();
  // Finished lists are not chosen for the next pick.
  const keys = new Set(s.src.map(x => x.key));
  S.ui.sel = S.ui.sel.filter(k => !keys.has(k));
  save('session', 'ui'); queueResults(s); open({ t: 'report' });
}
// The list stays open while picking. A row just picked shows Undo with a
// countdown, then goes gray; rows keep their place until the list is reopened.
function binList(tag) {
  const s = S.session, b = S.bins[tag], fresh = new Map(); // item -> timer of its countdown
  const its = binItems(tag).sort((a, b) => (a[0].st !== 'open') - (b[0].st !== 'open'));
  const row = i => {
    const it = s.items[i], open = it.st === 'open', hot = !open && fresh.has(i), n = E(nm(it.type, it.id));
    const st = it.st === 'picked' ? 'Picked' : it.got ? `${it.got} of ${it.qty}` : 'Missing';
    const main = `<span class="th">${img(it.type, it.id, it.color)}</span>
     <span class="grow"><b>${n}</b><span class="sm muted" style="display:flex;align-items:center;gap:6px"><span class="dot" style="background:${chex(it.color)}"></span>${E(cname(it.color))} ${E(qtyTxt(it))}</span></span>`;
    const css = 'flex:1;display:flex;align-items:center;gap:10px;text-align:left;min-height:44px';
    if (hot) return `<div style="${css}">${main}</div>${it.st === 'missing' && !it.got && it.qty > 1 ? `<button class="ubtn" data-act="found" data-i="${i}">Found some</button>` : ''}<button class="ubtn" data-act="reopen" data-i="${i}" aria-label="Undo ${n}">Undo</button><i class="cd"></i>`;
    return `<button data-act="${open ? 'pick' : 'reopen'}" data-i="${i}" style="${css}${open ? '' : ';opacity:.55'}">${main}
     ${open ? '' : `<span class="sm" style="font-weight:700">${st} · undo</span>`}</button>${sizeBtn(it.type, it.id)}${open ? `<button class="ib" data-act="miss" data-i="${i}" aria-label="Not available">${ICON('x')}</button>` : ''}`;
  };
  const sh = sheet(`<div class="hd"><h1>#${tag}${b && b.name ? ' ' + E(b.name) : ''}</h1><button class="btn ghost" id="blDone" style="height:44px">Done</button></div><div class="list">${its.map(([, i]) => `<div class="mrow" data-row="${i}">${row(i)}</div>`).join('')}</div>`,
    () => { for (const t of fresh.values()) clearTimeout(t); fresh.clear() });
  const list = sh.querySelector('.list');
  const redraw = i => {
    const el = list.querySelector(`[data-row="${i}"]`); if (!el || !list.isConnected) return;
    if (s.items[i].st === 'open' && s.items[i].bin !== tag) return el.remove(); // its part was moved meanwhile
    el.innerHTML = row(i);
    const cd = el.querySelector('.cd'); if (cd) cd.animate([{ width: '100%' }, { width: '0%' }], { duration: 6000, easing: 'linear' });
  };
  const cool = i => { clearTimeout(fresh.get(i)); fresh.delete(i) };
  const heat = i => { cool(i); fresh.set(i, setTimeout(() => { cool(i); redraw(i) }, 6000)); redraw(i) };
  $('#blDone').onclick = closeSheet;
  list.onclick = async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (S.session !== s) return closeSheet();
    const i = +b.dataset.i, a = b.dataset.act;
    if (a === 'reopen') { cool(i); reopenItem(i); return redraw(i) }
    if (a === 'found') { cool(i); await foundSome(i, null, true); if (S.session !== s || !list.isConnected || $('#sheet').hidden) return; return heat(i) }
    if (a === 'pick') pickItem(i, true); else missItem(i, true);
    heat(i);
  };
}

// ---------------- full pages ----------------
function drawPage() {
  const p = S.ui.page, f = $('#full');
  f.scrollTop = 0;
  ({ bin: pageBin, report: pageReport, unassigned: pageUnassigned, exc: pageExc, slot: pageSlot, cat: pageCat, reports: pageReports, server: pageServer })[p.t](f, p);
}
const head = (title, extra = '') => `<div class="hd"><button class="ib" data-back aria-label="Back">${ICON('back')}</button><h1>${title}</h1>${extra}</div>`;
$('#full').addEventListener('click', e => { if (e.target.closest('[data-back]')) back() });

function pageBin(f, p) {
  const tag = p.tag, b = S.bins[tag] || { id: tag, parts: [] };
  f.innerHTML = head(`#${tag}`, `<input id="bName" placeholder="Name" value="${E(b.name || '')}" maxlength="60" autocomplete="off" aria-label="Bin name" style="flex:1.6">`) + `
   <div style="position:relative"><input id="bq" type="search" placeholder="Part name or #" autocomplete="off" aria-label="Add part"><div id="bres" class="card list" style="margin-top:4px;overflow:hidden" hidden></div></div>
   <div class="list" id="bparts">${b.parts.map((pt, k) => `
    <div class="card" style="padding:12px;display:flex;flex-direction:column;gap:10px;${p.hl && p.hl === pkey(pt.t, pt.id) ? 'border-color:var(--acc)' : ''}">
     <div style="display:flex;align-items:center;gap:10px">${b.parts.length > 1 ? `<button class="grip" data-grip="${k}" aria-label="Drag to reorder">${ICON('grip')}</button>` : ''}<span class="th">${img(pt.t, pt.id, pt.c === 'all' ? 0 : pt.c[0])}</span>
      <span style="display:flex;flex-direction:column;flex:1">${(([ti, no]) => `<b>${ti}</b><span class="sm muted">${sub(no, (n => n ? `+${n} mold variant${n > 1 ? 's' : ''}` : '')(molds(pt.t, pt.id, tag)))}</span>`)(label(pt.t, pt.id))}</span>${sizeBtn(pt.t, pt.id)}
      <button class="ib" style="border:0;background:none" data-rm="${k}" aria-label="Remove ${E(nm(pt.t, pt.id))}">${ICON('x')}</button></div>
     <div style="display:flex;gap:6px;flex-wrap:wrap">${pt.c === 'all'
      ? `<button class="chip on" data-some="${k}">All colors</button>`
      : `<button class="chip" data-all="${k}">All</button>` + pt.c.map(c => `<button class="chip" data-rmc="${k}:${c}"><span class="dot" style="background:${chex(c)}"></span>${E(cname(c))}</button>`).join('')}
      <button class="chip" data-addc="${k}" aria-label="Add color" style="border:1px dashed #56616E;background:none;width:36px;justify-content:center;padding:0">${ICON('plus')}</button></div>
    </div>`).join('')}</div>
   <div class="card" style="display:flex;align-items:center;gap:12px;padding:10px 12px">
    ${b.img ? `<img src="${Core.safeImg(b.img)}" alt="" style="width:72px;height:54px;border-radius:8px;object-fit:cover">` : `<span class="th" style="width:72px;height:54px">${ICON('cam')}</span>`}
    <span class="muted" style="flex:1">Bin image</span>
    ${b.img ? `<button class="ib" id="bImgRm" aria-label="Remove image">${ICON('x')}</button>` : ''}
    <label class="ib" aria-label="Take photo" style="cursor:pointer">${ICON('cam')}<input id="bImg" type="file" accept="image/*" capture="environment" hidden></label></div>
   ${S.bins[tag] ? `<button class="btn dang" id="bDel">${ICON('trash')}Delete bin</button>` : ''}`;
  const q = $('#bq'), res = $('#bres');
  q.oninput = () => {
    const v = q.value.trim(); if (!v) { res.hidden = true; return }
    const hits = find(v, 8);
    if (!hits.some(h => h.idl === v.toLowerCase()) && /^[\w.-]+$/.test(v) && /\d/.test(v) && !/\d\s*x\s*\d/i.test(v)) hits.unshift({ type: 'P', id: v, name: '' });
    res.innerHTML = hits.map(h => { const ob = binOf(h.type, h.id), [ti, no] = label(h.type, h.id); return `<button data-t="${E(h.type)}" data-id="${E(h.id)}" style="min-height:52px;display:flex;align-items:center;gap:10px;padding:4px 12px;text-align:left"><span class="th" style="width:36px;height:36px">${img(h.type, h.id, 0)}</span><span style="display:flex;flex-direction:column;flex:1;min-width:0"><b style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${ti}</b><span class="sm muted">${no}</span></span>${ob != null && ob !== tag ? `<span class="sm" style="color:var(--warn)">#${ob}</span>` : ''}</button>` }).join('');
    res.hidden = !hits.length;
  };
  res.onclick = e => {
    const h = e.target.closest('[data-id]'); if (!h) return;
    const before = snap('bins', 'session', 'exc');
    const moved = assign(tag, h.dataset.t, h.dataset.id, 'all'); remap();
    p.hl = pkey(h.dataset.t, h.dataset.id); save('ui'); drawPage();
    if (moved.length) toast(`Moved from #${moved.join(', #')}`, () => { restore(before) });
    setTimeout(() => $('#bq')?.focus(), 0);
  };
  f.querySelector('#bparts').onclick = e => {
    const t = e.target.closest('button'); if (!t) return;
    const bin = S.bins[tag];
    const before = snap('bins', 'session', 'exc');
    const done = (msg) => { bin.parts = bin.parts.filter(x => x.c === 'all' || x.c.length); relook(); remap(); save('bins'); drawPage(); if (msg) toast(msg, () => restore(before)) };
    if (t.dataset.rm != null) { const pt = bin.parts.splice(+t.dataset.rm, 1)[0]; done(`${nm(pt.t, pt.id)} removed`) }
    else if (t.dataset.all != null) { const pt = bin.parts[+t.dataset.all]; const moved = assign(tag, pt.t, pt.id, 'all'); done(moved.length ? `Moved from #${moved.join(', #')}` : '') }
    else if (t.dataset.rmc) { const [k, c] = t.dataset.rmc.split(':').map(Number); const pt = bin.parts[k]; pt.c = pt.c.filter(x => x !== c); done(`${cname(c)} removed`) }
    else if (t.dataset.some != null || t.dataset.addc != null) colorPicker(tag, +(t.dataset.some ?? t.dataset.addc));
  };
  $('#bName').onchange = () => {
    const v = $('#bName').value.trim().slice(0, 60);
    if (v) ensureBin(tag).name = v; else if (S.bins[tag]) delete S.bins[tag].name;
    save('bins'); ver++;
  };
  // Drag a part by its handle to reorder. The first part is the one a far-away tag shows.
  f.querySelector('#bparts').onpointerdown = e => {
    const g = e.target.closest('[data-grip]'); if (!g) return;
    document.activeElement?.blur();  // saves a name being typed before the page redraws
    e.preventDefault();
    const list = f.querySelector('#bparts'), rows = [...list.children], from = +g.dataset.grip, row = rows[from];
    const box = rows.map(r => r.getBoundingClientRect()), y0 = e.clientY, step = box[from].height + 6;
    let to = from;
    g.setPointerCapture(e.pointerId);
    row.style.position = 'relative'; row.style.zIndex = 2;
    const move = ev => {
      const dy = ev.clientY - y0, mid = box[from].top + box[from].height / 2 + dy;
      row.style.transform = `translateY(${dy}px)`;
      to = box.filter((b, i) => i !== from && b.top + b.height / 2 < mid).length;
      rows.forEach((r, i) => { if (i !== from) r.style.transform = from < to && i > from && i <= to ? `translateY(${-step}px)` : from > to && i >= to && i < from ? `translateY(${step}px)` : '' });
    };
    const up = () => {
      g.onpointermove = g.onpointerup = g.onpointercancel = null;
      rows.forEach(r => { r.style.transform = '' });
      const bin = S.bins[tag];
      if (to !== from && bin) { const [pt] = bin.parts.splice(from, 1); bin.parts.splice(to, 0, pt); save('bins'); ver++ }
      drawPage();
    };
    g.onpointermove = move; g.onpointerup = g.onpointercancel = up;
  };
  $('#bImg').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    let bm; try { bm = await createImageBitmap(file) } catch (x) { return toast('Picture could not be read') }
    const sc = Math.min(1, 480 / Math.max(bm.width, bm.height));
    const c = document.createElement('canvas'); c.width = bm.width * sc; c.height = bm.height * sc; c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
    ensureBin(tag).img = c.toDataURL('image/jpeg', 0.8); save('bins'); ver++; drawPage();
  };
  if ($('#bImgRm')) $('#bImgRm').onclick = () => { const before = snap('bins'); delete S.bins[tag].img; save('bins'); ver++; drawPage(); toast('Image removed', () => restore(before)) };
  if ($('#bDel')) $('#bDel').onclick = async () => {
    if (!await confirmBox(`Delete bin #${tag}?`)) return;
    const before = snap('bins', 'stats', 'session');
    delete S.bins[tag]; delete S.stats[tag]; relook(); remap(); save('bins', 'stats'); ver++; back();
    toast(`Bin #${tag} deleted`, () => restore(before));
  };
}
function colorPicker(tag, k) {
  const pt = S.bins[tag].parts[k];
  const all = [...COLORS.entries()].sort((a, b) => a[1].n.localeCompare(b[1].n));
  const sel = new Set(pt.c === 'all' ? [] : pt.c);
  const render = (q = '') => all.filter(([, v]) => v.n.toLowerCase().includes(q.toLowerCase())).map(([id, v]) =>
    `<button class="li" data-c="${id}" style="min-height:48px"><span class="dot" style="background:#${Core.hex6(v.h) || '888888'}"></span><span class="grow">${E(v.n)}</span>${sel.has(id) ? `<span style="color:var(--acc);padding-right:8px">${ICON('check')}</span>` : ''}</button>`).join('');
  sheet(`<input id="cq" type="search" placeholder="Color" autocomplete="off"><div class="list" id="cl" style="max-height:50vh;overflow:auto">${render()}</div><button class="btn pri" id="cOk">Done</button>`, () => {
    if (sel.size) { pt.c = []; assign(tag, pt.t, pt.id, [...sel]) } else assign(tag, pt.t, pt.id, 'all');
    remap(); ver++; drawPage();
  });
  $('#cq').oninput = () => { $('#cl').innerHTML = render($('#cq').value) };
  $('#cl').onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; const c = +b.dataset.c; sel.has(c) ? sel.delete(c) : sel.add(c); $('#cl').innerHTML = render($('#cq').value) };
  $('#cOk').onclick = closeSheet;
}

function pageUnassigned(f) {
  const s = S.session;
  const its = s.items.map((it, i) => [it, i]).filter(([it]) => it.st === 'open' && it.bin == null);
  f.innerHTML = head('No bin', its.length > 1 ? `<button class="btn pri" id="uAll" style="height:44px">Map all</button>` : '') + `<div class="list">${its.map(([it, i]) => `
   <div class="mrow"><button data-a="${i}" style="flex:1;display:flex;align-items:center;gap:10px;text-align:left;min-height:44px"><span class="th">${img(it.type, it.id, it.color)}</span>
    <span style="display:flex;flex-direction:column">${(([ti, no]) => `<b>${ti} <span class="muted" style="font-weight:500">×${it.qty}</span></b><span class="sm muted">${sub(no, E(cname(it.color)))}</span>`)(label(it.type, it.id))}</span></button>
    <button class="ib" data-m="${i}" aria-label="Not available">${ICON('x')}</button></div>`).join('') || '<span class="muted">All parts have bins</span>'}</div>`;
  f.querySelector('.list').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.a != null) { const it = s.items[+b.dataset.a]; S.ui.page = null; startAssign({ t: it.type, id: it.id, c: it.color, from: 'pick' }) }
    else { missItem(+b.dataset.m); drawPage() }
  };
  if ($('#uAll')) $('#uAll').onclick = () => startMap(mapQueue([{ items: its.map(([it]) => it) }]), 'pick');
}

function pageReport(f) {
  const s = S.session;
  if (!s) return back();
  const its = s.items, picked = its.filter(i => i.st === 'picked'), miss = its.map((it, i) => [it, i]).filter(([it]) => it.st === 'missing');
  const bins = new Set(its.map(i => i.bin).filter(b => b != null));
  const per = {};
  for (const it of picked) if (it.bin != null && it.dur != null) { const o = per[it.bin] || (per[it.bin] = { n: 0, ms: 0 }); o.n++; o.ms += it.dur }
  const slow = Object.entries(per).map(([b, o]) => [b, o.ms / o.n]).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const mx = slow.length ? slow[0][1] : 1;
  const kept = s.src.map(x => S.lists.find(l => l.key === x.key && l.fmt !== 'server')).filter(Boolean);
  f.innerHTML = `<div class="hd"><h1>${E(s.src[0].name)}${s.src.length > 1 ? ` <span class="sm muted">+${s.src.length - 1}</span>` : ''}</h1><button class="ib" id="rClose" aria-label="Close">${ICON('x')}</button></div>
   <div class="tiles">
    <div class="tile"><span class="big">${picked.length}<span class="muted" style="font-size:15px">/${its.length}</span></span><span class="sm muted">Picked</span></div>
    <div class="tile"><span class="big">${clock(s.active)}</span><span class="sm muted">Est ${clock(s.est)}</span></div>
    <div class="tile"><span class="big">${bins.size}</span><span class="sm muted">Bins</span></div>
    <div class="tile" style="${miss.length ? 'background:#2A1E14;border-color:#5A3A1E' : ''}"><span class="big" style="${miss.length ? 'color:var(--warn)' : ''}">${miss.length}</span><span class="sm muted">Missing</span></div></div>
   ${slow.length ? `<div class="card" style="padding:12px;display:flex;flex-direction:column;gap:8px"><span class="lbl" style="padding:0">Slowest bins</span>
    ${slow.map(([b, ms]) => `<div style="display:flex;align-items:center;gap:10px;font-size:13px"><b style="width:44px">#${b}</b><span class="bar6"><i style="width:${ms / mx * 100}%;background:var(--warn)"></i></span><span class="muted" style="width:36px;text-align:right">${Math.round(ms / 1000)}s</span></div>`).join('')}</div>` : ''}
   ${s.src.some(x => x.ref != null) ? `<div class="sm muted" id="rSync" style="display:flex;align-items:center;gap:6px">${ICON('sync')}${sentState(s)}</div>` : ''}
   <div class="stack" style="gap:8px">
    ${miss.length ? `<span class="lbl">Export missing part lists</span><div class="row2"><button class="btn pri" id="rXml">${ICON('down')}BL</button><button class="btn sec" id="rCopy">Copy BL</button><button class="btn sec" id="rCsv">${ICON('down')}PAB</button></div><span class="sm muted" id="rLeft"></span>` : ''}
    <button class="btn ghost" id="rFill">${ICON('down')}Export WL with quantities filled</button>
    ${kept.map(l => `<button class="btn ghost" data-dl="${l.key}">${ICON('trash')}Delete list${kept.length > 1 ? ' · ' + E(l.name) : ''}</button>`).join('')}</div>
   ${miss.length ? `<div class="list"><span class="lbl">Missing</span>${miss.map(([it, i]) => `
    <div class="mrow"><span class="th" style="width:36px;height:36px">${img(it.type, it.id, it.color)}</span>
     <a href="https://www.bricklink.com/v2/catalog/catalogitem.page?${it.type}=${encodeURIComponent(it.id)}${it.color ? '&C=' + it.color : ''}#T=P" target="_blank" rel="noopener" style="display:flex;flex-direction:column;flex:1;color:inherit;text-decoration:none">${(([ti, no]) => `<b style="font-size:13px">${ti} <span class="muted" style="font-weight:500">×${lack(it)}${it.got ? ` of ${it.qty}` : ''}</span></b><span class="sm muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${sub(no, E(cname(it.color)))}</span>`)(label(it.type, it.id))}</a>
</div>`).join('')}</div>` : ''}`;
  const name = fileName(s.src.map(x => x.name).join('+'));
  // Exports use BrickLink's own part numbers, whatever the list came with.
  const out = it => ({ type: it.type, id: canon(it.type, it.id), color: it.color, qty: it.qty, ...(it.cond ? { cond: it.cond } : {}), ...(it.max ? { max: it.max } : {}), ...(it.rem ? { rem: it.rem } : {}) });
  const missing = () => Core.mergeItems(miss.map(([it]) => ({ ...out(it), qty: lack(it) })));
  if ($('#rXml')) $('#rXml').onclick = () => download(`missing-${name}.xml`, Core.wantedXml(missing()), 'application/xml');
  if ($('#rCopy')) $('#rCopy').onclick = async () => { try { await navigator.clipboard.writeText(Core.wantedXml(missing())); toast('Copied. Paste under BrickLink XML format.') } catch (e) { toast('Copy failed') } };
  if ($('#rCsv')) {
    const show = o => { const n = $('#rLeft'); if (n) n.textContent = o.left.length ? `PAB leaves out ${o.left.length} with no LEGO number: ${[...new Set(o.left.map(i => nm(i.type, i.id)))].slice(0, 3).join(', ')}${o.left.length > 3 ? '…' : ''}` : '' };
    const make = async () => Core.pabCsv(missing(), await loadElements());
    $('#rCsv').onclick = async () => {
      try {
        const o = await make(); show(o);
        if (!o.files.length) return toast('No LEGO numbers for these parts');
        o.files.forEach((t, k) => download(`pab-${name}${o.files.length > 1 ? `-${k + 1}of${o.files.length}` : ''}.csv`, t, 'text/csv'));
        if (o.files.length > 1) toast(`${o.files.length} files: Pick a Brick takes ${Core.PAB_MAX} parts each`);
      } catch (e) { toast(navigator.onLine === false ? 'Offline' : 'LEGO numbers did not load') }
    };
    make().then(show, () => {});
  }
  // The whole list again, with what was picked added to what it already had.
  $('#rFill').onclick = () => s.src.forEach((src, k) => {
    const rows = [...its, ...(s.full || [])].filter(it => it.src === k).map(it => {
      const had = it.filled || 0, qty = it.st ? it.qty + had : it.qty;
      return { ...out(it), qty, filled: Math.min(qty, had + (it.st ? it.qty - lack(it) : 0)) };
    });
    download(`filled-${fileName(src.name)}.xml`, Core.wantedXml(Core.mergeItems(rows)), 'application/xml');
  });
  f.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => {
    const before = snap('lists', 'ui');
    S.lists = S.lists.filter(l => l.key !== b.dataset.dl); S.ui.sel = S.ui.sel.filter(k => k !== b.dataset.dl);
    save('lists', 'ui'); drawPage(); toast('List deleted', () => restore(before));
  });
  $('#rClose').onclick = () => {
    if (!s.done) return back();
    keepReport();
    if (S.ui.page && S.ui.page.from) back(); else go('pick');
  };
}
let elementsP = null;
function loadElements() {
  return elementsP ||= (async () => {
    const r = await fetch('elements.json.gz'); if (!r.ok) throw new Error('elements');
    let b = new Uint8Array(await r.arrayBuffer());
    if (b[0] === 0x1f && b[1] === 0x8b) b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    return JSON.parse(new TextDecoder().decode(b));
  })().catch(e => { elementsP = null; throw e });
}
function pageReports(f) {
  f.innerHTML = head('Reports') + `<div class="list">${S.history.map((s, k) => `<button class="li" data-k="${k}"><span class="grow"><b>${E(s.src.map(x => x.name).join(' + '))}</b><span class="sm muted">${new Date(s.done).toLocaleDateString()} · ${s.items.filter(i => i.st === 'picked').length}/${s.items.length}</span></span>${ICON('next')}</button>`).join('') || '<span class="muted">None yet</span>'}</div>`;
  f.querySelector('.list').onclick = e => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    if (S.session && !S.session.done) return toast('Finish the current pick first');
    const pick = S.history[+b.dataset.k];
    if (S.session) keepReport();
    S.history = S.history.filter(h => h !== pick); S.session = pick; save('session', 'history'); open({ t: 'report' });
  };
}
function pageExc(f) {
  f.innerHTML = head('Exceptions', S.exc.length ? `<button class="btn ghost" id="eClr" style="height:44px">Clear</button>` : '') + `<div class="list">${S.exc.map((x, k) => `
   <div class="mrow"><button data-o="${k}" style="flex:1;display:flex;align-items:center;gap:10px;text-align:left;min-height:44px"><span class="th">${img(x.t, x.id, x.c)}</span>
    <span style="display:flex;flex-direction:column">${(([ti, no]) => `<b>${ti}</b><span class="sm muted">${sub(no, x.kind === 'unassigned' ? 'No bin' : x.kind === 'missing' ? 'Not found ' + E(x.note) : E(x.note), E(cname(x.c)))}</span>`)(label(x.t, x.id))}</span></button>
    <button class="ib" data-x="${k}" aria-label="Dismiss">${ICON('x')}</button></div>`).join('') || '<span class="muted">Nothing here</span>'}</div>`;
  f.querySelector('.list').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.x != null) { const before = snap('exc'); S.exc.splice(+b.dataset.x, 1); save('exc'); drawPage(); toast('Dismissed', () => { restore(before); drawPage() }) }
    else {
      const x = S.exc[+b.dataset.o];
      if (x.kind === 'missing' && x.note.startsWith('#')) open({ t: 'bin', tag: +x.note.slice(1), hl: pkey(x.t, x.id) });
      else {
        // Mapping clears "no bin" and "not found"; an unknown color is only a note.
        if (x.kind === 'color') { S.exc.splice(+b.dataset.o, 1); save('exc') }
        startAssign({ t: x.t, id: x.id, c: x.c, from: 'exc' });
      }
    }
  };
  if ($('#eClr')) $('#eClr').onclick = async () => { if (await confirmBox(`Clear ${S.exc.length} exceptions?`, 'Clear')) { S.exc = []; save('exc'); drawPage() } };
}
function pageSlot(f) {
  const rows = Object.entries(S.stats).filter(([, v]) => v.n).map(([b, v]) => ({ b: +b, picks: v.picks, avg: v.ms / v.n }));
  const most = rows.slice().sort((a, b) => b.picks - a.picks).slice(0, 10);
  const slow = rows.slice().sort((a, b) => b.avg - a.avg).slice(0, 10);
  const li = r => `<button class="li" data-b="${r.b}"><b style="width:52px">#${r.b}</b><span class="grow sm muted">${r.picks} picks</span><span class="sm" style="padding-right:10px">${Math.round(r.avg / 1000)}s</span></button>`;
  f.innerHTML = head('Slotting') + (rows.length ? `<div class="list"><span class="lbl">Most picked · keep within reach</span>${most.map(li).join('')}</div>
   <div class="list"><span class="lbl">Slowest to search · split or relabel</span>${slow.map(li).join('')}</div>` : '<span class="muted">Pick a few lists first</span>');
  f.onclick = e => { const b = e.target.closest('[data-b]'); if (b) open({ t: 'bin', tag: +b.dataset.b }) };
}
function pageCat(f) {
  const n = S.catParts ? S.catParts.length : 0, c = S.catColors ? S.catColors.length : 0;
  f.innerHTML = head('Catalog') + `
   <div class="li"><span class="grow"><b>Built in</b><span class="sm muted">${BUILTIN ? BUILTIN.p.length.toLocaleString() + ' parts · Rebrickable' : 'Not loaded'}</span></span></div>
   <a class="li" href="https://www.bricklink.com/catalogDownload.asp" target="_blank" rel="noopener"><span class="grow"><b>BrickLink catalog download</b><span class="sm muted">Parts and Colors, tab-delimited</span></span>${ICON('ext')}</a>
   <label class="drop">${ICON('down')}<span>Parts file${n ? ` · ${n.toLocaleString()}` : ''}</span><input type="file" id="cP" accept=".txt,.tsv,.csv,.xml"></label>
   <label class="drop">${ICON('down')}<span>Colors file${c ? ` · ${c}` : ''}</span><input type="file" id="cC" accept=".txt,.tsv,.csv,.xml"></label>
   <div id="cMsg" class="muted sm"></div>`;
  const load = async (inp, want) => {
    const file = inp.files[0]; if (!file) return;
    try {
      const r = Core.parseCatalog(await file.text());
      if (r.kind !== want) throw new Error(`That is a ${r.kind} file`);
      if (want === 'parts') { const m = new Map((S.catParts || []).map(x => [x[0] + '|' + x[1], x])); for (const x of r.rows) m.set(x[0] + '|' + x[1], x); S.catParts = [...m.values()] }
      else S.catColors = r.rows;
      save(want === 'parts' ? 'catParts' : 'catColors'); loadCatalog(); drawPage(); toast(`${r.rows.length.toLocaleString()} ${want}`);
    } catch (e) { $('#cMsg').textContent = e.message }
  };
  $('#cP').onchange = e => load(e.target, 'parts');
  $('#cC').onchange = e => load(e.target, 'colors');
}

// ---------------- data tab ----------------
let prog = null;
function drawData() {
  const v = $('#vData'), sel = new Set(S.ui.sel.filter(k => S.lists.some(l => l.key === k)));
  const chosen = S.lists.filter(l => sel.has(l.key));
  const est = estimate(chosen.flatMap(l => l.items.filter(Core.wanted).map(i => ({ bin: binFor(i.type, i.id, i.color) }))));
  const running = S.session && !S.session.done;
  v.innerHTML = `<div class="stack">
   ${hasServer() ? `<div class="li" id="dSync"></div>` : ''}
   <label class="drop">${ICON('down')}<span>Open .xml / .io</span><input type="file" id="dFile" accept=".xml,.io,application/xml,text/xml" multiple></label>
   ${prog ? `<div class="card" style="padding:12px;display:flex;flex-direction:column;gap:8px"><div style="display:flex"><b style="flex:1">${E(prog.name)}</b><span class="muted">${Math.round(prog.p * 100)}%</span></div><span class="bar6"><i style="width:${prog.p * 100}%"></i></span></div>` : ''}
   ${S.lists.length ? `<div class="list"><span class="lbl">Lists</span>${S.lists.map(l => `
    <div class="li" style="padding-left:0"><label style="display:flex;align-items:center;gap:12px;flex:1;min-height:52px;padding-left:14px;cursor:pointer"><input type="checkbox" data-sel="${l.key}" ${sel.has(l.key) ? 'checked' : ''}>
     <span class="grow"><b>${E(l.name)}</b><span class="sm muted">${l.items.length} lots · ${ago(l.at)}${l.unmapped && l.unmapped.length ? ' · ' + l.unmapped.length + ' unknown colors' : ''}</span></span></label>
     ${l.fmt === 'server' && hasServer() ? `<span class="ib muted" style="border:0;background:none" aria-label="From server">${ICON('sync')}</span>` : `<button class="ib" style="border:0;background:none" data-send="${l.key}" aria-label="Phone link">${ICON('phone')}</button>
     <button class="ib" style="border:0;background:none" data-del="${l.key}" aria-label="Remove ${E(l.name)}">${ICON('x')}</button>`}</div>`).join('')}</div>` : ''}
   ${running ? `<button class="btn pri" id="dResume">Resume pick</button>` : chosen.length ? `<button class="btn pri" id="dStart">Start pick · ${chosen.length}<span style="font-weight:600;opacity:.75;font-size:13px">~${mins(est)}</span></button>` : ''}
   <div class="list"><span class="lbl">Map common parts</span>${commonRow()}</div>
   <div class="list">
    <button class="li" data-pg="exc">${ICON('warn')}<span class="grow"><b>Exceptions</b></span>${S.exc.length ? `<span class="badge">${S.exc.length}</span>` : ''}${ICON('next')}</button>
    <button class="li" data-pg="slot">${ICON('swap')}<span class="grow"><b>Slotting</b></span>${ICON('next')}</button>
    <button class="li" data-pg="reports">${ICON('list')}<span class="grow"><b>Reports</b></span><span class="sm muted">${S.history.length || ''}</span>${ICON('next')}</button>
    <button class="li" data-pg="cat">${ICON('book')}<span class="grow"><b>Catalog</b></span><span class="sm muted">${S.catParts ? S.catParts.length.toLocaleString() : builtinErr ? 'Not loaded' : 'Built in'}</span>${ICON('next')}</button>
    <button class="li" data-pg="server">${ICON('sync')}<span class="grow"><b>Server</b></span><span class="sm muted">${hasServer() ? E(host()) : 'Off'}</span>${ICON('next')}</button>
    <div class="li" style="padding-right:10px">${ICON('book')}<span class="grow"><b>Search shows</b></span>
     <button class="chip ${S.cfg.duplo ? 'on' : ''}" data-flag="duplo" aria-pressed="${!!S.cfg.duplo}">Duplo</button><button class="chip ${S.cfg.decor ? 'on' : ''}" data-flag="decor" aria-pressed="${!!S.cfg.decor}">Decorated</button></div>
   </div>
   <div class="list"><span class="lbl"${needBackup() ? ' style="color:var(--warn)"' : ''}>Backup · ${Object.keys(S.bins).length} bins · ${S.cfg.backupAt ? 'last ' + ago(S.cfg.backupAt) + ' ago' : 'never backed up'}</span><div class="row2"><button class="btn sec" id="dExp">Export</button><label class="btn ghost" style="flex:1;cursor:pointer;color:var(--ink)">Restore<input type="file" id="dImp" accept=".json,application/json" hidden></label></div></div>
  </div>`;
  $('#dFile').onchange = e => { importFiles([...e.target.files]); e.target.value = '' };
  v.querySelectorAll('[data-sel]').forEach(c => c.onchange = () => { c.checked ? sel.add(c.dataset.sel) : sel.delete(c.dataset.sel); S.ui.sel = [...sel]; save('ui'); drawData() });
  v.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const before = snap('lists', 'ui'); S.lists = S.lists.filter(l => l.key !== b.dataset.del); save('lists'); drawData(); toast('List removed', () => restore(before)) });
  v.querySelectorAll('[data-send]').forEach(b => b.onclick = () => sendSheet(S.lists.find(l => l.key === b.dataset.send)));
  v.querySelectorAll('[data-pg]').forEach(b => b.onclick = () => open({ t: b.dataset.pg }));
  v.querySelectorAll('[data-flag]').forEach(b => b.onclick = () => { S.cfg[b.dataset.flag] = !S.cfg[b.dataset.flag]; save('cfg'); drawData() });
  v.querySelectorAll('[data-common]').forEach(b => b.onclick = () => mapCommon(b.dataset.common));
  if ($('#dStart')) $('#dStart').onclick = () => startPick([...sel]);
  if ($('#dResume')) $('#dResume').onclick = () => go('pick');
  $('#dExp').onclick = exportAll;
  if (hasServer()) { drawSync(); if (!sync.busy && now() - sync.at > 30000) pull() }
  if ((S.ui.fresh || []).length) setTimeout(offerMap, 0);
  $('#dImp').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) restoreAll(f) };
}
// The plain parts found in the most sets, 300 of each kind (common.json, from make_parts.py).
let COMMON = null;
const KINDS = [['bricks', 'Bricks'], ['technic', 'Technic'], ['minifig', 'Minifig']];
async function loadCommon() {
  try { const r = await fetch('common.json'); if (!r.ok) return; COMMON = await r.json() } catch (e) { return }
  if (mode() === 'scan') drawIntro(); else if (mode() === 'data') drawData();
}
function commonRow() {
  return `<div class="row2 common">${KINDS.map(([k, n]) => {
    const ids = COMMON && COMMON[k];
    return `<button class="btn sec" data-common="${k}"><span>${n}</span><span class="sm muted">${ids ? ids.filter(id => binOf('P', id) != null).length + '/' + ids.length : ''}</span></button>` }).join('')}</div>`;
}
async function mapCommon(kind) {
  if (!COMMON) await loadCommon();
  if (!COMMON) return toast(navigator.onLine === false ? 'Offline' : 'Common parts did not load');
  const todo = COMMON[kind].filter(id => binOf('P', id) == null), skipped = new Set(S.cfg.skipped);
  let ids = todo.filter(id => !skipped.has(id));
  // Only skipped ones left: offer those again.
  if (!ids.length && todo.length) { ids = todo; const again = new Set(todo); S.cfg.skipped = S.cfg.skipped.filter(id => !again.has(id)); save('cfg') }
  if (!startMap(ids.map(id => ({ t: 'P', id, cs: [0] })), 'common')) toast('All mapped');
}
// Bin changes more than 2 days old that no backup has. Closing it waits 2 more days.
const needBackup = () => !!S.cfg.mapAt && Object.keys(S.bins).length > 0 && now() - S.cfg.mapAt > 2 * DAY && now() - (S.cfg.nagAt || 0) > 2 * DAY;
// Until 50 parts are mapped, the scan screen offers the common lists.
const mappedCount = () => LOOK.size;
function drawIntro() {
  const el = $('#intro');
  drawHand();
  if (needBackup() && !S.ui.hand.length) {
    el.hidden = false;
    el.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><b class="grow">${S.cfg.backupAt ? 'Bins changed since the last backup' : 'Bins never backed up'}</b><button class="btn pri" id="nagGo" style="height:40px;padding:0 14px;font-size:14px">Back up</button><button class="ib" id="nagX" style="height:40px;width:40px" aria-label="Later">${ICON('x')}</button></div>`;
    $('#nagGo').onclick = async () => { await exportAll(); draw() };
    $('#nagX').onclick = () => { S.cfg.nagAt = now(); save('cfg'); draw() };
    return layout();
  }
  el.hidden = S.cfg.introOff || mappedCount() >= 50 || S.ui.hand.length > 0;
  if (el.hidden) { el.innerHTML = ''; return layout() }
  const fresh = !Object.keys(S.bins).length && S.cfg.nextTag === DEF().cfg.nextTag;
  el.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><b class="grow">Map common parts</b>${fresh ? '<button class="btn ghost" id="inTags" style="height:36px;padding:0 12px;font-size:13px">Print tags first</button>' : ''}<button class="ib" id="inX" style="height:36px;width:36px" aria-label="Hide">${ICON('x')}</button></div>${commonRow()}`;
  el.querySelectorAll('[data-common]').forEach(b => b.onclick = () => mapCommon(b.dataset.common));
  if ($('#inTags')) $('#inTags').onclick = () => go('labels');
  $('#inX').onclick = () => { S.cfg.introOff = true; save('cfg'); drawIntro(); toast('Also under Data', () => { S.cfg.introOff = false; save('cfg'); draw() }) };
  layout();
}
const newKey = () => now().toString(36) + Math.random().toString(36).slice(2, 6);
function addList(name, fmt, items, unmapped) {
  for (const i of items) if (i && i.ldraw != null) addExc('color', { t: i.type, id: String(i.id), c: 0 }, 'LDraw color ' + (+i.ldraw));
  items = Core.mergeItems(Core.cleanItems(items));
  name = String(name || 'List').slice(0, 120);
  // The same file opened twice would be picked twice.
  const twin = S.lists.find(l => l.fmt !== 'server' && l.name === name && JSON.stringify(l.items) === JSON.stringify(items));
  if (twin) { S.ui.sel = [...new Set([twin.key, ...S.ui.sel])]; save('ui'); return false }
  const key = newKey();
  S.lists.unshift({ key, name, fmt, at: now(), items, unmapped: Array.isArray(unmapped) ? unmapped.slice(0, 500).map(String) : [] });
  S.ui.fresh = [...(S.ui.fresh || []), key];
  S.ui.sel = [...new Set([key, ...S.ui.sel])];
  save('lists', 'ui');
  warmItems(items);
  return true;
}
function readFile(file, asBuf, onp) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onprogress = e => e.lengthComputable && onp(e.loaded / e.total);
    r.onload = () => res(r.result); r.onerror = () => rej(r.error);
    asBuf ? r.readAsArrayBuffer(file) : r.readAsText(file);
  });
}
async function importFiles(files) {
  for (const file of files) {
    const name = file.name.replace(/\.(xml|io)$/i, '');
    prog = { name, p: 0 }; drawData();
    const tick = p => { prog.p = p; const bar = $('#vData .bar6 i'); if (bar) bar.style.width = p * 100 + '%'; const t = $('#vData .card .muted'); if (t) t.textContent = Math.round(p * 100) + '%' };
    try {
      const io = /\.io$/i.test(file.name);
      const data = await readFile(file, io, p => tick(p * 0.5));
      tick(0.6); await new Promise(r => setTimeout(r, 30));
      let items, unmapped = [];
      if (io) { const r = await Core.parseIo(data); items = r.items; unmapped = r.unmapped }
      else items = Core.mergeItems(Core.parseWanted(data));
      tick(0.9); await new Promise(r => setTimeout(r, 30));
      const added = addList(name, io ? 'io' : 'xml', items, unmapped);
      tick(1); toast(added ? `${name} · ${items.length} lots` : `${name} is already open`);
    } catch (e) { toast(`${name}: ${e.message}`) }
    await new Promise(r => setTimeout(r, 300));
  }
  prog = null; drawData();
}
async function sendSheet(l) {
  const data = await Core.pack({ n: l.name, f: l.fmt, i: l.items.map(i => [i.type, i.id, i.color, i.qty, ...(i.cond || i.filled || i.max || i.rem ? [i.cond || '', i.filled || 0, i.max || 0, i.rem || ''] : [])]), u: l.unmapped });
  const url = location.origin + location.pathname + '#import=' + data;
  const sh = sheet(`<div class="hd"><h1>${E(l.name)}</h1></div>
   <a class="btn pri" href="${url}" id="sLink">${ICON('phone')}Phone link</a>
   <div class="row2"><button class="btn sec" id="sCopy">Copy</button>${navigator.share ? '<button class="btn sec" id="sShare">Share</button>' : ''}</div>
   <span class="sm muted">Firefox: right-click Phone link › Send Link to Device</span>`);
  $('#sLink').onclick = e => e.preventDefault();
  $('#sCopy').onclick = async () => { try { await navigator.clipboard.writeText(url); $('#sCopy').textContent = 'Copied' } catch (e) { $('#sCopy').textContent = 'Failed' } };
  if ($('#sShare')) $('#sShare').onclick = () => navigator.share({ title: l.name, url }).catch(() => {});
}
const framed = (() => { try { return window.top !== window.self } catch (e) { return true } })();
async function hashImport() {
  const m = location.hash.match(/^#import=([\w-]+)/);
  if (!m) return;
  if (framed) return history.replaceState(null, '', location.pathname + location.search);
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const o = await Core.unpack(m[1]);
    const added = addList(o.n || 'List', o.f === 'io' ? 'io' : 'xml', o.i.map(([type, id, color, qty, cond, filled, max, rem]) => ({ type, id, color, qty, cond, filled, max, rem })), o.u);
    S.ui.tab = 'data'; S.ui.page = null; save('ui');
    toast(added ? `${o.n || 'List'} added` : `${o.n || 'List'} is already open`);
  } catch (e) { toast('Link could not be read') }
}
async function exportAll() {
  await flush();
  const data = {}; for (const k of KEYS) data[k] = S[k];
  data.cfg = { ...S.cfg, token: '' }; // the server token stays on this phone
  download(`bin-scanner-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'lego-bin-scanner', v: 1, at: new Date().toISOString(), data }), 'application/json');
  S.cfg.backupAt = now(); S.cfg.mapAt = 0; save('cfg'); if (mode() === 'data') drawData();
}
// Backups are files from outside too: everything is cleaned before use.
function cleanData(d) {
  const D = DEF(), o = {};
  const str = (v, n) => String(v ?? '').slice(0, n);
  const item = i => { const c = Core.cleanItem(i); if (!c) return null; c.st = ['open', 'picked', 'missing'].includes(i.st) ? i.st : 'open';
    c.src = Math.max(0, Math.round(+i.src) || 0); c.bin = Number.isInteger(i.bin) && i.bin >= 0 && i.bin <= 586 ? i.bin : null;
    if (Number.isFinite(+i.dur)) c.dur = +i.dur; if (Number.isFinite(+i.t)) c.t = +i.t;
    if (c.st === 'missing' && +i.got > 0) c.got = Math.min(c.qty, Math.round(+i.got)); return c };
  const session = x => {
    if (!x || typeof x !== 'object' || !Array.isArray(x.items) || !Array.isArray(x.src)) return null;
    return { at: +x.at || now(), last: +x.last || now(), active: +x.active || 0, est: +x.est || 0, done: x.done ? +x.done : undefined, choice: {},
      src: x.src.slice(0, 50).map(v => ({ key: /^[\w-]{1,40}$/.test(v && v.key) ? v.key : newKey(), name: str(v && v.name, 120), ref: v && v.ref != null ? str(v.ref, 200) : null, sent: !!(v && v.sent) })),
      items: x.items.map(item).filter(Boolean),
      full: (Array.isArray(x.full) ? x.full : []).map(i => { const c = Core.cleanItem(i); if (c) c.src = Math.max(0, Math.round(+i.src) || 0); return c }).filter(Boolean) };
  };
  o.bins = Core.cleanBins(d.bins);
  o.lists = (Array.isArray(d.lists) ? d.lists : []).map(l => l && typeof l === 'object' ? { key: /^[\w-]{1,40}$/.test(l.key) ? l.key : newKey(), name: str(l.name, 120) || 'List',
    fmt: ['xml', 'io', 'server'].includes(l.fmt) ? l.fmt : 'xml', ref: l.ref != null ? str(l.ref, 200) : undefined, at: +l.at || now(),
    items: Core.cleanItems(l.items), unmapped: [] } : null).filter(l => l && l.items.length);
  o.session = session(d.session);
  o.history = (Array.isArray(d.history) ? d.history : []).map(session).filter(Boolean).slice(0, 20);
  o.places = Core.cleanPlaces(d.places);
  o.stats = {};
  for (const [k, v] of Object.entries(d.stats && typeof d.stats === 'object' ? d.stats : {})) if (+k >= 0 && +k <= 586 && v) o.stats[+k] = { n: +v.n || 0, ms: +v.ms || 0, picks: +v.picks || 0 };
  o.exc = (Array.isArray(d.exc) ? d.exc : []).map(x => { const c = Core.cleanItem({ type: x && x.t, id: x && x.id, color: x && x.c }); return c && { k: str(x.k, 200), kind: ['unassigned', 'missing', 'color'].includes(x.kind) ? x.kind : 'missing', t: c.type, id: c.id, c: c.color, note: str(x.note, 60), at: +x.at || now() } }).filter(Boolean);
  o.catParts = Array.isArray(d.catParts) ? d.catParts.map(r => Array.isArray(r) && [Core.cleanItem({ type: r[0], id: r[1] }), str(r[2], 200)]).filter(r => r && r[0]).map(([c, n]) => [c.type, c.id, n]) : null;
  o.catColors = Array.isArray(d.catColors) ? d.catColors.map(r => Array.isArray(r) ? [Math.max(0, Math.round(+r[0]) || 0), str(r[1], 60), Core.hex6(r[2])] : null).filter(r => r && r[1]) : null;
  const c = d.cfg && typeof d.cfg === 'object' ? d.cfg : {};
  o.cfg = { ...D.cfg, nextTag: Math.min(587, Math.max(0, Math.round(+c.nextTag) || D.cfg.nextTag)), labelMm: Math.min(180, Math.max(10, Math.round(+c.labelMm) || 40)),
    count: Math.min(587, Math.max(1, Math.round(+c.count) || 1)), paper: c.paper === 'a4' ? 'a4' : 'letter', endpoint: str(c.endpoint, 500), token: str(c.token, 500), duplo: c.duplo === true, decor: c.decor === true,
    introOff: c.introOff === true, backupAt: Math.max(0, +c.backupAt || 0), mapAt: 0, skipped: (Array.isArray(c.skipped) ? c.skipped : []).slice(0, 5000).map(x => str(x, 60)) };
  o.ui = D.ui;
  o.outbox = []; o.sentRefs = {};
  return o;
}
async function restoreAll(file) {
  let o;
  try { o = JSON.parse(await file.text()); if (!o || o.app !== 'lego-bin-scanner' || !o.data || typeof o.data !== 'object') throw 0 } catch (e) { return toast('Not a backup file') }
  const d = cleanData(o.data), nb = Object.keys(d.bins).length;
  if (!await confirmBox(`Replace everything with ${nb} bins from backup?`, 'Replace')) return;
  // The server connection is only changed if you say so; backups have no token.
  const dpmm = S.cfg.dpmm; // this screen's size, not the backup's
  const keepServer = { endpoint: S.cfg.endpoint, token: S.cfg.token, outbox: S.outbox };
  let useBackupServer = false;
  if (d.cfg.endpoint && d.cfg.endpoint !== keepServer.endpoint) {
    try { Core.apiUrl(d.cfg.endpoint, ''); useBackupServer = await confirmBox(`Also connect to ${new URL(d.cfg.endpoint).host}?`, 'Connect', false, 'No') } catch (e) {}
  }
  for (const k of KEYS) { S[k] = d[k]; dirty.add(k) }
  if (useBackupServer) S.cfg.token = d.cfg.token || ''; else { S.cfg.endpoint = keepServer.endpoint; S.cfg.token = keepServer.token }
  S.outbox = keepServer.outbox; S.sentRefs = {}; S.cfg.dpmm = dpmm; way.tag = way.pin = null; shelfSt.g = null;
  // Server lists without their server could never be refreshed or finished.
  if (!S.cfg.endpoint) S.lists = S.lists.filter(l => l.fmt !== 'server');
  await flush(); loadCatalog(); relook(); remap(); ver++; draw(); toast('Restored');
}

// ---------------- server ----------------
// Optional. A server lists what to pick (GET /lists) and gets what happened
// (POST /results). The contract is in the README; the scanner knows nothing
// about BrickLink or any other site.
const sync = { busy: false, at: 0, err: '', p: null, more: 0 };
const hasServer = () => !!S.cfg.endpoint;
const host = () => { try { return new URL(S.cfg.endpoint).host } catch (e) { return S.cfg.endpoint } };
// Calls go to the server given (default: the connected one), so a reply or
// result can never cross over to a different server.
async function api(path, body, ep = S.cfg.endpoint, tok = S.cfg.token) {
  const h = { Accept: 'application/json' };
  if (tok) h.Authorization = 'Bearer ' + tok;
  if (body) h['Content-Type'] = 'application/json';
  let r;
  try {
    r = await fetch(Core.apiUrl(ep, path), { method: body ? 'POST' : 'GET', headers: h, body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout ? AbortSignal.timeout(30000) : undefined });
  } catch (e) { throw Object.assign(new Error(navigator.onLine === false ? 'Offline' : 'No reply · check the address'), { status: 0 }) }
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error('Token refused · connect again with a new setup link'), { status: r.status });
  const t = await r.text();
  if (!r.ok) { let m = ''; try { m = String(JSON.parse(t).error || '') } catch (e) {} throw Object.assign(new Error(m ? m.slice(0, 200) : 'Server ' + r.status), { status: r.status }) }
  if (r.status === 204 || !t) return null;
  try { return JSON.parse(t) } catch (e) { throw new Error('Reply is not JSON') }
}
// Outbox entries: {to: server address, body}. Old entries without "to" belong to the current server.
const outboxNow = () => S.outbox.map(x => x && x.body ? x : { to: S.cfg.endpoint, body: x });
function queueResults(s) {
  S.outbox = outboxNow();
  s.src.forEach((src, k) => {
    if (src.ref == null) return;
    S.outbox = S.outbox.filter(x => !(x.to === S.cfg.endpoint && x.body.ref === src.ref));
    S.outbox.push({ to: S.cfg.endpoint, body: Core.resultsBody(s, k, it => ({ ...(pname(it.type, it.id) ? { name: pname(it.type, it.id) } : {}), ...(it.color ? { colorName: cname(it.color) } : {}) })) });
    src.sent = false;
    S.sentRefs[src.ref] = now();
  });
  // Finished server lists are done: take them off now rather than at the next refresh.
  const doneKeys = new Set(s.src.filter(x => x.ref != null).map(x => x.key));
  S.lists = S.lists.filter(l => !(l.fmt === 'server' && doneKeys.has(l.key)));
  S.ui.sel = S.ui.sel.filter(k => !doneKeys.has(k));
  save('outbox', 'session', 'sentRefs', 'lists', 'ui');
  if (hasServer()) pushOutbox().then(() => {}, () => {});
}
let pushing = null;
function pushOutbox() {
  if (retired) return Promise.resolve();
  if (pushing) return pushing;
  const run = async () => {
    await null; // never finish synchronously, or the lock below is never released
    try {
      S.outbox = outboxNow();
      for (;;) {
        const x = S.outbox.find(x => x.to === S.cfg.endpoint);
        if (!x || !hasServer()) break;
        try { await api('/results', x.body, x.to) }
        catch (e) {
          // A server that rejects this result for good (bad request) would block the rest forever: drop it, say so.
          if (!(e.status >= 400 && e.status < 500 && ![401, 403, 408, 425, 429].includes(e.status))) throw e;
          toast(`${x.body.name}: server refused the result (${e.message})`);
        }
        S.outbox = S.outbox.filter(y => y !== x);
        for (const s of [S.session, ...S.history]) if (s) for (const v of s.src) if (v.ref === x.body.ref && s.done && Date.parse(x.body.finished) === s.done) v.sent = true;
        save('outbox', 'session', 'history');
      }
    } finally { drawSync(); const r = $('#rSync'); if (r && S.session) r.innerHTML = ICON('sync') + sentState(S.session) }
  };
  pushing = run().finally(() => { pushing = null });
  return pushing;
}
function sentState(s) {
  const refs = s.src.filter(x => x.ref != null);
  if (refs.every(x => x.sent)) return 'Sent';
  if (!s.done) return 'Sends on finish';
  return hasServer() ? 'Queued · retries' : 'Queued · no server';
}
function pull() {
  if (!hasServer() || retired) return Promise.resolve();
  if (sync.p) return sync.p;
  sync.p = pullNow().finally(() => { sync.p = null });
  return sync.p;
}
async function pullNow() {
  const ep = S.cfg.endpoint, tok = S.cfg.token;
  sync.busy = true; sync.err = ''; drawSync();
  try {
    await pushOutbox().catch(e => { sync.err = 'Results: ' + e.message });
    const reply = await api('/lists', null, ep, tok), got = Core.parseRemote(reply);
    if (S.cfg.endpoint !== ep) throw new Error('Server changed');  // disconnected or switched meanwhile: drop this reply
    // Lists the server could not send yet (the BrickLink worker reads 18 orders a refresh).
    sync.more = reply && !Array.isArray(reply) ? Math.max(0, Math.min(99999, Math.round(+reply.more) || 0)) : 0;
    // Just finished here: the server may not have caught up yet, so don't bring it back for a few minutes.
    for (const [r, t] of Object.entries(S.sentRefs)) if (now() - t > 10 * 60000) delete S.sentRefs[r];
    const recent = got.filter(g => !S.sentRefs[g.ref]);
    // Lists the server no longer sends go away, unless a pick is using them.
    const keep = new Set(S.session && !S.session.done ? S.session.src.map(x => x.key) : []);
    const refs = new Set(recent.map(g => g.ref));
    const old = new Map(S.lists.filter(l => l.fmt === 'server').map(l => [l.ref, l]));
    S.lists = S.lists.filter(l => l.fmt !== 'server' || refs.has(l.ref) || keep.has(l.key));
    const add = [];
    for (const g of recent) {
      const o = old.get(g.ref);
      if (o) { if (!keep.has(o.key)) { o.items = g.items; o.name = g.name } }
      else add.push({ key: newKey(), name: g.name, fmt: 'server', ref: g.ref, at: now(), items: g.items, unmapped: [] });
    }
    S.lists.unshift(...add);
    S.ui.fresh = [...(S.ui.fresh || []), ...add.map(l => l.key)];
    S.ui.sel = S.ui.sel.filter(k => S.lists.some(l => l.key === k));
    save('lists', 'ui', 'sentRefs');
    sync.at = now();
    if (add.length && S.ui.tab !== 'data') toast(`${add.length} new from ${host()}`);
    warmItems(add.flatMap(l => l.items));
  } catch (e) { if (S.cfg.endpoint === ep) { sync.err = e.message; sync.at = now() } }
  sync.busy = false;
  if (mode() === 'data') drawData(); else drawSync();
}
function drawSync() {
  const el = $('#dSync'); if (!el) return;
  const q = outboxNow().filter(x => x.to === S.cfg.endpoint).length;
  el.innerHTML = `<span class="grow"><b>${E(host())}</b><span class="sm" style="color:${sync.err ? 'var(--warn)' : 'inherit'}">${sync.busy ? '…' : sync.err ? E(sync.err) : sync.at ? '<span class="muted">' + ago(sync.at) + '</span>' : ''}${q ? ` <span class="muted">· ${q} to send</span>` : ''}${sync.more && !sync.busy && !sync.err ? ` <span class="muted">· ${sync.more} more, refresh again</span>` : ''}</span></span>
   <button class="ib" id="dPull" aria-label="Refresh" ${sync.busy ? 'disabled' : ''}>${ICON('sync')}</button>`;
  $('#dPull').onclick = () => pull();
}
function pageServer(f) {
  const c = S.cfg;
  f.innerHTML = head('Server') + `
   <input id="sUrl" type="url" inputmode="url" placeholder="https://" value="${E(c.endpoint)}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Server address">
   <input id="sTok" type="password" placeholder="Token" value="${E(c.token)}" autocomplete="off" aria-label="Token">
   <div id="sMsg" class="sm" style="min-height:20px"></div>
   <div class="row2">${c.endpoint ? `<button class="btn ghost" id="sOff" style="flex:none">Disconnect</button>` : ''}<button class="btn pri" id="sOk">Connect</button></div>
   <details class="card steps"><summary><b>BrickLink store orders</b></summary><ol>
    <li>On <a href="https://www.bricklink.com/v2/api/register_consumer.page" target="_blank" rel="noopener">BrickLink's API page</a>, register an access token with IP <code>0.0.0.0</code> and mask <code>0.0.0.0</code>. Keep the page open.</li>
    <li><a class="btn sec" href="${DEPLOY}" target="_blank" rel="noopener">Deploy to Cloudflare</a>It asks you to sign in to Cloudflare and GitHub (both free). Paste the four BrickLink values, make up a <code>SCANNER_PASSWORD</code>, press Deploy.</li>
    <li>Open the worker's address on this phone, enter the password, tap <b>Open the scanner</b>.</li></ol></details>`;
  const msg = (t, bad) => { const m = $('#sMsg'); m.textContent = t; m.style.color = bad ? 'var(--warn)' : '' };
  $('#sOk').onclick = async () => {
    const url = $('#sUrl').value.trim().replace(/\/+$/, ''), tok = $('#sTok').value.trim();
    try { Core.apiUrl(url, '') } catch (e) { return msg(e.message, 1) }
    const before = { endpoint: c.endpoint, token: c.token };
    c.endpoint = url; c.token = tok; save('cfg');
    msg('…'); if (sync.p) await sync.p; sync.at = 0; await pull();
    if (sync.err) { msg(sync.err, 1); Object.assign(c, before); save('cfg'); return }
    toast(`Connected · ${S.lists.filter(l => l.fmt === 'server').length} lists`); back();
  };
  if ($('#sOff')) $('#sOff').onclick = () => {
    const before = snap('cfg', 'lists', 'ui');
    c.endpoint = ''; c.token = '';
    const keep = new Set(S.session && !S.session.done ? S.session.src.map(x => x.key) : []);
    S.lists = S.lists.filter(l => l.fmt !== 'server' || keep.has(l.key));
    save('cfg', 'lists'); back(); toast('Disconnected', () => restore(before));
  };
}
const DEPLOY = 'https://deploy.workers.cloudflare.com/?url=https://github.com/iragm/brick-bin-scanner/tree/main/bricklink-worker';
async function hashConnect() {
  if (framed) { if (/^#connect=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); return }
  let o;
  try { o = Core.parseConnect(location.hash) } catch (e) { history.replaceState(null, '', location.pathname + location.search); return toast(/damaged/.test(e.message) ? 'Setup link is damaged' : 'Setup link needs https://') }
  if (!o) return;
  history.replaceState(null, '', location.pathname + location.search);
  let h = o.endpoint; try { h = new URL(o.endpoint).host } catch (e) {}
  let cur = ''; try { cur = S.cfg.endpoint ? new URL(S.cfg.endpoint).host : '' } catch (e) {}
  if (!await confirmBox(cur && cur !== h ? `Connect to ${h}? This replaces ${cur}.` : `Connect to ${h}?`, 'Connect', false)) return;
  Object.assign(S.cfg, o); save('cfg'); sync.at = 0;
  S.ui.tab = 'data'; S.ui.page = null; save('ui'); draw();
}

// ---------------- labels tab ----------------
function drawLabels() {
  const c = S.cfg, v = $('#vLabels');
  const re = c.reprint ? Core.parseIds(c.reprint) : [];
  const ids = re.length ? re : Array.from({ length: Math.max(0, Math.min(c.count, 587 - c.nextTag)) }, (_, i) => c.nextTag + i);
  let sheets = 0;
  if (ids.length && c.labelMm >= 10) sheets = Core.labelPdf(ids.slice(0, 1), TAGS, c.labelMm, c.paper).perPage, sheets = Math.ceil(ids.length / sheets);
  const px = Math.max(36, Math.min(80, c.labelMm * 1.3));
  v.innerHTML = `<div class="stack">
   <div class="row2"><label style="flex:1;display:flex;align-items:center;gap:8px"><input type="number" id="lMm" inputmode="numeric" min="10" max="180" step="1" value="${c.labelMm}" placeholder="Size" aria-label="Tag size in mm" style="text-align:center;font-weight:700;font-size:18px"><span class="muted">mm</span></label>
    <select id="lPaper" aria-label="Paper" style="flex:1"><option value="letter">Letter</option><option value="a4">A4</option></select></div>
   <div class="row2" style="opacity:${re.length ? .4 : 1}"><button class="ib" id="lDec" style="width:52px;height:52px" aria-label="Fewer">−</button>
    <input type="number" id="lCnt" inputmode="numeric" min="1" max="587" value="${c.count}" aria-label="New labels" style="height:52px;text-align:center;font-size:22px;font-weight:700;flex:1">
    <button class="ib" id="lInc" style="width:52px;height:52px" aria-label="More">+</button></div>
   <div class="seg" style="opacity:${re.length ? .4 : 1}">${[1, 5, 10, 20].map(n => `<button class="chip ${n === c.count ? 'on' : ''}" data-n="${n}" style="flex:1;justify-content:center;height:40px;background:none;${n === c.count ? '' : 'border-color:var(--line2)'}">${n}</button>`).join('')}</div>
   <div class="row2"><input id="lRe" placeholder="Reprint #s  5, 12-14" value="${E(c.reprint || '')}" aria-label="Reprint tag numbers"><input id="lNext" type="number" inputmode="numeric" min="0" max="586" value="${c.nextTag}" aria-label="Next new tag number" style="width:96px;flex:none;text-align:center" title="Next new #"></div>
   <div style="display:flex;justify-content:space-between" class="sm muted"><span>${ids.length ? (ids.length === 1 ? '#' + ids[0] : re.length ? ids.length + ' tags' : '#' + ids[0] + ' – #' + ids[ids.length - 1]) : 'No tags left'}</span><span>${sheets ? sheets + (sheets === 1 ? ' sheet' : ' sheets') : ''}</span></div>
   <div class="card prev" id="lPrev"></div>
   <div class="row2"><button class="btn sec" id="lPdf" ${ids.length && c.labelMm >= 10 ? '' : 'disabled'}>PDF</button><button class="btn pri" id="lPrint" style="flex:1.6" ${ids.length && c.labelMm >= 10 ? '' : 'disabled'}>Print ${ids.length}</button></div>
  </div>`;
  $('#lPaper').value = c.paper;
  const pv = $('#lPrev');
  for (const id of ids.slice(0, 15)) {
    const fig = document.createElement('figure'), cv = document.createElement('canvas');
    cv.width = cv.height = 8; cv.style.width = cv.style.height = px + 'px';
    const x = cv.getContext('2d'), bits = BigInt('0x' + TAGS[id]).toString(2).padStart(64, '0');
    for (let i = 0; i < 64; i++) { x.fillStyle = bits[i] === '1' ? '#F4F4F4' : '#111'; x.fillRect(i % 8, i >> 3, 1, 1) }
    fig.append(cv, Object.assign(document.createElement('span'), { textContent: '#' + id }));
    pv.appendChild(fig);
  }
  if (ids.length > 15) pv.insertAdjacentHTML('beforeend', `<figure><span style="width:${px + 12}px;height:${px + 12}px;border:1px dashed #3A424D;border-radius:3px;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600">+${ids.length - 15}</span></figure>`);
  const set = (o) => { Object.assign(c, o); save('cfg'); drawLabels() };
  $('#lMm').onchange = () => set({ labelMm: Math.max(10, Math.min(180, Math.round(+$('#lMm').value) || 40)) });
  $('#lPaper').onchange = () => set({ paper: $('#lPaper').value });
  $('#lCnt').onchange = () => set({ count: Math.max(1, Math.min(587, Math.round(+$('#lCnt').value) || 1)), reprint: '' });
  $('#lDec').onclick = () => set({ count: Math.max(1, c.count - 1), reprint: '' });
  $('#lInc').onclick = () => set({ count: Math.min(587, c.count + 1), reprint: '' });
  v.querySelectorAll('[data-n]').forEach(b => b.onclick = () => set({ count: +b.dataset.n, reprint: '' }));
  $('#lRe').onchange = () => set({ reprint: $('#lRe').value.trim() });
  $('#lNext').onchange = () => set({ nextTag: Math.max(0, Math.min(586, Math.round(+$('#lNext').value) || 0)) });
  const make = () => {
    const r = Core.labelPdf(ids, TAGS, c.labelMm, c.paper);
    if (!re.length) c.nextTag = Math.min(587, c.nextTag + ids.length);
    c.reprint = ''; save('cfg');
    const undoNext = re.length ? null : (() => { const n = ids[0]; return () => { c.nextTag = n; save('cfg'); drawLabels() } })();
    toast(re.length ? `${ids.length} reprinted` : `Next new #${c.nextTag}`, undoNext);
    drawLabels();
    return new Blob([r.pdf], { type: 'application/pdf' });
  };
  $('#lPdf').onclick = () => { const b = make(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `bin-tags-${ids[0]}-${ids[ids.length - 1]}-${c.labelMm}mm.pdf`; a.click() };
  $('#lPrint').onclick = () => {
    const url = URL.createObjectURL(make());
    const fr = document.createElement('iframe');
    fr.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;border:0';
    fr.onload = () => { try { fr.contentWindow.focus(); fr.contentWindow.print() } catch (e) { window.open(url) } setTimeout(() => fr.remove(), 60000) };
    if (/Android|iPhone|iPad/i.test(navigator.userAgent)) { window.open(url); return }
    fr.src = url; document.body.appendChild(fr);
  };
}

// ---------------- one tab ----------------
function elsewhere(onUse) {
  const el = $('#elsewhere');
  el.hidden = false;
  $('#elseGo').onclick = () => { el.hidden = true; onUse() };
}
function retire() {
  if (retired) return;
  retired = true; dirty.clear(); clearTimeout(flushT); Cam.stop();
  elsewhere(() => navigator.locks.request('bin-scanner', { steal: true }, () => { location.reload(); return new Promise(() => {}) }).catch(() => location.reload()));
}
function takeLock() {
  if (!navigator.locks) return Promise.resolve();
  return new Promise(res => {
    const hold = () => { res(); return new Promise(() => {}) };
    navigator.locks.request('bin-scanner', { ifAvailable: true }, lock => {
      if (lock) return hold();
      elsewhere(() => navigator.locks.request('bin-scanner', { steal: true }, hold).catch(retire));
    }).catch(retire);
  });
}

// ---------------- start ----------------
(async () => {
  await takeLock();
  try {
    await DB.open();
    const d = DEF();
    for (const k of KEYS) { const v = await DB.get(k); S[k] = v === undefined ? d[k] : v }
    // Bins from before backups were tracked count from when they were made.
    if (S.cfg.mapAt == null && !S.cfg.backupAt && Object.keys(S.bins).length) S.cfg.mapAt = Math.min(...Object.values(S.bins).map(b => b.at || now()));
    S.cfg = { ...d.cfg, ...S.cfg }; S.ui = { ...d.ui, ...S.ui };
  } catch (e) { console.error(e); toast('Storage unavailable: changes will not be kept') }
  loadCatalog(); relook(); remap();
  namesReady = Promise.race([loadBuiltin(), new Promise(r => setTimeout(r, 5000))]);
  if (S.ui.page && !['bin', 'report', 'unassigned', 'exc', 'slot', 'cat', 'reports', 'server'].includes(S.ui.page.t)) S.ui.page = null;
  if (S.ui.page && ['report', 'unassigned'].includes(S.ui.page.t) && !S.session) S.ui.page = null;
  if (S.ui.assign && !S.ui.assign.q) S.ui.assign = { q: [{ t: S.ui.assign.t, id: S.ui.assign.id, cs: [S.ui.assign.c || 0], force: true }], i: 0, total: 1, one: false, from: S.ui.assign.from };
  if (S.session && !S.session.done) { S.session.last = now(); if (!S.ui.page && !S.ui.assign) S.ui.tab = 'pick' }
  await hashImport();
  draw();
  if (/^#connect=/.test(location.hash)) hashConnect(); else offerMap();
  addEventListener('hashchange', async () => { if (retired) return; await hashImport(); draw(); if (/^#connect=/.test(location.hash)) hashConnect(); else offerMap() });
  addEventListener('online', () => pull());
  if (hasServer()) pull();
  loadCommon();
  setTimeout(warmBins, 3000);
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist() } catch (e) {}
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
window.__app = { S, way, missItem, takeInHand, sizeSheet, draw, vis, layout, startPick, assign, remap, flush, pull, sync, pushOutbox, mapHere, mapQueue, mapCommon, binFor, canon, finish, pickItem, startMap, open, go, find };
})();
