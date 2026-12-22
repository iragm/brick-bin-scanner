// BrickLink store orders for the LEGO bin scanner, as a Cloudflare Worker.
//
// It speaks the scanner's server contract (README › Your own server):
//   GET  /lists    open BrickLink orders, one list per order
//   POST /results  what was picked; the order then leaves the list
// and serves a setup page at / that connects a phone in one tap.
//
// Settings (Cloudflare › Workers › this worker › Settings › Variables):
//   BRICKLINK_CONSUMER_KEY, BRICKLINK_CONSUMER_SECRET,
//   BRICKLINK_TOKEN, BRICKLINK_TOKEN_SECRET   secrets, from BrickLink
//   SCANNER_PASSWORD   secret you make up; the phone and setup page use it
//   ORDER_STATUSES     which orders to pick (default: not yet packed)
//   MARK_PACKED        "yes" sets a fully picked order to PACKED on BrickLink
//   SCANNER_URL        where the scanner page lives
// STATE (KV) remembers finished orders, cached order items and recent results.

const DEFAULTS = {
  ORDER_STATUSES: 'PENDING,UPDATED,PROCESSING,READY,PAID',
  SCANNER_URL: 'https://iragm.github.io/brick-bin-scanner/',
};
const TYPES = { PART: 'P', MINIFIG: 'M', SET: 'S', BOOK: 'B', GEAR: 'G', CATALOG: 'C', INSTRUCTION: 'I', ORIGINAL_BOX: 'O' };
const MAX_ITEM_FETCHES = 18;   // per refresh; the rest come on the next one
const KEEP_DONE_DAYS = 120;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const html = (body, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' } });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cfg = (env, k) => (env[k] ?? '').toString().trim() || DEFAULTS[k] || '';

// ---------- BrickLink API (OAuth 1.0, HMAC-SHA1) ----------
class BLError extends Error { constructor(code, msg) { super(msg); this.code = code } }
const pct = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
async function hmacSha1(key, msg) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)));
  let b = ''; for (const x of sig) b += String.fromCharCode(x);
  return btoa(b);
}
export async function signedRequest(env, method, path, query = {}, body, now = Date.now(), nonce = crypto.randomUUID().replace(/-/g, '')) {
  const base = (env.BRICKLINK_API || 'https://api.bricklink.com/api/store/v1').replace(/\/+$/, '');
  const url = new URL(base + path);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const o = {
    oauth_consumer_key: cfg(env, 'BRICKLINK_CONSUMER_KEY'), oauth_token: cfg(env, 'BRICKLINK_TOKEN'),
    oauth_signature_method: 'HMAC-SHA1', oauth_timestamp: String(Math.floor(now / 1000)), oauth_nonce: nonce, oauth_version: '1.0',
  };
  const params = [...Object.entries(o), ...url.searchParams.entries()].map(([k, v]) => [pct(k), pct(v)])
    .sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
  const sbs = [method.toUpperCase(), pct(url.origin + url.pathname), pct(params.map(p => p.join('=')).join('&'))].join('&');
  o.oauth_signature = await hmacSha1(pct(cfg(env, 'BRICKLINK_CONSUMER_SECRET')) + '&' + pct(cfg(env, 'BRICKLINK_TOKEN_SECRET')), sbs);
  // Query in the same RFC 3986 form that was signed.
  const qs = [...url.searchParams.entries()].map(([k, v]) => pct(k) + '=' + pct(v)).join('&');
  return {
    url: url.origin + url.pathname + (qs ? '?' + qs : ''),
    init: {
      method,
      headers: { Authorization: 'OAuth realm="", ' + Object.entries(o).map(([k, v]) => `${k}="${pct(v)}"`).join(', '), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    },
  };
}
async function bl(env, method, path, query, body) {
  for (const k of ['BRICKLINK_CONSUMER_KEY', 'BRICKLINK_CONSUMER_SECRET', 'BRICKLINK_TOKEN', 'BRICKLINK_TOKEN_SECRET'])
    if (!cfg(env, k)) throw new BLError(0, `${k} is not set. Add it in Cloudflare under this worker's Settings › Variables and Secrets.`);
  const { url, init } = await signedRequest(env, method, path, query, body);
  let r;
  try { r = await fetch(url, init) } catch (e) { throw new BLError(0, 'Could not reach BrickLink: ' + e.message) }
  let j;
  try { j = await r.json() } catch (e) { throw new BLError(r.status, `BrickLink answered with something other than JSON (HTTP ${r.status}). It may be down; try again later.`) }
  const code = +((j && j.meta && j.meta.code) || r.status);
  if (code >= 200 && code < 300) return j.data;
  const detail = [j && j.meta && j.meta.message, j && j.meta && j.meta.description].filter(Boolean).join(': ');
  if (code === 401) throw new BLError(401, `BrickLink refused the keys (${detail}). Check the four BrickLink values, and that the access token was made with IP address 0.0.0.0 and mask 0.0.0.0.`);
  if (code === 429 || /too_?many/i.test(detail)) throw new BLError(429, `BrickLink's limit of 5,000 calls a day is used up (${detail || code}). Try again tomorrow.`);
  if (code === 403) throw new BLError(403, `BrickLink said no (${detail}). The API needs a BrickLink store account.`);
  throw new BLError(code, `BrickLink error ${code}${detail ? ': ' + detail : ''}`);
}

// ---------- state ----------
// One KV key per order, so writes never collide (KV allows about one write a
// second to the same key) and old entries expire on their own.
//   done:<ref>    finished order        items:<ref>  cached order lines
//   result:<ref>  last pick of an order token        the phone's access token
//   fail:<ip>     failed logins, for rate limiting
const DAY = 86400;
function kv(env) {
  if (!env.STATE) throw new BLError(0, 'The STATE storage is missing. Redeploy with the Deploy to Cloudflare button, which creates it.');
  return env.STATE;
}
async function keysWith(env, prefix) {
  const out = []; let cursor;
  for (let i = 0; i < 10; i++) {
    const r = await kv(env).list({ prefix, cursor });
    out.push(...r.keys);
    if (r.list_complete) break;
    cursor = r.cursor;
  }
  return out;
}
const doneSet = async env => new Set((await keysWith(env, 'done:')).map(k => k.name.slice(5)));
async function recentResults(env, n) {
  const keys = (await keysWith(env, 'result:')).sort((a, b) => ((b.metadata && b.metadata.at) || 0) - ((a.metadata && a.metadata.at) || 0)).slice(0, n);
  return (await Promise.all(keys.map(k => kv(env).get(k.name, 'json')))).filter(Boolean);
}
// Run fn over items, a few at a time.
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k) } }));
  return out;
}

