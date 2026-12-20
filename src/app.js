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
    return new Promise((res, rej) => { const t = this.db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error) });
  },
};
const KEYS = ['cfg', 'bins', 'lists', 'session', 'stats', 'exc', 'history', 'ui', 'catParts', 'catColors', 'outbox'];
const DEF = () => ({ cfg: { nextTag: 27, labelMm: 50, count: 1, paper: 'letter', endpoint: '', token: '' }, bins: {}, lists: [], session: null, stats: {},
  exc: [], history: [], ui: { tab: 'scan', page: null, assign: null, sel: [] }, catParts: null, catColors: null, outbox: [] });
let S = DEF();
const dirty = new Set();
let flushT = 0;
function save(...keys) {
  keys.forEach(k => dirty.add(k));
  clearTimeout(flushT); flushT = setTimeout(flush, 250);
}
async function flush() {
  clearTimeout(flushT);
  const ks = [...dirty]; dirty.clear();
  for (const k of ks) { try { await DB.set(k, S[k]) } catch (e) { console.error(e) } }
}
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush() });

// ---------------- catalog ----------------
let NAMES = new Map(), COLORS = new Map(Core.BUILTIN_COLORS), INDEX = null;
function loadCatalog() {
  NAMES = new Map();
  if (S.catParts) for (const [t, id, n] of S.catParts) NAMES.set(t + '|' + id, n);
  COLORS = new Map(Core.BUILTIN_COLORS);
  if (S.catColors) for (const [id, n, h] of S.catColors) COLORS.set(id, { n, h: h || (COLORS.get(id) || {}).h || '888888' });
  INDEX = null;
}
function index() {
  if (!INDEX) INDEX = (S.catParts || []).map(([t, id, n]) => Core.indexPart(id, n, t));
  return INDEX;
}
const pname = (t, id) => NAMES.get(t + '|' + id) || '';
const cname = c => c ? (COLORS.get(c) || {}).n || 'Color ' + c : 'Any color';
const chex = c => '#' + ((COLORS.get(c) || {}).h || '888888');
const IMGT = { P: 'P', M: 'M', S: 'S', G: 'G', B: 'B', C: 'C', I: 'I', O: 'O' };
function img(t, id, c) {
  const k = IMGT[t] || 'P';
  const src = c ? `https://img.bricklink.com/ItemImage/${k}N/${c}/${encodeURIComponent(id)}.png` : `https://img.bricklink.com/ItemImage/${k}L/${encodeURIComponent(id)}.png`;
  const ld = c && k === 'P' ? Core.BL_TO_LDRAW.get(c) : null;
  const alt = ld != null ? `https://cdn.rebrickable.com/media/parts/ldraw/${ld}/${encodeURIComponent(id.toLowerCase())}.png` : '';
  return `<img src="${src}" alt="" loading="lazy" data-alt="${alt}" onerror="if(this.dataset.alt){this.src=this.dataset.alt;this.dataset.alt=''}else this.outerHTML='<svg viewBox=&quot;0 0 28 20&quot; style=&quot;width:26px;height:20px;fill:${c ? chex(c) : '#9AA3AE'};stroke:#56616E;stroke-width:.8&quot;><use href=&quot;#i-brick&quot;/></svg>'">`;
}

// ---------------- bins ----------------
let LOOK = new Map();
function relook() {
  LOOK = new Map();
  for (const b of Object.values(S.bins)) for (const p of b.parts) {
    const k = p.t + '|' + p.id;
    let o = LOOK.get(k); if (!o) LOOK.set(k, o = { all: null, c: new Map() });
    if (p.c === 'all') o.all = b.id; else for (const c of p.c) o.c.set(c, b.id);
  }
}
const binFor = (t, id, c) => { const o = LOOK.get(t + '|' + id); return o ? (o.c.get(c) ?? o.all) : null };
const binOf = (t, id) => { const o = LOOK.get(t + '|' + id); return o ? (o.all ?? [...o.c.values()][0] ?? null) : null };
function ensureBin(tag) { return S.bins[tag] || (S.bins[tag] = { id: tag, parts: [], at: now() }) }
// A part and color lives in one bin. A specific color beats "all colors" elsewhere.
function assign(tag, t, id, colors) {
  const moved = [];
  for (const b of Object.values(S.bins)) {
    if (b.id === tag) continue;
    for (const p of b.parts) {
      if (p.t !== t || p.id !== id) continue;
      if (colors === 'all' && p.c === 'all') { p.c = []; moved.push(b.id) }
      else if (colors !== 'all' && p.c !== 'all') {
        const n = p.c.length; p.c = p.c.filter(c => !colors.includes(c)); if (p.c.length < n) moved.push(b.id);
      }
    }
    b.parts = b.parts.filter(p => p.c === 'all' || p.c.length);
  }
  const b = ensureBin(tag);
  const p = b.parts.find(p => p.t === t && p.id === id);
  if (!p) b.parts.push({ t, id, c: colors === 'all' ? 'all' : [...colors] });
  else if (colors === 'all') p.c = 'all';
  else if (p.c !== 'all') p.c = [...new Set([...p.c, ...colors])];
  relook(); save('bins');
  return moved;
}
function snap(...keys) { const o = {}; for (const k of keys) o[k] = structuredClone(S[k]); return o }
function restore(o) { for (const k in o) { S[k] = o[k]; save(k) } relook(); draw() }