// ---------- the scanner contract ----------
const sig = o => [o.status, o.total_count, o.unique_count, o.date_status_changed || ''].join('|');
export function toItems(data) {
  const out = [];
  for (const it of (Array.isArray(data) ? data : []).flat()) {
    if (!it || typeof it !== 'object' || !it.item) continue;
    const t = TYPES[it.item.type];
    const id = String(it.item.no || '').trim();
    const qty = Math.round(+it.quantity || 0);
    if (!t || !id || qty < 1) continue;
    const o = { type: t, id, color: Math.max(0, Math.round(+it.color_id || 0)), qty };
    const c = String(it.new_or_used || '').toUpperCase();
    if (c === 'N' || c === 'U') o.cond = c;
    out.push(o);
  }
  return out;
}
async function openOrders(env) {
  const [orders, done] = await Promise.all([
    bl(env, 'GET', '/orders', { direction: 'in', status: cfg(env, 'ORDER_STATUSES').replace(/\s+/g, ''), filed: 'false' }),
    doneSet(env),
  ]);
  return (orders || []).filter(o => o && o.order_id != null && !done.has(String(o.order_id)))
    .sort((a, b) => String(a.date_ordered || '').localeCompare(String(b.date_ordered || '')));
}
async function lists(env) {
  const orders = await openOrders(env);
  const cached = await pool(orders, 20, o => kv(env).get('items:' + o.order_id, 'json'));
  // Orders that are new or changed need their lines from BrickLink: a few at a
  // time and a limited number per refresh, so the phone always gets an answer quickly.
  const need = orders.map((o, k) => [o, k]).filter(([o, k]) => !(cached[k] && cached[k].sig === sig(o))).slice(0, MAX_ITEM_FETCHES);
  let failed = 0;
  await pool(need, 6, async ([o, k]) => {
    try {
      const items = toItems(await bl(env, 'GET', `/orders/${encodeURIComponent(o.order_id)}/items`));
      cached[k] = { sig: sig(o), items };
      await kv(env).put('items:' + o.order_id, JSON.stringify(cached[k]), { expirationTtl: 30 * DAY });
    } catch (e) { if (e.code === 429) throw e; failed++; cached[k] = null }  // out of calls: say so
  });
  const out = [];
  orders.forEach((o, k) => {
    const c = cached[k];
    if (c && c.sig === sig(o) && c.items.length) out.push({ ref: String(o.order_id), name: `#${o.order_id} · ${o.buyer_name || 'buyer'}`, items: c.items });
  });
  // more: orders not read yet (over the limit, or BrickLink failed); the next refresh gets them.
  const more = orders.filter((o, k) => !(cached[k] && cached[k].sig === sig(o))).length;
  return { v: 1, lists: out, more, ...(failed ? { failed } : {}) };
}
const lineKey = i => [i.type, i.id, i.color, i.cond || ''].join('|');
function sameLines(a, b) {
  const m = new Map();
  for (const i of a) m.set(lineKey(i), (m.get(lineKey(i)) || 0) + i.qty);
  for (const i of b) m.set(lineKey(i), (m.get(lineKey(i)) || 0) - i.qty);
  return [...m.values()].every(v => v === 0);
}
async function results(env, b) {
  if (!b || typeof b !== 'object' || !/^\d{1,12}$/.test(String(b.ref ?? ''))) return json({ error: 'ref must be a BrickLink order number' }, 400);
  if (!Array.isArray(b.items) || b.items.length > 5000) return json({ error: 'items must be a list' }, 400);
  const ref = String(b.ref);
  const items = b.items.map(i => {
    const o = {
      type: /^[PMSGBCIO]$/.test(i && i.type) ? i.type : 'P', id: String(i && i.id || '').slice(0, 60), color: Math.max(0, Math.round(+(i && i.color) || 0)),
      qty: Math.max(0, Math.round(+(i && i.qty) || 0)), status: i && i.status === 'picked' ? 'picked' : 'missing', bin: Number.isInteger(i && i.bin) ? i.bin : null,
    };
    if (i && (i.cond === 'N' || i.cond === 'U')) o.cond = i.cond;
    if (i && i.name) o.name = String(i.name).slice(0, 200);
    if (i && i.colorName) o.colorName = String(i.colorName).slice(0, 60);
    return o;
  });
  const missing = items.filter(i => i.status === 'missing');
  const r = { ref, name: String(b.name || '#' + ref).slice(0, 120), at: Date.now(), finished: String(b.finished || '').slice(0, 40), picked: items.length - missing.length, lots: items.length, missing: missing.slice(0, 500) };
  if (cfg(env, 'MARK_PACKED').toLowerCase() === 'yes' && !missing.length && items.length) {
    // Only if the order on BrickLink is still exactly what was picked.
    try {
      const now = toItems(await bl(env, 'GET', `/orders/${ref}/items`));
      if (!sameLines(now, items)) r.packedError = 'The order changed on BrickLink after it was picked. Check it and set the status by hand.';
      else { await bl(env, 'PUT', `/orders/${ref}/status`, {}, { field: 'status', value: 'PACKED' }); r.packed = true }
    } catch (e) { r.packedError = e.message }
  }
  await Promise.all([
    kv(env).put('done:' + ref, String(Date.now()), { expirationTtl: KEEP_DONE_DAYS * DAY }),
    kv(env).put('result:' + ref, JSON.stringify(r), { expirationTtl: 90 * DAY, metadata: { at: r.at } }),
    kv(env).delete('items:' + ref),
  ]);
  return json({ ok: true, packed: !!r.packed, ...(r.packedError ? { warning: r.packedError } : {}) });
}

// ---------- auth ----------
async function same(a, b) {
  const ea = new TextEncoder().encode(String(a)), eb = new TextEncoder().encode(String(b));
  const ha = new Uint8Array(await crypto.subtle.digest('SHA-256', ea)), hb = new Uint8Array(await crypto.subtle.digest('SHA-256', eb));
  let d = 0; for (let i = 0; i < ha.length; i++) d |= ha[i] ^ hb[i];
  return d === 0;
}
const password = env => cfg(env, 'SCANNER_PASSWORD');
// The phone gets its own random token, made on the setup page, so the
// password never ends up in a link or browser history.
async function phoneToken(env, fresh) {
  let t = !fresh && await kv(env).get('token');
  if (!t) {
    const b = crypto.getRandomValues(new Uint8Array(32));
    t = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await kv(env).put('token', t);
  }
  return t;
}
async function bearerOk(req, env) {
  const h = req.headers.get('Authorization') || '';
  if (!h.startsWith('Bearer ')) return false;
  const t = await kv(env).get('token');
  return !!t && await same(h.slice(7), t);
}
// After too many wrong passwords or tokens from one address, wait ten minutes.
const ipOf = req => req.headers.get('CF-Connecting-IP') || 'local';
async function blocked(req, env) { return +(await kv(env).get('fail:' + ipOf(req)) || 0) >= 20 }
async function failed(req, env) {
  const k = 'fail:' + ipOf(req);
  try { await kv(env).put(k, String(+(await kv(env).get(k) || 0) + 1), { expirationTtl: 600 }) } catch (e) {}
}