// ---------------- UI helpers ----------------
let toastT = 0, toastUndo = null;
function toast(text, undo, ms = 6000) {
  const t = $('#toast');
  clearTimeout(toastT); toastUndo = undo || null;
  t.innerHTML = `<span>${E(text)}</span>${undo ? '<button id="undo">Undo</button>' : ''}<i></i>`;
  t.hidden = false;
  document.body.classList.toggle('nofull', !$('#full').hidden || $('#tabs').hidden);
  const bar = t.querySelector('i');
  bar.animate([{ width: '100%' }, { width: '0%' }], { duration: undo ? ms : 2500, easing: 'linear' });
  if (undo) $('#undo').onclick = () => { const u = toastUndo; toastUndo = null; t.hidden = true; u && u() };
  toastT = setTimeout(() => { t.hidden = true; toastUndo = null }, undo ? ms : 2500);
}
function confirmBox(title, ok = 'Delete', danger = true) {
  return new Promise(res => {
    const m = $('#modal'), s = $('#mscrim');
    m.innerHTML = `<h2>${E(title)}</h2><div class="row2"><button class="btn sec" data-v="0">Cancel</button><button class="btn ${danger ? 'dang' : 'pri'}" data-v="1">${E(ok)}</button></div>`;
    m.hidden = s.hidden = false;
    const done = v => { m.hidden = s.hidden = true; res(v) };
    m.onclick = e => { const b = e.target.closest('[data-v]'); if (b) done(b.dataset.v === '1') };
    s.onclick = () => done(false);
    m.querySelector('[data-v="0"]').focus();
  });
}
let sheetClose = null;
function sheet(html, onClose) {
  const sh = $('#sheet'), sc = $('#scrim');
  sh.innerHTML = '<div class="grab"></div>' + html;
  sh.hidden = sc.hidden = false;
  sheetClose = onClose || null;
  sc.onclick = closeSheet;
  return sh;
}
function closeSheet() { $('#sheet').hidden = $('#scrim').hidden = true; const f = sheetClose; sheetClose = null; f && f() }
function download(name, data, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
const fileName = s => String(s).replace(/[^\w .-]+/g, '').trim().replace(/\s+/g, '-') || 'list';
const mins = ms => { if (ms < 60000) return ms < 1000 ? '0m' : '<1m'; const m = Math.round(ms / 60000); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm' };
const clock = ms => { const s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') };
const ago = t => { const d = now() - t; return d < 36e5 ? Math.max(1, Math.round(d / 6e4)) + 'm' : d < DAY ? Math.round(d / 36e5) + 'h' : Math.round(d / DAY) + 'd' };
const buzz = () => { try { navigator.vibrate && navigator.vibrate(12) } catch (e) {} };

// ---------------- navigation ----------------
function dropToast() { clearTimeout(toastT); toastUndo = null; $('#toast').hidden = true }
function go(tab) { dropToast(); S.ui.tab = tab; S.ui.page = null; save('ui'); closeResults(); draw() }
function open(page) { dropToast(); S.ui.page = page; save('ui'); closeResults(); draw() }
function back() { dropToast(); S.ui.page = null; save('ui'); draw() }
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
  badge();
  if (m === 'pick') drawPickBar();
  if (m === 'assign') drawAssignBar();
  if (m === 'nopick') drawNoPick();
  if (m === 'labels') drawLabels();
  if (m === 'data') drawData();
  if (m === 'page') drawPage();
  ver++;
  if (cam) Cam.want(); else Cam.stop();
  layout();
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
      return camMsg(e.name === 'NotAllowedError' ? 'Camera blocked' : 'No camera');
    }
    this.starting = false;
    if (!this.wantOn) return this.stop();
    $('#camMsg').hidden = true;
    vid.srcObject = this.stream;
    try { await vid.play() } catch (e) {}
    try { this.lock = await navigator.wakeLock?.request('screen') } catch (e) {}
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
    vis.clear(); layout();
  },
  async setTorch(on) {
    const tr = this.stream?.getVideoTracks()[0]; if (!tr) return;
    try { await tr.applyConstraints({ advanced: [{ torch: on }] }); this.torch = on } catch (e) {}
    $('#torch').style.color = this.torch ? 'var(--acc)' : '';
  },
  async loop() {
    if (this.busy) return;
    this.busy = true;
    const r0 = await reader.ready;
    if (r0.err) { this.busy = false; return camMsg('Tag reader failed') }
    while (this.stream) {
      await new Promise(r => vid.requestVideoFrameCallback ? vid.requestVideoFrameCallback(() => r()) : requestAnimationFrame(r));
      if (!this.stream || vid.readyState < 2 || !vid.videoWidth) continue;
      let b; try { b = await createImageBitmap(vid) } catch (e) { continue }
      const r = await reader.ask({ bmp: b }, [b]);
      if (r.err) { camMsg('Tag reader stopped'); break }
      const t = now();
      for (const g of r.tags) {
        if (!g.corners || g.id > 586) continue;
        vis.set(g.id, { c: g.corners, t });
        if (!seenSince.has(g.id)) seenSince.set(g.id, t);
      }
      for (const [id, v] of vis) if (t - v.t > 700) vis.delete(id);
      layout();
    }
    this.busy = false;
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
const cards = new Map();
function topInset() {
  for (const id of ['#scanBar', '#pickBar', '#assignBar']) { const e = $(id); if (!e.hidden) return e.offsetHeight + 4 }
  return 8;
}
function layout() {
  const ov = $('#ov'), svg = $('#rings');
  const m = mode();
  if (!(m === 'scan' || m === 'pick' || m === 'assign') || !vid.videoWidth) {
    for (const el of cards.values()) el.remove(); cards.clear(); svg.innerHTML = ''; return;
  }
  const W = ov.clientWidth, H = ov.clientHeight, vw = vid.videoWidth, vh = vid.videoHeight;
  const s = Math.max(W / vw, H / vh), ox = (W - vw * s) / 2, oy = (H - vh * s) / 2;
  const top = topInset();
  let rings = '';
  for (const [id, el] of cards) if (!vis.has(id)) { el.remove(); cards.delete(id) }
  const placed = [];
  const hit = (x, y, w, h) => placed.some(r => x < r[0] + r[2] + 4 && r[0] < x + w + 4 && y < r[1] + r[3] + 4 && r[1] < y + h + 4);
  const order = [...vis].sort((a, b) => a[1].c[0].y - b[1].c[0].y);
  for (const [id, v] of order) {
    const pts = v.c.map(p => [ox + p.x * s, oy + p.y * s]);
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, y0 = Math.min(...ys), y1 = Math.max(...ys);
    const cy = (y0 + y1) / 2;
    if (cx < 0 || cx > W || cy < top || cy > H) { const el = cards.get(id); if (el) { el.remove(); cards.delete(id) } continue }
    const st = tagState(id, m);
    rings += `<polygon points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="#0E1116" stroke-width="7" stroke-linejoin="round"/>` +
      `<polygon points="${pts.map(p => p.join(',')).join(' ')}" fill="${st.fill || 'none'}" stroke="${st.ring}" stroke-width="${st.w || 3}" stroke-linejoin="round" ${st.dash ? 'stroke-dasharray="8 6"' : ''}/>`;
    const key = m + ':' + ver;
    let el = cards.get(id);
    if (!el) { el = document.createElement('div'); el.dataset.tag = id; ov.appendChild(el); cards.set(id, el) }
    if (el.dataset.k !== key) {
      el.dataset.k = key;
      const c = card(id, m);
      el.className = 'oc ' + c.cls;
      el.innerHTML = c.html;
      el.hidden = !c.html;
    }
    if (el.hidden) continue;
    const w = el.offsetWidth, h = el.offsetHeight;
    const x = Math.max(8, Math.min(W - w - 8, cx - w / 2));
    const above = y0 - 8 - h, below = Math.min(y1 + 8, H - h - 8);
    let y = above >= top && !hit(x, above, w, h) ? above : !hit(x, below, w, h) ? below : above >= top ? above : below;
    placed.push([x, y, w, h]);
    el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
  svg.innerHTML = rings;
}
addEventListener('resize', layout);
function binItems(id) {
  const s = S.session; if (!s) return [];
  return s.items.map((it, i) => [it, i]).filter(([it]) => it.bin === id);
}
function tagState(id, m) {
  if (m === 'scan') return S.bins[id] ? { ring: '#E6E8EB' } : { ring: '#F5C518', dash: 1 };
  if (m === 'assign') return { ring: '#F5C518', w: 4 };
  const its = binItems(id);
  if (!its.length) return { ring: 'rgba(154,163,174,.5)', w: 2 };
  if (its.some(([it]) => it.st === 'open')) return { ring: '#F5C518', w: 5 };
  return { ring: '#3FB950', w: 5, fill: 'rgba(63,185,80,.25)' };
}
function card(id, m) {
  if (m === 'scan') {
    const b = S.bins[id];
    if (!b) return { cls: 'new', html: `<button data-act="bin" data-tag="${id}" style="display:flex;align-items:center;gap:6px;color:inherit;height:100%">${ICON('plus')}New bin <span class="tag">#${id}</span></button>` };
    let html = `<button data-act="bin" data-tag="${id}" style="display:flex;flex-direction:column;gap:6px;text-align:left;color:inherit">`;
    if (b.img) html += `<img class="pic" src="${b.img}" alt="">`;
    const parts = b.parts.slice(0, b.img ? 0 : 3);
    for (const p of parts) {
      const c = p.c === 'all' ? 0 : p.c[0];
      html += `<span class="r">${img(p.t, p.id, c)}${E(p.id)}</span>`;
      html += p.c === 'all' ? `<span class="sm muted">All colors</span>` : `<span style="display:flex;gap:4px;flex-wrap:wrap">${p.c.slice(0, 6).map(c => `<span class="dot" style="background:${chex(c)}"></span>`).join('')}</span>`;
    }
    const more = b.parts.length - parts.length;
    html += `<span class="tag">#${id}${more > 0 ? ` · ${b.parts.length} parts` : ''}</span></button>`;
    return { cls: 'scan', html };
  }
  if (m === 'assign') {
    const a = S.ui.assign, b = S.bins[id];
    const has = b && b.parts.some(p => p.t === a.t && p.id === a.id);
    return { cls: 'here', html: `<button data-act="here" data-tag="${id}" style="color:inherit;display:flex;align-items:center;gap:8px;height:100%">${has ? ICON('check') : ''}#${id}</button>` };
  }
  const its = binItems(id);
  if (!its.length) return { cls: '', html: '' };
  const openIts = its.filter(([it]) => it.st === 'open');
  if (!openIts.length) return { cls: 'done', html: `<span style="display:flex;align-items:center;gap:6px">${ICON('check')}#${id}</span>` };
  const multi = S.session.src.length > 1;
  const room = Math.max(1, Math.min(5, Math.floor((window.innerHeight * 0.45) / 52)));
  const show = openIts.length > room ? openIts.slice(0, room - 1) : openIts;
  let html = '';
  for (const [it, i] of show) {
    html += `<div class="pr"><button class="pk" data-act="pick" data-i="${i}">${img(it.type, it.id, it.color)}<span>${E(it.id)}</span><span class="dot" style="background:${chex(it.color)}"></span><span class="q">×${it.qty}</span>` +
      (multi ? `<span class="src" style="background:${SRC_COL[it.src % 6]}">${String.fromCharCode(65 + it.src)}</span>` : '') +
      `</button><button class="x" data-act="miss" data-i="${i}" aria-label="Not available">${ICON('x')}</button></div>`;
  }
  if (show.length < openIts.length) html += `<button class="more" data-act="binlist" data-tag="${id}">+${openIts.length - show.length}</button>`;
  const done = its.length - openIts.length;
  if (done) html += `<span class="tag" style="padding:0 8px 4px">${done} done</span>`;
  return { cls: '', html };
}
$('#ov').onclick = e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, tag = +b.dataset.tag, i = +b.dataset.i;
  if (a === 'bin') open({ t: 'bin', tag });
  else if (a === 'pick') pickItem(i);
  else if (a === 'miss') missItem(i);
  else if (a === 'binlist') binList(tag);
  else if (a === 'here') hereSheet(tag);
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
  const bm = q.match(/^#?(\d+)$/);
  if (bm && S.bins[+bm[1]]) html += `<button data-bin="${+bm[1]}"><span class="th">${ICON('scan')}</span><b>Bin #${+bm[1]}</b><span class="nm">${S.bins[+bm[1]].parts.length} parts</span></button>`;
  const hits = Core.search(index(), q, 40);
  const ql = q.toLowerCase();
  if (!hits.some(h => h.idl === ql) && /^[\w.-]+$/.test(q) && /\d/.test(q) && !/\d\s*x\s*\d/i.test(q)) hits.unshift({ type: 'P', id: q, name: '' });
  for (const h of hits) {
    const b = binOf(h.type, h.id);
    html += `<button data-t="${E(h.type)}" data-id="${E(h.id)}"><span class="th">${img(h.type, h.id, 0)}</span><span style="display:flex;flex-direction:column;flex:1"><b>${E(h.id)}</b><span class="nm">${E(h.name || pname(h.type, h.id))}</span></span><span class="bn">${b != null ? '#' + b : '+'}</span></button>`;
  }
  r.innerHTML = html || `<div class="muted" style="padding:16px">No match${S.catParts ? '' : ' · load catalog in Data'}</div>`;
  r.hidden = false;
}
$('#results').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  closeResults(); $('#q').blur();
  if (b.dataset.bin) return open({ t: 'bin', tag: +b.dataset.bin });
  const t = b.dataset.t, id = b.dataset.id, bin = binOf(t, id);
  if (bin != null) open({ t: 'bin', tag: bin, hl: t + '|' + id });
  else startAssign({ t, id, c: 0, from: 'search' });
};
document.addEventListener('pointerdown', e => { if (!e.target.closest('#results,#scanBar')) closeResults() });

// ---------------- assign (scan a bin for a part) ----------------
function startAssign(a) { S.ui.assign = a; save('ui'); closeResults(); draw() }
function endAssign() { S.ui.assign = null; save('ui'); draw() }
function drawAssignBar() {
  const a = S.ui.assign;
  $('#assignBar').innerHTML = `<div class="l1"><button class="ib" id="aClose" aria-label="Close">${ICON('x')}</button><span class="th">${img(a.t, a.id, a.c)}</span><span style="display:flex;flex-direction:column;flex:1"><b>${E(a.id)}</b><span class="sm muted">${a.c ? E(cname(a.c)) + ' · ' : ''}Scan its bin</span></span></div>`;
  $('#aClose').onclick = endAssign;
}
function hereSheet(tag) {
  const a = S.ui.assign, b = S.bins[tag];
  const name = pname(a.t, a.id);
  const sh = sheet(`<div style="display:flex;align-items:center;gap:16px"><span class="th" style="width:96px;height:96px;border-radius:14px">${img(a.t, a.id, a.c)}</span>
    <span style="display:flex;flex-direction:column;gap:6px"><span class="big">${E(a.id)}</span><span class="muted">${E(name)}</span>
    ${a.c ? `<span class="chip" style="align-self:flex-start"><span class="dot" style="background:${chex(a.c)}"></span>${E(cname(a.c))}</span>` : ''}</span></div>
    <div class="li" style="background:var(--bg)"><span class="grow"><b>Bin #${tag}</b></span><span class="muted sm" style="padding-right:8px">${b ? b.parts.length + ' parts' : 'New'}</span></div>
    <div class="row2"><button class="btn ghost" data-v="later" style="flex:none">Later</button>${a.c ? `<button class="btn sec" data-v="one">${E(cname(a.c))} only</button>` : ''}<button class="btn pri" data-v="all">All colors</button></div>`);
  sh.onclick = e => {
    const v = e.target.closest('[data-v]')?.dataset.v; if (!v) return;
    closeSheet();
    if (v === 'later') { addExc('unassigned', a); return endAssign() }
    const before = snap('bins', 'session');
    const moved = assign(tag, a.t, a.id, v === 'all' ? 'all' : [a.c]);
    remap();
    endAssign();
    toast(`${a.id} → #${tag}${moved.length ? ' (moved from #' + moved.join(', #') + ')' : ''}`, () => restore(before));
  };
}
function addExc(kind, a, note) {
  const k = kind + '|' + a.t + '|' + a.id + '|' + (a.c || 0);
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
  const items = [];
  lists.forEach((l, src) => { for (const i of l.items) items.push({ type: i.type, id: i.id, color: i.color, qty: i.qty, src, st: 'open', bin: binFor(i.type, i.id, i.color) }) });
  items.sort((a, b) => (a.bin ?? 1e9) - (b.bin ?? 1e9));
  S.session = { at: now(), last: now(), active: 0, src: lists.map(l => ({ key: l.key, name: l.name, ref: l.ref ?? null })), items, est: 0, choice: {} };
  S.session.est = estimate(items);
  seenSince.clear();
  save('session'); go('pick');
}
function timing(it) {
  const s = S.session, t = now();
  const from = Math.max(s.last, seenSince.get(it.bin) ?? s.last);
  const dur = Math.min(300000, Math.max(0, t - from));
  s.active += Math.min(300000, t - s.last);
  s.last = t;
  for (const [id] of vis) seenSince.set(id, t);
  for (const id of [...seenSince.keys()]) if (!vis.has(id)) seenSince.delete(id);
  return dur;
}
function pickItem(i) {
  const s = S.session, it = s.items[i]; if (!it || it.st !== 'open') return;
  const before = snap('session', 'stats');
  const dur = timing(it);
  it.st = 'picked'; it.dur = dur; it.t = now();
  if (it.bin != null) { const st = S.stats[it.bin] || (S.stats[it.bin] = { n: 0, ms: 0, picks: 0 }); st.n++; st.ms += dur; st.picks++ }
  save('session', 'stats'); buzz(); ver++; layout(); drawPickBar(); badge();
  toast(`${it.id} ${cname(it.color)} ×${it.qty}`, () => restore(before));
}
function missItem(i) {
  const s = S.session, it = s.items[i]; if (!it || it.st !== 'open') return;
  const before = snap('session');
  timing(it);
  it.st = 'missing'; it.t = now();
  save('session'); buzz(); ver++; layout(); drawPickBar(); badge();
  toast(`${it.id} not available`, () => restore(before));
}
function badge() { const n = S.session && !S.session.done ? S.session.items.filter(i => i.st === 'open').length : 0; $('#pickBadge').hidden = !n; $('#pickBadge').textContent = n }
function drawPickBar() {
  const s = S.session, its = s.items;
  const done = its.filter(i => i.st !== 'open').length, todo = its.filter(i => i.st === 'open');
  const un = todo.filter(i => i.bin == null).length;
  const left = estimate(todo.filter(i => i.bin != null));
  $('#pickBar').innerHTML = `<div class="l1"><span style="flex:1;display:flex;align-items:center;gap:6px;min-width:0"><b style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${E(s.src[0].name)}</b>${s.src.length > 1 ? `<span class="chip" style="height:24px;padding:0 6px">+${s.src.length - 1}</span>` : ''}</span>
   ${un ? `<button class="ib" id="pUn" aria-label="${un} parts without a bin" style="position:relative;color:var(--warn)">${ICON('warn')}<span class="badge" style="position:absolute;top:-6px;right:-6px">${un}</span></button>` : ''}
   <button class="btn pri" id="pFin" style="height:44px">Finish</button></div>
   <div style="display:flex;align-items:center;gap:10px"><span class="bar6"><i style="width:${its.length ? done / its.length * 100 : 0}%"></i></span><b class="sm">${done}/${its.length}</b><span class="sm muted">${mins(s.active)} · ~${mins(left)}</span></div>`;
  $('#pFin').onclick = finish;
  if (un) $('#pUn').onclick = () => open({ t: 'unassigned' });
}
function drawNoPick() {
  const s = S.session;
  $('#vPick').innerHTML = `<div class="stack" style="min-height:100%;justify-content:center;align-items:center;text-align:center">
    ${s && s.done ? `<button class="btn pri" id="npRep">Report</button>` : `<span class="muted">No pick running</span><button class="btn sec" id="npData">Choose lists</button>`}</div>`;
  if ($('#npData')) $('#npData').onclick = () => go('data');
  if ($('#npRep')) $('#npRep').onclick = () => open({ t: 'report' });
}
async function finish() {
  const s = S.session, todo = s.items.filter(i => i.st === 'open');
  if (todo.length && !await confirmBox(`Finish with ${todo.length} not picked?`, 'Finish', false)) return;
  for (const it of todo) { it.st = 'missing'; it.t = now() }
  for (const it of s.items) {
    if (it.st === 'missing' && it.bin == null) addExc('unassigned', { t: it.type, id: it.id, c: it.color });
    else if (it.st === 'missing') addExc('missing', { t: it.type, id: it.id, c: it.color }, '#' + it.bin);
  }
  s.done = now();
  save('session'); queueResults(s); open({ t: 'report' });
}
function binList(tag) {
  const its = binItems(tag).filter(([it]) => it.st === 'open');
  const sh = sheet(`<div class="hd"><h1>#${tag}</h1></div><div class="list">${its.map(([it, i]) =>
    `<div class="mrow"><button class="pk" data-act="pick" data-i="${i}" style="flex:1;display:flex;align-items:center;gap:10px;text-align:left;height:44px"><span class="th">${img(it.type, it.id, it.color)}</span><b>${E(it.id)}</b><span class="dot" style="background:${chex(it.color)}"></span><span class="muted">×${it.qty}</span></button><button class="ib" data-act="miss" data-i="${i}" aria-label="Not available">${ICON('x')}</button></div>`).join('')}</div>`);
  sh.onclick = e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    closeSheet();
    (b.dataset.act === 'pick' ? pickItem : missItem)(+b.dataset.i);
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
  f.innerHTML = head(`#${tag}`) + `
   <div style="position:relative"><input id="bq" type="search" placeholder="Part name or #" autocomplete="off" aria-label="Add part"><div id="bres" class="card list" style="margin-top:4px;overflow:hidden" hidden></div></div>
   <div class="list" id="bparts">${b.parts.map((pt, k) => `
    <div class="card" style="padding:12px;display:flex;flex-direction:column;gap:10px;${p.hl === pt.t + '|' + pt.id ? 'border-color:var(--acc)' : ''}">
     <div style="display:flex;align-items:center;gap:10px"><span class="th">${img(pt.t, pt.id, pt.c === 'all' ? 0 : pt.c[0])}</span>
      <span style="display:flex;flex-direction:column;flex:1"><b>${E(pt.id)}</b><span class="sm muted">${E(pname(pt.t, pt.id))}</span></span>
      <button class="ib" style="border:0;background:none" data-rm="${k}" aria-label="Remove ${E(pt.id)}">${ICON('x')}</button></div>
     <div style="display:flex;gap:6px;flex-wrap:wrap">${pt.c === 'all'
      ? `<button class="chip on" data-some="${k}">All colors</button>`
      : `<button class="chip" data-all="${k}">All</button>` + pt.c.map(c => `<button class="chip" data-rmc="${k}:${c}"><span class="dot" style="background:${chex(c)}"></span>${E(cname(c))}</button>`).join('')}
      <button class="chip" data-addc="${k}" aria-label="Add color" style="border:1px dashed #56616E;background:none;width:36px;justify-content:center;padding:0">${ICON('plus')}</button></div>
    </div>`).join('')}</div>
   <div class="card" style="display:flex;align-items:center;gap:12px;padding:10px 12px">
    ${b.img ? `<img src="${b.img}" alt="" style="width:72px;height:54px;border-radius:8px;object-fit:cover">` : `<span class="th" style="width:72px;height:54px">${ICON('cam')}</span>`}
    <span class="muted" style="flex:1">Bin image</span>
    ${b.img ? `<button class="ib" id="bImgRm" aria-label="Remove image">${ICON('x')}</button>` : ''}
    <label class="ib" aria-label="Take photo" style="cursor:pointer">${ICON('cam')}<input id="bImg" type="file" accept="image/*" capture="environment" hidden></label></div>
   ${S.bins[tag] ? `<button class="btn dang" id="bDel">${ICON('trash')}Delete bin</button>` : ''}`;
  const q = $('#bq'), res = $('#bres');
  q.oninput = () => {
    const v = q.value.trim(); if (!v) { res.hidden = true; return }
    const hits = Core.search(index(), v, 8);
    if (!hits.some(h => h.idl === v.toLowerCase()) && /^[\w.-]+$/.test(v) && /\d/.test(v) && !/\d\s*x\s*\d/i.test(v)) hits.unshift({ type: 'P', id: v, name: '' });
    res.innerHTML = hits.map(h => { const ob = binOf(h.type, h.id); return `<button data-t="${E(h.type)}" data-id="${E(h.id)}" style="min-height:52px;display:flex;align-items:center;gap:10px;padding:4px 12px;text-align:left"><span class="th" style="width:36px;height:36px">${img(h.type, h.id, 0)}</span><b>${E(h.id)}</b><span class="sm muted" style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${E(h.name || pname(h.type, h.id))}</span>${ob != null && ob !== tag ? `<span class="sm" style="color:var(--warn)">#${ob}</span>` : ''}</button>` }).join('');
    res.hidden = !hits.length;
  };
  res.onclick = e => {
    const h = e.target.closest('[data-id]'); if (!h) return;
    const before = snap('bins', 'session');
    const moved = assign(tag, h.dataset.t, h.dataset.id, 'all'); remap();
    p.hl = h.dataset.t + '|' + h.dataset.id; save('ui'); drawPage();
    if (moved.length) toast(`Moved from #${moved.join(', #')}`, () => { restore(before) });
    setTimeout(() => $('#bq')?.focus(), 0);
  };
  f.querySelector('#bparts').onclick = e => {
    const t = e.target.closest('button'); if (!t) return;
    const bin = S.bins[tag];
    const before = snap('bins', 'session');
    const done = (msg) => { bin.parts = bin.parts.filter(x => x.c === 'all' || x.c.length); relook(); remap(); save('bins'); drawPage(); if (msg) toast(msg, () => restore(before)) };
    if (t.dataset.rm != null) { const pt = bin.parts.splice(+t.dataset.rm, 1)[0]; done(`${pt.id} removed`) }
    else if (t.dataset.all != null) { bin.parts[+t.dataset.all].c = 'all'; done() }
    else if (t.dataset.rmc) { const [k, c] = t.dataset.rmc.split(':').map(Number); const pt = bin.parts[k]; pt.c = pt.c.filter(x => x !== c); done(`${cname(c)} removed`) }
    else if (t.dataset.some != null || t.dataset.addc != null) colorPicker(tag, +(t.dataset.some ?? t.dataset.addc));
  };
  $('#bImg').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    const bm = await createImageBitmap(file); const sc = Math.min(1, 480 / Math.max(bm.width, bm.height));
    const c = document.createElement('canvas'); c.width = bm.width * sc; c.height = bm.height * sc; c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
    ensureBin(tag).img = c.toDataURL('image/jpeg', 0.8); save('bins'); ver++; drawPage();
  };
  if ($('#bImgRm')) $('#bImgRm').onclick = () => { const before = snap('bins'); delete S.bins[tag].img; save('bins'); ver++; drawPage(); toast('Image removed', () => restore(before)) };
  if ($('#bDel')) $('#bDel').onclick = async () => {
    if (!await confirmBox(`Delete bin #${tag}?`)) return;
    delete S.bins[tag]; relook(); remap(); save('bins'); ver++; back();
  };
}
function colorPicker(tag, k) {
  const pt = S.bins[tag].parts[k];
  const all = [...COLORS.entries()].sort((a, b) => a[1].n.localeCompare(b[1].n));
  const sel = new Set(pt.c === 'all' ? [] : pt.c);
  const render = (q = '') => all.filter(([, v]) => v.n.toLowerCase().includes(q.toLowerCase())).map(([id, v]) =>
    `<button class="li" data-c="${id}" style="min-height:48px"><span class="dot" style="background:#${v.h}"></span><span class="grow">${E(v.n)}</span>${sel.has(id) ? `<span style="color:var(--acc);padding-right:8px">${ICON('check')}</span>` : ''}</button>`).join('');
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
  f.innerHTML = head('No bin') + `<div class="list">${its.map(([it, i]) => `
   <div class="mrow"><button data-a="${i}" style="flex:1;display:flex;align-items:center;gap:10px;text-align:left;min-height:44px"><span class="th">${img(it.type, it.id, it.color)}</span>
    <span style="display:flex;flex-direction:column"><b>${E(it.id)} <span class="muted" style="font-weight:500">×${it.qty}</span></b><span class="sm muted">${E(cname(it.color))}${pname(it.type, it.id) ? ' · ' + E(pname(it.type, it.id)) : ''}</span></span></button>
    <button class="ib" data-m="${i}" aria-label="Not available">${ICON('x')}</button></div>`).join('') || '<span class="muted">All parts have bins</span>'}</div>`;
  f.querySelector('.list').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.a != null) { const it = s.items[+b.dataset.a]; S.ui.page = null; startAssign({ t: it.type, id: it.id, c: it.color, from: 'pick' }) }
    else { missItem(+b.dataset.m); drawPage() }
  };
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
  f.innerHTML = `<div class="hd"><h1>${E(s.src[0].name)}${s.src.length > 1 ? ` <span class="sm muted">+${s.src.length - 1}</span>` : ''}</h1><button class="ib" id="rClose" aria-label="Close">${ICON('x')}</button></div>
   <div class="tiles">
    <div class="tile"><span class="big">${picked.length}<span class="muted" style="font-size:15px">/${its.length}</span></span><span class="sm muted">Picked</span></div>
    <div class="tile"><span class="big">${clock(s.active)}</span><span class="sm muted">Est ${clock(s.est)}</span></div>
    <div class="tile"><span class="big">${bins.size}</span><span class="sm muted">Bins</span></div>
    <div class="tile" style="${miss.length ? 'background:#2A1E14;border-color:#5A3A1E' : ''}"><span class="big" style="${miss.length ? 'color:var(--warn)' : ''}">${miss.length}</span><span class="sm muted">Missing</span></div></div>
   ${slow.length ? `<div class="card" style="padding:12px;display:flex;flex-direction:column;gap:8px"><span class="lbl" style="padding:0">Slowest bins</span>
    ${slow.map(([b, ms]) => `<div style="display:flex;align-items:center;gap:10px;font-size:13px"><b style="width:44px">#${b}</b><span class="bar6"><i style="width:${ms / mx * 100}%;background:var(--warn)"></i></span><span class="muted" style="width:36px;text-align:right">${Math.round(ms / 1000)}s</span></div>`).join('')}</div>` : ''}
   ${miss.length ? `<div class="list"><span class="lbl">Missing</span>${miss.map(([it, i]) => `
    <div class="mrow"><span class="th" style="width:36px;height:36px">${img(it.type, it.id, it.color)}</span>
     <a href="https://www.bricklink.com/v2/catalog/catalogitem.page?${it.type}=${encodeURIComponent(it.id)}${it.color ? '&C=' + it.color : ''}#T=P" target="_blank" rel="noopener" style="display:flex;flex-direction:column;flex:1;color:inherit;text-decoration:none"><b style="font-size:13px">${E(it.id)} <span class="muted" style="font-weight:500">×${it.qty}</span></b><span class="sm muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${E(cname(it.color))}</span></a>
</div>`).join('')}</div>` : ''}
   ${s.src.some(x => x.ref != null) ? `<div class="sm muted" id="rSync" style="display:flex;align-items:center;gap:6px">${ICON('sync')}${sentState(s)}</div>` : ''}
   <div class="row2" style="margin-top:auto">${miss.length ? `<button class="btn pri" id="rXml">XML · ${miss.length}</button><button class="btn sec" id="rCsv">CSV · ${miss.length}</button>` : ''}
    <button class="btn ghost" id="rFill" style="${miss.length ? 'flex:none' : ''}" aria-label="Wanted list with picked quantities filled">${ICON('down')}${miss.length ? '' : 'Filled XML'}</button></div>`;
  const name = fileName(s.src.map(x => x.name).join('+'));
  const missing = () => Core.mergeItems(miss.map(([it]) => ({ type: it.type, id: it.id, color: it.color, qty: it.qty })));
  if ($('#rXml')) $('#rXml').onclick = () => download(`missing-${name}.xml`, Core.wantedXml(missing()), 'application/xml');
  if ($('#rCsv')) $('#rCsv').onclick = () => download(`missing-${name}.csv`, 'Type,Part,Name,Color ID,Color,Quantity\n' + missing().map(it => `${it.type},${it.id},"${pname(it.type, it.id).replace(/"/g, '""')}",${it.color},"${cname(it.color)}",${it.qty}`).join('\n') + '\n', 'text/csv');
  $('#rFill').onclick = () => s.src.forEach((src, k) => {
    const l = S.lists.find(l => l.key === src.key);
    const got = new Map();
    for (const it of its) if (it.src === k && it.st === 'picked') { const key = it.type + '|' + it.id + '|' + it.color; got.set(key, (got.get(key) || 0) + it.qty) }
    const base = l ? l.items : its.filter(it => it.src === k);
    download(`filled-${fileName(src.name)}.xml`, Core.wantedXml(base.map(i => { const key = i.type + '|' + i.id + '|' + i.color, g = Math.min(i.qty, got.get(key) || 0); got.set(key, (got.get(key) || 0) - g); return { type: i.type, id: i.id, color: i.color, qty: i.qty, filled: g } })), 'application/xml');
  });
  $('#rClose').onclick = () => {
    if (!s.done) return back();
    S.history.unshift(s); S.history = S.history.slice(0, 20); S.session = null;
    save('history', 'session'); S.ui.page = null; go('pick');
  };
}
function pageReports(f) {
  f.innerHTML = head('Reports') + `<div class="list">${S.history.map((s, k) => `<button class="li" data-k="${k}"><span class="grow"><b>${E(s.src.map(x => x.name).join(' + '))}</b><span class="sm muted">${new Date(s.done).toLocaleDateString()} · ${s.items.filter(i => i.st === 'picked').length}/${s.items.length}</span></span>${ICON('next')}</button>`).join('') || '<span class="muted">None yet</span>'}</div>`;
  f.querySelector('.list').onclick = e => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    if (S.session && !S.session.done) return toast('Finish the current pick first');
    if (S.session && S.session.done) { S.history.unshift(S.session) }
    const k = +b.dataset.k + (S.session && S.session.done ? 1 : 0);
    S.session = S.history.splice(k, 1)[0]; save('session', 'history'); open({ t: 'report' });
  };
}
function pageExc(f) {
  f.innerHTML = head('Exceptions', S.exc.length ? `<button class="btn ghost" id="eClr" style="height:44px">Clear</button>` : '') + `<div class="list">${S.exc.map((x, k) => `
   <div class="mrow"><button data-o="${k}" style="flex:1;display:flex;align-items:center;gap:10px;text-align:left;min-height:44px"><span class="th">${img(x.t, x.id, x.c)}</span>
    <span style="display:flex;flex-direction:column"><b>${E(x.id)}</b><span class="sm muted">${x.kind === 'unassigned' ? 'No bin' : x.kind === 'missing' ? 'Not found ' + E(x.note) : E(x.note)} · ${E(cname(x.c))}</span></span></button>
    <button class="ib" data-x="${k}" aria-label="Dismiss">${ICON('x')}</button></div>`).join('') || '<span class="muted">Nothing here</span>'}</div>`;
  f.querySelector('.list').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.x != null) { const before = snap('exc'); S.exc.splice(+b.dataset.x, 1); save('exc'); drawPage(); toast('Dismissed', () => { restore(before); drawPage() }) }
    else {
      const x = S.exc[+b.dataset.o];
      if (x.kind === 'missing' && x.note.startsWith('#')) open({ t: 'bin', tag: +x.note.slice(1), hl: x.t + '|' + x.id });
      else { S.exc.splice(+b.dataset.o, 1); save('exc'); S.ui.page = null; S.ui.tab = 'scan'; startAssign({ t: x.t, id: x.id, c: x.c, from: 'exc' }) }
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
  const est = estimate(chosen.flatMap(l => l.items.map(i => ({ bin: binFor(i.type, i.id, i.color) }))));
  const running = S.session && !S.session.done;
  v.innerHTML = `<div class="stack">
   ${hasServer() ? `<div class="li" id="dSync"></div>` : ''}
   <label class="drop">${ICON('down')}<span>Open .xml / .io</span><input type="file" id="dFile" accept=".xml,.io,application/xml,text/xml" multiple></label>
   ${prog ? `<div class="card" style="padding:12px;display:flex;flex-direction:column;gap:8px"><div style="display:flex"><b style="flex:1">${E(prog.name)}</b><span class="muted">${Math.round(prog.p * 100)}%</span></div><span class="bar6"><i style="width:${prog.p * 100}%"></i></span></div>` : ''}
   ${S.lists.length ? `<div class="list"><span class="lbl">Lists</span>${S.lists.map(l => `
    <div class="li" style="padding-left:0"><label style="display:flex;align-items:center;gap:12px;flex:1;min-height:52px;padding-left:14px;cursor:pointer"><input type="checkbox" data-sel="${l.key}" ${sel.has(l.key) ? 'checked' : ''}>
     <span class="grow"><b>${E(l.name)}</b><span class="sm muted">${l.items.length} lots · ${ago(l.at)}${l.unmapped && l.unmapped.length ? ' · ' + l.unmapped.length + ' unknown colors' : ''}</span></span></label>
     ${l.fmt === 'server' ? `<span class="ib muted" style="border:0;background:none" aria-label="From server">${ICON('sync')}</span>` : `<button class="ib" style="border:0;background:none" data-send="${l.key}" aria-label="Phone link">${ICON('phone')}</button>
     <button class="ib" style="border:0;background:none" data-del="${l.key}" aria-label="Remove ${E(l.name)}">${ICON('x')}</button>`}</div>`).join('')}</div>` : ''}
   ${running ? `<button class="btn pri" id="dResume">Resume pick</button>` : chosen.length ? `<button class="btn pri" id="dStart">Start pick · ${chosen.length}<span style="font-weight:600;opacity:.75;font-size:13px">~${mins(est)}</span></button>` : ''}
   <div class="list">
    <button class="li" data-pg="exc">${ICON('warn')}<span class="grow"><b>Exceptions</b></span>${S.exc.length ? `<span class="badge">${S.exc.length}</span>` : ''}${ICON('next')}</button>
    <button class="li" data-pg="slot">${ICON('swap')}<span class="grow"><b>Slotting</b></span>${ICON('next')}</button>
    <button class="li" data-pg="reports">${ICON('list')}<span class="grow"><b>Reports</b></span><span class="sm muted">${S.history.length || ''}</span>${ICON('next')}</button>
    <button class="li" data-pg="cat">${ICON('book')}<span class="grow"><b>Catalog</b></span><span class="sm muted">${S.catParts ? S.catParts.length.toLocaleString() : 'Not loaded'}</span>${ICON('next')}</button>
    <button class="li" data-pg="server">${ICON('sync')}<span class="grow"><b>Server</b></span><span class="sm muted">${hasServer() ? E(host()) : 'Off'}</span>${ICON('next')}</button>
   </div>
   <div class="list"><span class="lbl">Backup · ${Object.keys(S.bins).length} bins</span><div class="row2"><button class="btn sec" id="dExp">Export</button><label class="btn ghost" style="flex:1;cursor:pointer;color:var(--ink)">Restore<input type="file" id="dImp" accept=".json,application/json" hidden></label></div></div>
  </div>`;
  $('#dFile').onchange = e => { importFiles([...e.target.files]); e.target.value = '' };
  v.querySelectorAll('[data-sel]').forEach(c => c.onchange = () => { c.checked ? sel.add(c.dataset.sel) : sel.delete(c.dataset.sel); S.ui.sel = [...sel]; save('ui'); drawData() });
  v.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const before = snap('lists', 'ui'); S.lists = S.lists.filter(l => l.key !== b.dataset.del); save('lists'); drawData(); toast('List removed', () => restore(before)) });
  v.querySelectorAll('[data-send]').forEach(b => b.onclick = () => sendSheet(S.lists.find(l => l.key === b.dataset.send)));
  v.querySelectorAll('[data-pg]').forEach(b => b.onclick = () => open({ t: b.dataset.pg }));
  if ($('#dStart')) $('#dStart').onclick = () => startPick([...sel]);
  if ($('#dResume')) $('#dResume').onclick = () => go('pick');
  $('#dExp').onclick = exportAll;
  if (hasServer()) { drawSync(); if (!sync.busy && now() - sync.at > 30000) pull() }
  $('#dImp').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) restoreAll(f) };
}
const newKey = () => now().toString(36) + Math.random().toString(36).slice(2, 6);
function addList(name, fmt, items, unmapped) {
  const key = newKey();
  S.lists.unshift({ key, name, fmt, at: now(), items, unmapped: unmapped || [] });
  S.ui.sel = [...new Set([key, ...S.ui.sel])];
  for (const i of items) if (i.ldraw != null) addExc('color', { t: i.type, id: i.id, c: 0 }, 'LDraw color ' + i.ldraw);
  save('lists', 'ui');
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
      addList(name, io ? 'io' : 'xml', items, unmapped);
      tick(1); toast(`${name} · ${items.length} lots`);
    } catch (e) { toast(`${name}: ${e.message}`) }
    await new Promise(r => setTimeout(r, 300));
  }
  prog = null; drawData();
}
async function sendSheet(l) {
  const data = await Core.pack({ n: l.name, f: l.fmt, i: l.items.map(i => [i.type, i.id, i.color, i.qty]), u: l.unmapped });
  const url = location.origin + location.pathname + '#import=' + data;
  const sh = sheet(`<div class="hd"><h1>${E(l.name)}</h1></div>
   <a class="btn pri" href="${url}" id="sLink">${ICON('phone')}Phone link</a>
   <div class="row2"><button class="btn sec" id="sCopy">Copy</button>${navigator.share ? '<button class="btn sec" id="sShare">Share</button>' : ''}</div>
   <span class="sm muted">Firefox: right-click Phone link › Send Link to Device</span>`);
  $('#sLink').onclick = e => e.preventDefault();
  $('#sCopy').onclick = async () => { try { await navigator.clipboard.writeText(url); $('#sCopy').textContent = 'Copied' } catch (e) { $('#sCopy').textContent = 'Failed' } };
  if ($('#sShare')) $('#sShare').onclick = () => navigator.share({ title: l.name, url }).catch(() => {});
}
async function hashImport() {
  const m = location.hash.match(/^#import=([\w-]+)/);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const o = await Core.unpack(m[1]);
    addList(o.n || 'List', o.f || 'xml', o.i.map(([type, id, color, qty]) => ({ type, id, color, qty })), o.u);
    S.ui.tab = 'data'; S.ui.page = null; save('ui');
    toast(`${o.n} added`);
  } catch (e) { toast('Link could not be read') }
}
async function exportAll() {
  await flush();
  const data = {}; for (const k of KEYS) data[k] = S[k];
  download(`bin-scanner-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'lego-bin-scanner', v: 1, at: new Date().toISOString(), data }), 'application/json');
}
async function restoreAll(file) {
  let o;
  try { o = JSON.parse(await file.text()); if (o.app !== 'lego-bin-scanner') throw 0 } catch (e) { return toast('Not a backup file') }
  const nb = Object.keys(o.data.bins || {}).length;
  if (!await confirmBox(`Replace everything with ${nb} bins from backup?`, 'Replace')) return;
  const d = DEF();
  for (const k of KEYS) { S[k] = o.data[k] ?? d[k]; dirty.add(k) }
  await flush(); loadCatalog(); relook(); draw(); toast('Restored');
}


// ---------------- server ----------------
// Optional. A server lists what to pick (GET /lists) and gets what happened
// (POST /results). The contract is in the README; the scanner knows nothing
// about BrickLink or any other site.
const sync = { busy: false, at: 0, err: '' };
const hasServer = () => !!S.cfg.endpoint;
const host = () => { try { return new URL(S.cfg.endpoint).host } catch (e) { return S.cfg.endpoint } };
async function api(path, body) {
  const h = { Accept: 'application/json' };
  if (S.cfg.token) h.Authorization = 'Bearer ' + S.cfg.token;
  if (body) h['Content-Type'] = 'application/json';
  let r;
  try {
    r = await fetch(Core.apiUrl(S.cfg.endpoint, path), { method: body ? 'POST' : 'GET', headers: h, body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined });
  } catch (e) { throw new Error(navigator.onLine === false ? 'Offline' : 'No reply') }
  if (r.status === 401 || r.status === 403) throw new Error('Token refused');
  if (!r.ok) throw new Error('Server ' + r.status);
  if (r.status === 204) return null;
  const t = await r.text();
  try { return t ? JSON.parse(t) : null } catch (e) { throw new Error('Reply is not JSON') }
}
function queueResults(s) {
  s.src.forEach((src, k) => {
    if (src.ref == null) return;
    S.outbox = S.outbox.filter(b => b.ref !== src.ref);
    S.outbox.push(Core.resultsBody(s, k));
    src.sent = false;
  });
  save('outbox', 'session');
  if (hasServer()) pushOutbox().then(() => {}, () => {});
}
let pushing = null;
function pushOutbox() {
  if (pushing) return pushing;
  const run = async () => {
    await null; // never finish synchronously, or the lock below is never released
    try {
      while (S.outbox.length && hasServer()) {
        const b = S.outbox[0];
        await api('/results', b);
        S.outbox.shift();
        for (const s of [S.session, ...S.history]) if (s) for (const x of s.src) if (x.ref === b.ref && s.done && Date.parse(b.finished) === s.done) x.sent = true;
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
async function pull() {
  if (!hasServer() || sync.busy) return;
  sync.busy = true; sync.err = ''; drawSync();
  try {
    await pushOutbox().catch(e => { sync.err = 'Results: ' + e.message });
    const got = Core.parseRemote(await api('/lists'));
    // Lists the server no longer sends go away, unless a pick is using them.
    const keep = new Set(S.session && !S.session.done ? S.session.src.map(x => x.key) : []);
    const refs = new Set(got.map(g => g.ref));
    const old = new Map(S.lists.filter(l => l.fmt === 'server').map(l => [l.ref, l]));
    S.lists = S.lists.filter(l => l.fmt !== 'server' || refs.has(l.ref) || keep.has(l.key));
    const add = [];
    for (const g of got) {
      const o = old.get(g.ref);
      if (o) { if (!keep.has(o.key)) { o.items = g.items; o.name = g.name } }
      else add.push({ key: newKey(), name: g.name, fmt: 'server', ref: g.ref, at: now(), items: g.items, unmapped: [] });
    }
    S.lists.unshift(...add);
    S.ui.sel = [...new Set([...add.map(l => l.key), ...S.ui.sel])].filter(k => S.lists.some(l => l.key === k));
    save('lists', 'ui');
    sync.at = now();
    if (add.length && S.ui.tab !== 'data') toast(`${add.length} new from ${host()}`);
  } catch (e) { sync.err = e.message; sync.at = now() }
  sync.busy = false;
  if (mode() === 'data') drawData(); else drawSync();
}
function drawSync() {
  const el = $('#dSync'); if (!el) return;
  const q = S.outbox.length;
  el.innerHTML = `<span class="grow"><b>${E(host())}</b><span class="sm" style="color:${sync.err ? 'var(--warn)' : 'inherit'}">${sync.busy ? '…' : sync.err ? E(sync.err) : sync.at ? '<span class="muted">' + ago(sync.at) + '</span>' : ''}${q ? ` <span class="muted">· ${q} to send</span>` : ''}</span></span>
   <button class="ib" id="dPull" aria-label="Refresh" ${sync.busy ? 'disabled' : ''}>${ICON('sync')}</button>`;
  $('#dPull').onclick = () => pull();
}
function pageServer(f) {
  const c = S.cfg;
  f.innerHTML = head('Server') + `
   <input id="sUrl" type="url" inputmode="url" placeholder="https://" value="${E(c.endpoint)}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Server address">
   <input id="sTok" type="password" placeholder="Token" value="${E(c.token)}" autocomplete="off" aria-label="Token">
   <div id="sMsg" class="sm" style="min-height:20px"></div>
   <div class="row2">${c.endpoint ? `<button class="btn ghost" id="sOff" style="flex:none">Disconnect</button>` : ''}<button class="btn pri" id="sOk">Connect</button></div>`;
  const msg = (t, bad) => { const m = $('#sMsg'); m.textContent = t; m.style.color = bad ? 'var(--warn)' : '' };
  $('#sOk').onclick = async () => {
    const url = $('#sUrl').value.trim().replace(/\/+$/, ''), tok = $('#sTok').value.trim();
    try { Core.apiUrl(url, '') } catch (e) { return msg(e.message, 1) }
    const before = { endpoint: c.endpoint, token: c.token };
    c.endpoint = url; c.token = tok; save('cfg');
    msg('…'); sync.at = 0; await pull();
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
async function hashConnect() {
  let o;
  try { o = Core.parseConnect(location.hash) } catch (e) { history.replaceState(null, '', location.pathname + location.search); return toast('Setup link needs https://') }
  if (!o) return;
  history.replaceState(null, '', location.pathname + location.search);
  let h = o.endpoint; try { h = new URL(o.endpoint).host } catch (e) {}
  if (!await confirmBox(`Connect to ${h}?`, 'Connect', false)) return;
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
  $('#lMm').onchange = () => set({ labelMm: Math.max(10, Math.min(180, Math.round(+$('#lMm').value) || 50)) });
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

// ---------------- start ----------------
(async () => {
  try {
    await DB.open();
    const d = DEF();
    for (const k of KEYS) { const v = await DB.get(k); S[k] = v === undefined ? d[k] : v }
    S.cfg = { ...d.cfg, ...S.cfg }; S.ui = { ...d.ui, ...S.ui };
  } catch (e) { console.error(e); toast('Storage unavailable: changes will not be kept') }
  loadCatalog(); relook(); remap();
  if (S.ui.page && !['bin', 'report', 'unassigned', 'exc', 'slot', 'cat', 'reports', 'server'].includes(S.ui.page.t)) S.ui.page = null;
  if (S.ui.page && ['report', 'unassigned'].includes(S.ui.page.t) && !S.session) S.ui.page = null;
  if (S.session && !S.session.done) { S.session.last = now(); if (!S.ui.page && !S.ui.assign) S.ui.tab = 'pick' }
  await hashImport();
  draw();
  hashConnect();
  addEventListener('hashchange', async () => { await hashImport(); draw(); hashConnect() });
  addEventListener('online', () => pull());
  if (hasServer()) pull();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
window.__app = { S, draw, vis, layout, startPick, assign, remap, flush, pull, sync, pushOutbox };
})();