// ---------- setup page ----------
const PAGE_CSS = `:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#0E1116;color:#E6E8EB;font:16px/1.45 system-ui,sans-serif}
main{max-width:520px;margin:0 auto;padding:24px 16px 48px;display:flex;flex-direction:column;gap:16px}h1{font-size:22px;margin:0}
.card{background:#171B22;border:1px solid #2A313B;border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:10px}
input{height:48px;border-radius:12px;border:1px solid #2E3640;background:#0E1116;color:inherit;padding:0 14px;font-size:16px;width:100%}
.btn{display:flex;align-items:center;justify-content:center;height:52px;border-radius:12px;border:0;font:inherit;font-weight:700;text-decoration:none;cursor:pointer;width:100%}
.pri{background:#F5C518;color:#0E1116}.sec{background:#232A33;color:#E6E8EB;border:1px solid #2E3640}.sm{font-size:13px;color:#9AA3AE}
.ok{color:#3FB950;font-weight:700}.bad{color:#F0883E;font-weight:700}ul{margin:0;padding-left:18px}code{background:#232A33;padding:1px 5px;border-radius:4px}
form{margin:0}.row{display:flex;gap:8px;align-items:center}.row>*{flex:1}`;
const page = body => html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>BrickLink · Bin scanner</title><style>${PAGE_CSS}</style></head><body><main>${body}</main></body></html>`);
const login = (msg = '') => page(`<h1>BrickLink orders</h1>
  <form class="card" method="post" action="./"><input type="password" name="password" placeholder="Scanner password" autocomplete="current-password" autofocus required>
  ${msg ? `<span class="bad">${esc(msg)}</span>` : ''}<button class="btn pri">Open</button></form>
  <span class="sm">The password you chose when setting this up (SCANNER_PASSWORD).</span>`);
async function dashboard(req, env, pw, note = '') {
  const origin = new URL(req.url).origin;
  const scanner = cfg(env, 'SCANNER_URL');
  const link = scanner.replace(/#.*$/, '') + '#connect=' + encodeURIComponent(origin) + '&token=' + encodeURIComponent(await phoneToken(env));
  let status, recent = [];
  try {
    recent = await recentResults(env, 15);
    const orders = await openOrders(env);
    status = `<span class="ok">✓ Connected to BrickLink</span><span>${orders.length} order${orders.length === 1 ? '' : 's'} to pick</span>`;
  } catch (e) { status = `<span class="bad">Not working yet</span><span>${esc(e.message)}</span>` }
  const hidden = `<input type="hidden" name="password" value="${esc(pw)}">`;
  const cards = recent.map(r => `<div class="card"><b>${esc(r.name)}</b>
    <span class="sm">${r.picked}/${r.lots} lots picked · ${esc(new Date(r.at).toLocaleString('en-US', { timeZone: 'UTC' }))} UTC${r.packed ? ' · marked PACKED' : ''}</span>
    ${r.packedError ? `<span class="bad">Not marked packed: ${esc(r.packedError)}</span>` : ''}
    ${r.missing.length ? `<span>Missing:</span><ul>${r.missing.slice(0, 50).map(i => `<li>${i.name ? esc(i.name) + ' ' : ''}<code>${esc(i.id)}</code> ${i.colorName ? esc(i.colorName) : i.color ? 'color ' + i.color : ''} × ${i.qty}</li>`).join('')}</ul>` : ''}
    <form method="post" action="./">${hidden}<input type="hidden" name="repick" value="${esc(r.ref)}"><button class="btn sec">Pick again</button></form></div>`).join('');
  return page(`<h1>BrickLink orders</h1>
   ${note ? `<div class="card"><span class="ok">${esc(note)}</span></div>` : ''}
   <div class="card">${status}</div>
   <div class="card"><b>Connect your phone</b><span class="sm">Open this page on the phone you pick with and tap the button. It opens the scanner already connected.</span>
    <a class="btn pri" href="${esc(link)}">Open the scanner</a>
    <span class="sm">Scanner: ${esc(scanner)}. The link holds a key to your orders: don't share it.</span></div>
   ${cards ? `<b>Recent picks</b>${cards}` : ''}
   <form class="card" method="post" action="./">${hidden}<input type="hidden" name="newtoken" value="1"><b>Lost a phone?</b><span class="sm">Makes a new phone link. Phones connected with the old one stop working.</span><button class="btn sec">New phone link</button></form>
   <div class="card sm">Picking orders with status <code>${esc(cfg(env, 'ORDER_STATUSES'))}</code>. Fully picked orders ${cfg(env, 'MARK_PACKED').toLowerCase() === 'yes' ? 'are set to PACKED on BrickLink' : 'stay as they are on BrickLink (set MARK_PACKED to yes to change that)'}. Change these under this worker's Settings › Variables in Cloudflare.</div>`);
}
async function setup(req, env) {
  if (!password(env)) return page(`<h1>Almost there</h1><div class="card"><span class="bad">SCANNER_PASSWORD is not set.</span><span>In Cloudflare, open this worker › Settings › Variables and Secrets, add a secret named <code>SCANNER_PASSWORD</code> with a password you make up, then reload this page.</span></div>`, 503);
  if (req.method === 'GET') return login();
  if (await blocked(req, env)) return login('Too many tries. Wait ten minutes.');
  const form = await req.formData().catch(() => null);
  const pw = form && form.get('password');
  if (!pw || !await same(pw, password(env))) { await failed(req, env); await new Promise(r => setTimeout(r, 800)); return login('Wrong password') }
  const repick = form.get('repick');
  if (repick && /^\d{1,12}$/.test(repick)) {
    await Promise.all([kv(env).delete('done:' + repick), kv(env).delete('result:' + repick)]);
    return dashboard(req, env, pw, `Order #${repick} is back on the list.`);
  }
  if (form.get('newtoken')) { await phoneToken(env, true); return dashboard(req, env, pw, 'New phone link made. Open the scanner from this page on each phone again.') }
  return dashboard(req, env, pw);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    try {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (path === '/') return await setup(req, env);
      if (path === '/lists' || path === '/results') {
        if (await blocked(req, env)) return json({ error: 'Too many wrong tokens. Wait ten minutes.' }, 429);
        if (!await bearerOk(req, env)) { await failed(req, env); return json({ error: 'token' }, 401) }
        if (path === '/lists' && req.method === 'GET') return json(await lists(env));
        if (path === '/results' && req.method === 'POST') {
          const len = +(req.headers.get('Content-Length') || 0);
          if (len > 2e6) return json({ error: 'too large' }, 413);
          let b; try { b = JSON.parse(await req.text()) } catch (e) { return json({ error: 'body is not JSON' }, 400) }
          return await results(env, b);
        }
        return json({ error: 'method' }, 405);
      }
      return json({ error: 'not found' }, 404);
    } catch (e) {
      // The message shows on the phone and on the setup page.
      return json({ error: e.message }, e instanceof BLError ? 502 : 500);
    }
  },
};
