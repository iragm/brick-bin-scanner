// Pure logic shared by the app and the tests (node test/core.test.js).
const Core = (() => {

// ---------- colors ----------
// [LDraw code, BrickLink color ID, BrickLink name, hex]. Names and IDs are
// replaced by an imported BrickLink color list when there is one.
const COLORS = [
  [15,1,'White','F4F4F4'],[19,2,'Tan','E4CD9E'],[14,3,'Yellow','F2CD37'],[25,4,'Orange','FE8A18'],
  [4,5,'Red','C91A09'],[2,6,'Green','237841'],[1,7,'Blue','0055BF'],[6,8,'Brown','583927'],
  [7,9,'Light Gray','9BA19D'],[8,10,'Dark Gray','6D6E5C'],[0,11,'Black','1B2A34'],[47,12,'Trans-Clear','E6EEF2'],
  [40,13,'Trans-Black','635F52'],[33,14,'Trans-Dark Blue','0020A0'],[43,15,'Trans-Light Blue','AEE9EF'],
  [42,16,'Trans-Neon Green','F8F184'],[36,17,'Trans-Red','C91A09'],[38,18,'Trans-Neon Orange','FF800D'],
  [46,19,'Trans-Yellow','F5CD2F'],[34,20,'Trans-Green','84B68D'],[334,21,'Chrome Gold','BBA53D'],
  [383,22,'Chrome Silver','E0E0E0'],[13,23,'Pink','FC97AC'],[22,24,'Purple','81007B'],[12,25,'Salmon','F2705E'],
  [100,26,'Light Salmon','FEBABD'],[216,27,'Rust','B31004'],[92,28,'Nougat','D09168'],[366,29,'Earth Orange','FA9C1C'],
  [462,31,'Medium Orange','FFA70B'],[125,32,'Light Orange','F9BA61'],[18,33,'Light Yellow','FBE696'],
  [27,34,'Lime','BBE90B'],[120,35,'Light Lime','D9E4A7'],[10,36,'Bright Green','4B9F4A'],[74,37,'Medium Green','73DCA1'],
  [17,38,'Light Green','C2DAB8'],[3,39,'Dark Turquoise','008F9B'],[11,40,'Light Turquoise','55A5AF'],[118,41,'Aqua','B3D7D1'],
  [73,42,'Medium Blue','5A93DB'],[110,43,'Violet','4354A3'],[20,44,'Light Violet','C9CAE2'],[5,47,'Dark Pink','C870A0'],
  [378,48,'Sand Green','A0BCAC'],[503,49,'Very Light Gray','E6E3DA'],[37,50,'Trans-Dark Pink','DF6695'],
  [52,51,'Trans-Purple','A5A5CB'],[379,55,'Sand Blue','6074A1'],[335,58,'Sand Red','D67572'],[320,59,'Dark Red','720E0F'],
  [142,61,'Pearl Light Gold','DCBC81'],[9,62,'Light Blue','B4D2E3'],[272,63,'Dark Blue','0A3463'],[82,65,'Metallic Gold','DBAC34'],
  [135,66,'Pearl Light Gray','9CA3A8'],[80,67,'Metallic Silver','A5A9B4'],[484,68,'Dark Orange','A95500'],[28,69,'Dark Tan','958A73'],
  [26,71,'Magenta','923978'],[313,72,'Maersk Blue','3592C3'],[112,73,'Medium Violet','6874CA'],[115,76,'Medium Lime','C7D23C'],
  [148,77,'Pearl Dark Gray','575857'],[288,80,'Dark Green','184632'],[178,81,'Flat Dark Gold','B4883E'],[183,83,'Pearl White','F2F3F2'],
  [72,85,'Dark Bluish Gray','6C6E68'],[71,86,'Light Bluish Gray','A0A5A9'],[232,87,'Sky Blue','7DBFDD'],[70,88,'Reddish Brown','582A12'],
  [85,89,'Dark Purple','3F3691'],[78,90,'Light Nougat','F6D7B3'],[69,93,'Light Purple','CD6298'],[351,94,'Medium Dark Pink','F785B1'],
  [179,95,'Flat Silver','898788'],[68,96,'Very Light Orange','F3CF9B'],[89,97,'Blue-Violet','4C61DB'],[57,98,'Trans-Orange','F08F1C'],
  [151,99,'Very Light Bluish Gray','E6E3E0'],[226,103,'Bright Light Yellow','FFF03A'],[29,104,'Bright Pink','E4ADC8'],
  [212,105,'Bright Light Blue','9FC3E9'],[450,106,'Fabuland Brown','B67B50'],[45,107,'Trans-Pink','FC97AC'],
  [35,108,'Trans-Bright Green','56E646'],[23,109,'Dark Blue-Violet','2032B0'],[191,110,'Bright Light Orange','F8BB3D'],
  [297,115,'Pearl Gold','AA7F2E'],[308,120,'Dark Brown','352100'],[84,150,'Medium Nougat','AA7D55'],[323,152,'Light Aqua','ADC3C0'],
  [321,153,'Dark Azure','078BC9'],[31,154,'Lavender','E1D5ED'],[330,155,'Olive Green','9B9A5A'],[322,156,'Medium Azure','36AEBF'],
  [30,157,'Medium Lavender','AC78BA'],[326,158,'Yellowish Green','DFEEA5'],[353,220,'Coral','FF698F'],[128,225,'Dark Nougat','AD6140'],
  [402,167,'Reddish Orange','CA4C0B'],[368,236,'Neon Yellow','EBD800'],[371,241,'Medium Tan','CCA373'],
  [362,223,'Satin Trans-Light Blue','68BCC5'],[41,74,'Trans-Medium Blue','CFE2F7'],[370,240,'Medium Brown','755945'],
  [10375,251,'Trans-Black (2023)','635F52'],[431,174,'Blue Violet','A3A9FF'],[360,228,'Satin White','FCFCFC'],
  [329,159,'Glow in Dark White','D9D9D9'],[79,60,'Milky White','FFFFFF'],[21,46,'Glow In Dark Opaque','D4D5C9'],
  [365,230,'Satin Trans-Purple','8320B7'],[86,91,'Light Brown','7C503A'],[284,234,'Trans-Medium Purple','8D73B3'],
  [132,111,'Speckle Black-Silver','05131D'],[364,224,'Satin Trans-Dark Pink','CE1D9B'],[231,164,'Trans Light Orange','FCB76D'],
  [77,56,'Rose Pink','FECCCF'],[137,78,'Pearl Sand Blue','7988A1'],[39,113,'Trans-Aqua','C1DFF0'],
  [430,175,'Warm Pink','F6B7BF'],[129,102,'Glitter Trans-Purple','A5A5CB'],[189,235,'Reddish Gold','AC8247'],
  [422,169,'Sienna','915C3C'],[54,121,'Trans-Neon Yellow','DAB000'],[10366,232,'Satin Trans-Dark Blue','0020A0'],
  [114,100,'Glitter Trans-Dark Pink','DF6695'],[227,226,'Trans-Light Bright Green','C9E788'],
  [346,249,'Reddish Copper','B46A00'],[302,162,'Glitter Trans-Light Blue','68BCC5'],[134,84,'Copper','AE7A59'],
  [294,118,'Glow In Dark Trans','BDC6AD'],[117,101,'Glitter Trans-Clear','FFFFFF'],[44,114,'Trans-Light Purple','96709F'],
  [150,119,'Pearl Very Light Gray','ABADAC'],[367,233,'Satin Trans-Bright Green','84B68D'],
  [218,227,'Clikits Lavender','8E5597'],[373,54,'Sand Purple','845E84'],[423,168,'Umber','5E3F33'],
  [83,244,'Pearl Black','0A1327'],[225,172,'Warm Yellowish Orange','FFCB78'],[220,246,'Light Lilac','9195CA'],
  [300,250,'Metallic Copper','764D3B'],[187,255,'Pearl Brown','57392C'],[60,57,'Chrome Antique Brass','645A4C'],
  [61,52,'Chrome Blue','6C96BF'],[363,229,'Satin Trans-Black','583927'],[285,221,'Trans-Light Green','94E5AB'],
  [185,254,'Pearl Blue','0059A3'],[376,170,'Satin Trans-Yellow','F5CD2F'],[186,253,'Pearl Green','008E3C'],
  [510,248,'Fabuland Lime','78FC78'],[null,166,'Neon Green','D2FC43'],[424,173,'Ochre Yellow','DD9E47'],
  [81,70,'Metallic Green','899B5F'],[184,252,'Pearl Red','D60026'],[219,245,'Lilac','9391E4'],[123,231,'Dark Salmon','EE5434'],
  [63,82,'Chrome Pink','AA4D8E'],[64,122,'Chrome Black','1B2A34'],[76,117,'Speckle DBGray-Silver','6C6E68'],
  [339,163,'Glitter Trans-Neon Green','C0F500'],[75,116,'Speckle Black-Copper','05131D'],[180,161,'Dark Yellow','DD982E'],
  [null,247,'Little Robots Blue','009ECE'],[null,238,'Bionicle Gold','AB673A'],[null,239,'Bionicle Silver','737271'],
  [133,151,'Speckle Black-Gold','05131D'],[null,165,'Neon Orange','EC4612'],[509,160,'Fabuland Orange','EF9121'],
  [10015,171,'Lemon','FFF230'],[62,64,'Chrome Green','3CB371'],[176,237,'Bionicle Copper','945148'],
  [null,242,'Dark Olive Green','5D5C36'],[341,222,'Glitter Trans-Orange','F08F1C'],
];
// 256 (rubber black) and 87 (metallic dark gray) are second LDraw codes for a color.
const LDRAW_TO_BL = new Map([...COLORS.filter(c => c[0] != null).map(c => [c[0], c[1]]), [256, 11], [87, 77]]);
const BL_TO_LDRAW = new Map(COLORS.filter(c => c[0] != null).map(c => [c[1], c[0]]));
const BUILTIN_COLORS = new Map(COLORS.map(c => [c[1], { n: c[2], h: c[3] }]));

// ---------- search ----------
// "Brick 1 x 4 x 3" and the query "1x3x4" both become the token #1x3x4, so
// dimension order never matters. A three-part size also gives its pairs, so
// "1x4" finds it while you are still typing.
const DIM = /(\d+(?:\/\d+)?)\s*x\s*(\d+(?:\/\d+)?)(?:\s*x\s*(\d+(?:\/\d+)?))?/gi;
const dv = s => s.includes('/') ? s.split('/')[0] / s.split('/')[1] : +s;
const dk = d => '#' + d.slice().sort((a, b) => dv(a) - dv(b) || (a < b ? -1 : 1)).join('x');
function tokens(text, full) {
  const out = [];
  const rest = String(text).toLowerCase().replace(DIM, (m, a, b, c) => {
    const d = [a, b, c].filter(Boolean);
    out.push(dk(d));
    if (full) full.push(dk(d));
    if (d.length === 3) out.push(dk([d[0], d[1]]), dk([d[0], d[2]]), dk([d[1], d[2]]));
    return ' ';
  });
  for (const w of rest.split(/[^a-z0-9/.\-]+/)) if (w) out.push(w);
  return out;
}
// Flags: Duplo, and printed or stickered. The built-in part list has them;
// names from a BrickLink catalog file get them from the name.
const DUPLO = 1, DECOR = 2;
const nameFlags = n => (/\bduplo\b/i.test(n) ? DUPLO : 0) | (/\b(print|printed|pattern|sticker|decorated)\b/i.test(n) ? DECOR : 0);
// info: flags + 4 x how common the part is (0-15).
function indexPart(id, name, type = 'P', info = 0) {
  const sz = [], tok = tokens(name, sz);
  return { id, name, type, f: info & 3, pop: info >> 2, idl: id.toLowerCase(), tok, sz, words: tok.filter(w => w[0] !== '#').length };
}
function search(index, query, limit = 30, keep = null) {
  const qs = [], q = tokens(query, qs);
  const ql = query.trim().toLowerCase(), qw = q.filter(w => w[0] !== '#').length;
  if (!q.length) return [];
  const hits = [];
  for (const e of index) {
    let ok = true;
    for (const t of q) {
      if (t[0] === '#') { if (!e.tok.includes(t)) { ok = false; break } }
      else if (!e.idl.startsWith(t) && !e.tok.some(w => w.startsWith(t))) { ok = false; break }
    }
    if (!ok || keep && !keep(e)) continue;
    // Number matches first, then parts whose own size is the one asked for
    // (not a 1 x 4 inside 1 x 4 x 3), common parts, then the fewest extra words.
    const score = e.idl === ql ? 0 : e.idl.startsWith(ql) ? 1
      : 2 + (qs.every(t => e.sz.includes(t)) ? 0 : 0.5) + Math.max(0, e.words - qw) * 0.02 + e.name.length / 1000 - e.pop * 0.06;
    hits.push([score, e]);
  }
  hits.sort((a, b) => a[0] - b[0]);
  return hits.slice(0, limit).map(h => h[1]);
}

// ---------- names ----------
// Short enough for a tag card or a toast: "Tile 1 x 2 with Groove" -> "Tile 1x2".
const shortName = n => String(n || '').replace(/\s*\[[^\]]*\]/g, '').replace(/^Technic,?\s+(?!Brick|Plate|\s|$)/i, '').replace(/^Equipment\s+(?=\S)/, '')
  .replace(/(\d)\s*x\s*(?=\d)/gi, '$1x').replace(/ with (Bottom )?Groove\b/i, '').replace(/ Ridges Lengthwise\b/i, '').replace(/\s+/g, ' ').trim();
// Parts that look alike in a picture: their name shows under it when picking.
const lookalike = n => /^(tile|plate|technic,?\s+(axle|beam|liftarm|pin|bush|plate))\b/i.test(n || '');
// Size in studs [width, length] for the real-size check, or null when the name doesn't say.
function studSize(name) {
  const n = String(name || '');
  if (/\b(bent|l-shape|offset|curved|corner|wedged?|double)\b/i.test(n)) return null;
  let m = n.match(/^technic,?\s+axle\s+(\d+(?:\.\d+)?)/i);
  if (m) return [1, +m[1]];
  m = n.match(/^(?:technic,?\s+)?(?:beam|liftarm|plate|tile|brick)\b[^\d]*(\d+)\s*x\s*(\d+)(?![\d/.])/i);
  return m && +m[1] && +m[2] ? [Math.min(+m[1], +m[2]), Math.max(+m[1], +m[2])] : null;
}

// ---------- shelf ----------
// Where each tag is, learned from tags seen together in one camera frame.
// places: {tag: {g, x, y, t}}, in tag widths, right and down. Tags that were
// never linked by a shared frame are in different groups g and can't point to
// each other. A tag in a frame is {id, x, y, u, v}: its center, and its right
// and down edges in pixels, so distance, tilt and turning of the phone cancel out.
function shelfTag(id, q) {
  const [a, b, c, d] = q, half = (p, q, r, s) => [(p[0] - q[0] + r[0] - s[0]) / 2, (p[1] - q[1] + r[1] - s[1]) / 2];
  return { id, x: (a[0] + b[0] + c[0] + d[0]) / 4, y: (a[1] + b[1] + c[1] + d[1]) / 4, u: half(b, a, c, d), v: half(d, a, c, b) };
}
// Pixels -> tag widths, along a tag's own edges.
function inTags(u, v, dx, dy) {
  const k = u[0] * v[1] - u[1] * v[0];
  return Math.abs(k) < 1e-6 ? [0, 0] : [(dx * v[1] - dy * v[0]) / k, (dy * u[0] - dx * u[1]) / k];
}
const mid2 = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const tagOffset = (a, b) => inTags(mid2(a.u, b.u), mid2(a.v, b.v), b.x - a.x, b.y - a.y);
// Learn from one frame. st is scratch kept between frames. True when something worth saving changed.
function shelfSee(places, frame, st, t) {
  st.n = st.n || {}; st.bad = st.bad || {}; st.shift = st.shift || {};
  // A misread tag rarely repeats: three sightings before it counts.
  const tags = frame.filter(a => (st.n[a.id] = (st.n[a.id] || 0) + 1) >= 3);
  if (!tags.length) return false;
  let changed = false;
  const put = (a, g, x, y) => { places[a.id] = { g, x, y, t }; st.bad[a.id] = 0; changed = true };
  let known = tags.filter(a => places[a.id]);
  if (!known.length) { put(tags[0], 1 + Math.max(0, ...Object.values(places).map(p => p.g)), 0, 0); known = [tags[0]] }
  // Which group is this? The one being looked at a moment ago, else the best known here.
  const groups = {};
  for (const a of known) { const p = places[a.id], o = groups[p.g] || (groups[p.g] = { n: 0, t: 0 }); o.n++; o.t = Math.max(o.t, p.t) }
  const g = groups[st.g] && t - st.t < 10000 ? st.g : +Object.keys(groups).sort((a, b) => groups[b].n - groups[a].n || groups[b].t - groups[a].t)[0];
  // Every known tag says where the first tag is. The largest agreement wins, so
  // one moved bin can't drag the rest along; a tie goes to the tag confirmed last.
  const ref = tags[0];
  const says = known.filter(a => places[a.id].g === g).map(a => { const p = places[a.id], o = tagOffset(a, ref); return { x: p.x + o[0], y: p.y + o[1], t: p.t, far: Math.hypot(...o) } });
  const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) <= 1 + 0.2 * Math.max(a.far, b.far);
  let best = null;
  for (const a of says) { const w = says.filter(b => near(a, b)), k = { w, t: a.t }; if (!best || w.length > best.w.length || w.length === best.w.length && k.t > best.t) best = k }
  const ox = best.w.reduce((n, a) => n + a.x, 0) / best.w.length, oy = best.w.reduce((n, a) => n + a.y, 0) / best.w.length;
  for (const a of tags) {
    const o = tagOffset(ref, a), x = ox + o[0], y = oy + o[1], p = places[a.id];
    if (!p) { put(a, g, x, y); continue }
    if (p.g === g) {
      if (Math.hypot(p.x - x, p.y - y) <= 1 + 0.2 * Math.hypot(...o)) { p.x += (x - p.x) * 0.2; p.y += (y - p.y) * 0.2; p.t = t; st.bad[a.id] = 0 }
      else if ((st.bad[a.id] = (st.bad[a.id] || 0) + 1) >= 5) put(a, g, x, y);  // the bin was moved
      continue;
    }
    // Known from another group. One tag alone may be a moved bin, so only it
    // changes; a second with the same shift means the groups are one shelf.
    const old = p.g, sx = x - p.x, sy = y - p.y, key = old + '>' + g, was = st.shift[key];
    put(a, g, x, y);
    if (was && was.id !== a.id && Math.hypot(was.x - sx, was.y - sy) < 2) {
      for (const q of Object.values(places)) if (q.g === old) { q.g = g; q.x += sx; q.y += sy }
      delete st.shift[key];
    } else st.shift[key] = { id: a.id, x: sx, y: sy };
  }
  st.g = g; st.t = t;
  return changed;
}
// Where a tag should be in this frame's pixels, on screen or off it, worked out
// from the closest tag in view. Null when nothing in view is linked to it.
function shelfFind(places, frame, id) {
  const p = places[id]; if (!p) return null;
  let best = null;
  for (const a of frame) {
    const q = places[a.id]; if (!q || q.g !== p.g || a.id === id) continue;
    const dx = p.x - q.x, dy = p.y - q.y, d = Math.hypot(dx, dy);
    if (!best || d < best.d) best = { d, tag: a, x: a.x + dx * a.u[0] + dy * a.v[0], y: a.y + dx * a.u[1] + dy * a.v[1] };
  }
  return best;
}
// Bins in walking order: nearest next, starting at the tag `from` or at the left
// end. Groups follow one another; bins never seen come last, by number.
function shelfRoute(places, bins, from = null) {
  const left = new Set(bins.filter(b => places[b])), out = [];
  let at = places[from] || null;
  while (left.size) {
    const all = [...left].sort((a, b) => a - b), same = at ? all.filter(b => places[b].g === at.g) : [];
    let next;
    if (same.length) next = same.reduce((m, b) => dist(places[b], at) < dist(places[m], at) - 1e-9 ? b : m);
    else { const g = places[all[0]].g; next = all.filter(b => places[b].g === g).reduce((m, b) => places[b].x < places[m].x ? b : m) }
    out.push(next); left.delete(next); at = places[next];
  }
  return out.concat(bins.filter(b => !places[b]).sort((a, b) => a - b));
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// Tag number from a stored key, or -1.
const tagNo = k => /^\d{1,3}$/.test(k) && +k <= 586 ? +k : -1;
function cleanPlaces(o) {
  const out = {};
  for (const [k, p] of Object.entries(o && typeof o === 'object' ? o : {})) {
    const id = tagNo(k);
    if (id >= 0 && p && [p.g, p.x, p.y].every(Number.isFinite)) out[id] = { g: Math.round(p.g), x: p.x, y: p.y, t: Number.isFinite(p.t) ? p.t : 0 };
  }
  return out;
}

// ---------- tables ----------
function csvRows(text) {
  const sep = text.split('\n', 1)[0].includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++ } else q = false }
      else f += c;
    } else if (c === '"' && f === '' && sep === ',') q = true;
    else if (c === sep) { row.push(f); f = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = ''; if (row.some(x => x !== '')) rows.push(row); row = [];
    } else f += c;
  }
  row.push(f); if (row.some(x => x !== '')) rows.push(row);
  return rows;
}
const cp = n => n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
const ent = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (m, n) => cp(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => cp(parseInt(n, 16))).replace(/&amp;/g, '&');
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
function xmlItems(text, wrap = 'ITEM') {
  const out = [];
  const re = new RegExp(`<${wrap}>([\\s\\S]*?)</${wrap}>`, 'gi');
  let m;
  while ((m = re.exec(text))) {
    const o = {};
    m[1].replace(/<([A-Z_]+)>([\s\S]*?)<\/\1>/gi, (x, k, v) => { o[k.toUpperCase()] = ent(v.trim()) });
    out.push(o);
  }
  return out;
}

// BrickLink catalog download (tab-delimited or XML) or a parts/colors CSV.
// Returns {kind:'parts', rows:[[type,id,name]]} or {kind:'colors', rows:[[id,name,hex]]}.
function parseCatalog(text) {
  if (/<COLORNAME>/i.test(text))
    return { kind: 'colors', rows: xmlItems(text).filter(o => o.COLOR).map(o => [+o.COLOR, o.COLORNAME, (o.COLORRGB || '').replace('#', '')]) };
  if (/<ITEMNAME>/i.test(text))
    return { kind: 'parts', rows: xmlItems(text).filter(o => o.ITEMID).map(o => [o.ITEMTYPE || 'P', o.ITEMID, o.ITEMNAME]) };
  const rows = csvRows(text);
  const head = (rows.shift() || []).map(h => h.trim().toLowerCase());
  const col = re => head.findIndex(h => re.test(h));
  const cid = col(/^color ?id$/), cname = col(/^color ?name$/), rgb = col(/rgb/);
  if (cid >= 0 && cname >= 0)
    return { kind: 'colors', rows: rows.map(r => [+r[cid], r[cname], rgb >= 0 ? (r[rgb] || '').replace('#', '') : '']).filter(r => r[0] >= 0 && r[1]) };
  const num = col(/^(number|item ?no|item ?number|part ?num|part_num|part)$/), name = col(/^(name|item ?name|description)$/);
  if (num >= 0 && name >= 0)
    return { kind: 'parts', rows: rows.map(r => ['P', (r[num] || '').trim(), ent((r[name] || '').trim())]).filter(r => r[1] && r[2]) };
  throw new Error('Not a BrickLink parts or colors file');
}

// ---------- wanted lists ----------
function parseWanted(text) {
  const items = xmlItems(text).map(o => ({
    type: (o.ITEMTYPE || 'P').toUpperCase(),
    id: o.ITEMID || '',
    color: o.COLOR != null && o.COLOR !== '' ? +o.COLOR : 0,
    qty: Math.max(1, +(o.MINQTY || o.QTY || 1) || 1),
    filled: +(o.QTYFILLED || 0) || 0,
    ...(/^[NU]$/i.test(o.CONDITION || '') ? { cond: o.CONDITION.toUpperCase() } : {}),
    ...(+o.MAXPRICE > 0 ? { max: +o.MAXPRICE } : {}),
    ...(o.REMARKS ? { rem: o.REMARKS } : {}),
  })).filter(i => i.id);
  if (!items.length) throw new Error('No items found');
  return items;
}
// Fields and values from BrickLink's own format: https://www.bricklink.com/help.asp?helpID=207
function wantedXml(items) {
  return '<INVENTORY>\n' + items.map(i =>
    `<ITEM><ITEMTYPE>${esc(i.type)}</ITEMTYPE><ITEMID>${esc(i.id)}</ITEMID>` +
    (i.color ? `<COLOR>${i.color}</COLOR>` : '') + (i.max > 0 ? `<MAXPRICE>${i.max}</MAXPRICE>` : '') +
    `<MINQTY>${i.qty}</MINQTY>` + (i.filled != null ? `<QTYFILLED>${i.filled}</QTYFILLED>` : '') + (i.cond ? `<CONDITION>${i.cond}</CONDITION>` : '') +
    (i.rem ? `<REMARKS>${esc(i.rem)}</REMARKS>` : '') + `<NOTIFY>N</NOTIFY></ITEM>`).join('\n') + '\n</INVENTORY>\n';
}
// Same part, color and condition added together.
function mergeItems(items) {
  const m = new Map();
  for (const i of items) {
    const k = i.type + '|' + i.id + '|' + i.color + '|' + (i.cond || '');
    const o = m.get(k);
    if (!o) { m.set(k, { ...i }); continue }
    o.qty += i.qty;
    if (i.filled) o.filled = (o.filled || 0) + i.filled;
    if (i.rem && i.rem !== o.rem) o.rem = o.rem ? o.rem + '; ' + i.rem : i.rem;
    if (i.max && !o.max) o.max = i.max;
  }
  return [...m.values()];
}
// How many are still wanted: the list's quantity less what it says you have.
const wanted = i => Math.max(0, i.qty - (i.filled || 0));
// LEGO's Pick a Brick upload: elementId,quantity, up to 200 different pieces a
// file. An element is one part in one color, so parts LEGO has no number for
// are left out and counted.
const PAB_MAX = 200;
function pabCsv(items, elements) {
  const m = new Map(), left = [];
  for (const i of items) {
    const row = i.type === 'P' && i.color && elements[i.id];
    let el = 0;
    if (row) for (let k = 0; k < row.length; k += 2) if (row[k] === i.color) { el = row[k + 1]; break }
    if (el) m.set(el, (m.get(el) || 0) + i.qty); else left.push(i);
  }
  const rows = [...m], files = [];
  for (let k = 0; k < rows.length; k += PAB_MAX) files.push('elementId,quantity\n' + rows.slice(k, k + PAB_MAX).map(r => r.join(',')).join('\n') + '\n');
  return { files, left };
}

// ---------- Studio .io (zip, password soho0909, LDraw model inside) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })();
const crcb = (c, b) => (CRC[(c ^ b) & 255] ^ (c >>> 8)) >>> 0;
function zipDecrypt(data, password) {
  let k0 = 305419896, k1 = 591751049, k2 = 878082192;
  const up = b => {
    k0 = crcb(k0, b);
    k1 = (Math.imul((k1 + (k0 & 255)) >>> 0, 134775813) + 1) >>> 0;
    k2 = crcb(k2, k1 >>> 24);
  };
  for (const ch of password) up(ch.charCodeAt(0));
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const t = (k2 | 2) & 0xffff;
    const b = data[i] ^ ((Math.imul(t, t ^ 1) >>> 8) & 255);
    out[i] = b; up(b);
  }
  return out.subarray(12);
}
async function inflate(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function unzip(buf, password) {
  const u = new Uint8Array(buf), v = new DataView(buf);
  let e = u.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a zip file');
  const n = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const files = {};
  for (let i = 0; i < n; i++) {
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    files[name] = async () => {
      const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      let d = u.subarray(start, start + size);
      if (flags & 1) d = zipDecrypt(d, password);
      if (method === 8) d = await inflate(d);
      else if (method !== 0) throw new Error('Unsupported zip method ' + method);
      return d;
    };
  }
  return files;
}
// Count every part in an LDraw file, following submodels. Color 16 inherits.
function parseLdraw(text) {
  const files = {}; let cur = null, first = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const f = line.match(/^0\s+FILE\s+(.+)$/i);
    if (f) { cur = f[1].trim().toLowerCase(); files[cur] = []; if (!first) first = cur; continue }
    if (!cur) { cur = first = '__main'; files[cur] = [] }
    const t = line.split(/\s+/);
    if (t[0] === '1' && t.length >= 15) files[cur].push([+t[1], t.slice(14).join(' ').toLowerCase()]);
  }
  const counts = new Map(), unmapped = new Set();
  const walk = (name, color, depth) => {
    if (depth > 20) return;
    for (const [c0, ref] of files[name] || []) {
      const c = c0 === 16 ? color : c0;
      // A .dat inside the file is a custom part, not a submodel: its lines are only its shape.
      if (files[ref] && !/\.dat$/.test(ref)) { walk(ref, c, depth + 1); continue }
      const id = ref.replace(/\.dat$/, '').replace(/^.*[\\/]/, '');
      const bl = LDRAW_TO_BL.get(c);
      if (bl == null) unmapped.add(c);
      const k = id + '|' + (bl ?? 'L' + c);
      const o = counts.get(k);
      if (o) o.qty++; else counts.set(k, { type: 'P', id, color: bl ?? 0, ldraw: bl == null ? c : undefined, qty: 1 });
    }
  };
  walk(first, 16, 0);
  return { items: [...counts.values()], unmapped: [...unmapped] };
}
async function parseIo(buf) {
  const files = await unzip(buf, 'soho0909');
  const names = Object.keys(files);
  const pick = names.find(n => /(^|\/)model\.ldr$/i.test(n)) || names.find(n => /\.(ldr|mpd)$/i.test(n));
  if (!pick) throw new Error('No model in this .io file');
  return parseLdraw(new TextDecoder().decode(await files[pick]()));
}

// ---------- links between devices ----------
async function pack(obj) {
  const s = new Blob([JSON.stringify(obj)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const b = new Uint8Array(await new Response(s).arrayBuffer());
  let bin = ''; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function unpack(str) {
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const b = Uint8Array.from(bin, c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(await inflate(b)));
}

// ---------- label PDF ----------
// tags: hex strings (8x8 modules, row-major, 1 = white). ids: tag numbers.
function labelPdf(ids, tags, sizeMm, paper = 'letter') {
  const PT = 72 / 25.4;
  const [PW, PH] = paper === 'a4' ? [210, 297] : [215.9, 279.4];
  // q: white quiet zone, one module wide. The number sits in the lower one,
  // half a module below the tag, so it stays close without touching the code.
  const M = 10, q = sizeMm / 8, textH = Math.max(3.5, sizeMm * 0.14), gap = 3, cap = textH * 0.72;
  const below = Math.max(q, q / 2 + cap + 1);
  const cw = sizeMm + 2 * q, ch = q + sizeMm + below;
  const cols = Math.max(1, Math.floor((PW - 2 * M + gap) / (cw + gap)));
  const rows = Math.max(1, Math.floor((PH - 2 * M + gap) / (ch + gap)));
  const per = cols * rows, pages = [];
  const x0 = (PW - (cols * cw + (cols - 1) * gap)) / 2;
  const f = n => (Math.round(n * PT * 100) / 100).toString();
  for (let s = 0; s < ids.length; s += per) {
    let c = '';
    ids.slice(s, s + per).forEach((id, k) => {
      const cx = x0 + (k % cols) * (cw + gap), top = PH - M - Math.floor(k / cols) * (ch + gap);
      c += `q 0.75 G 0.3 w [2 2] 0 d ${f(cx)} ${f(top - ch)} ${f(cw)} ${f(ch)} re S Q\n`;
      const tx = cx + q, ty = top - q - sizeMm, mod = sizeMm / 8, bits = BigInt('0x' + tags[id]).toString(2).padStart(64, '0');
      c += `0 g ${f(tx)} ${f(ty)} ${f(sizeMm)} ${f(sizeMm)} re f 1 g\n`;
      for (let r = 0; r < 8; r++) for (let x = 0; x < 8; x++) if (bits[r * 8 + x] === '1') {
        let e = x; while (e < 8 && bits[r * 8 + e] === '1') e++;
        c += `${f(tx + x * mod)} ${f(ty + sizeMm - (r + 1) * mod)} ${f((e - x) * mod)} ${f(mod * 1.004)} re f\n`; x = e - 1;
      }
      const fs = textH * PT, label = String(id), w = label.length * fs * 0.556;
      c += `0 g BT /F1 ${fs.toFixed(1)} Tf ${(cx * PT + (cw * PT - w) / 2).toFixed(2)} ${f(ty - q / 2 - cap)} Td (${label}) Tj ET\n`;
    });
    pages.push(c);
  }
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const kids = [];
  for (const c of pages) {
    objs.push(`<< /Length ${c.length} >>\nstream\n${c}endstream`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(PW)} ${f(PH)}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objs.length} 0 R >>`);
    kids.push(`${objs.length} 0 R`);
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n', xref = [];
  objs.forEach((o, i) => { xref.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n` });
  const xs = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + xref.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xs}\n%%EOF\n`;
  return { pdf: out, pages: pages.length, perPage: per };
}

// "5, 12-14" -> [5,12,13,14]
function parseIds(s, max = 586) {
  const out = [];
  for (const part of String(s).split(/[,\s]+/)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) continue;
    const a = +m[1], b = m[2] != null ? +m[2] : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b) && out.length < 1000; i++) if (i <= max) out.push(i);
  }
  return out;
}

// ---------- cleaning ----------
// Everything that comes from outside (files, links, servers, backups) goes
// through these before it is stored or drawn, so ids are short strings and
// numbers are numbers.
const ITEM_TYPES = /^[PMSGBCIO]$/;
const int = (v, min, max, d) => { const n = Math.round(+v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d };
function cleanItem(i) {
  if (!i || typeof i !== 'object') return null;
  const t = String(i.type || 'P').toUpperCase();
  const id = String(i.id ?? '').trim().slice(0, 60);
  if (!id) return null;
  const o = { type: ITEM_TYPES.test(t) ? t : 'P', id, color: int(i.color, 0, 99999, 0), qty: int(i.qty, 1, 99999, 1) };
  const c = String(i.cond || '').toUpperCase();
  if (c === 'N' || c === 'U') o.cond = c;
  const had = int(i.filled, 0, 99999, 0), max = +i.max, rem = typeof i.rem === 'string' ? i.rem.trim().slice(0, 255) : '';
  if (had) o.filled = had;
  if (max > 0 && Number.isFinite(max)) o.max = max;
  if (rem) o.rem = rem;
  return o;
}
const cleanItems = items => (Array.isArray(items) ? items : []).map(cleanItem).filter(Boolean);
const hex6 = h => /^[0-9a-f]{6}$/i.test(String(h || '').replace('#', '')) ? String(h).replace('#', '') : '';
const safeImg = u => typeof u === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u) ? u : '';
// A bin: {id, name, parts:[{t, id, c:'all'|[colors]}], img, at}. The first part is the one a far tag shows.
function cleanBins(bins) {
  const out = {};
  for (const [k, b] of Object.entries(bins && typeof bins === 'object' ? bins : {})) {
    const tag = tagNo(k);
    if (tag < 0 || !b || typeof b !== 'object') continue;
    const parts = (Array.isArray(b.parts) ? b.parts : []).map(p => {
      const it = cleanItem({ type: p && p.t, id: p && p.id });
      if (!it) return null;
      const c = p.c === 'all' ? 'all' : (Array.isArray(p.c) ? p.c : []).map(x => int(x, 0, 99999, 0));
      return c === 'all' || c.length ? { t: it.type, id: it.id, c } : null;
    }).filter(Boolean);
    const o = { id: tag, parts, at: int(b.at, 0, 1e15, 0) };
    const name = String(b.name ?? '').trim().slice(0, 60);
    if (name) o.name = name;
    if (safeImg(b.img)) o.img = b.img;
    out[tag] = o;
  }
  return out;
}

// ---------- server (README: "Your own server") ----------
const API_VERSION = 1;
// Base URL plus path. https only, except on this computer for testing.
function apiUrl(base, path) {
  const b = String(base || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[^/]/i.test(b) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(b)) throw new Error('Needs https://');
  return b + path;
}
// GET /lists reply -> [{ref, name, items}]. Bad entries are skipped, not fatal.
function parseRemote(o) {
  const arr = Array.isArray(o) ? o : o && Array.isArray(o.lists) ? o.lists : null;
  if (!arr) throw new Error('No lists in reply');
  const out = [], seen = new Set();
  for (const l of arr) {
    if (!l || l.ref == null || String(l.ref).trim() === '') continue;
    const ref = String(l.ref).trim().slice(0, 200);
    if (seen.has(ref)) continue;
    const items = mergeItems(cleanItems(l.items));
    if (!items.length) continue;
    seen.add(ref);
    out.push({ ref, name: String(l.name || ref).trim().slice(0, 120) || ref, items });
  }
  return out;
}
// POST /results body for source list k of a finished pick. names(item) gives {name, colorName}.
function resultsBody(session, k, names = () => ({})) {
  const src = session.src[k];
  return {
    v: API_VERSION, ref: src.ref, name: src.name,
    started: new Date(session.at).toISOString(), finished: new Date(session.done || Date.now()).toISOString(),
    // Some found: one line for those and one for the rest.
    items: session.items.filter(it => it.src === k).flatMap(it => (it.st !== 'picked' && it.got ? [['picked', it.got], ['missing', it.qty - it.got]] : [[it.st === 'picked' ? 'picked' : 'missing', it.qty]])
      .map(([status, qty]) => ({ type: it.type, id: it.id, color: it.color, qty,
        ...(it.cond ? { cond: it.cond } : {}), status, bin: it.bin ?? null, ...names(it) }))),
  };
}
// #connect=<url>&token=<token> from a server's setup link.
function parseConnect(hash) {
  const m = String(hash || '').match(/^#connect=([^&]+)(?:&token=([^&]*))?/);
  if (!m) return null;
  let endpoint, token;
  try { endpoint = decodeURIComponent(m[1]); token = m[2] ? decodeURIComponent(m[2]) : '' } catch (e) { throw new Error('Setup link is damaged') }
  apiUrl(endpoint, '');
  return { endpoint: endpoint.trim().replace(/\/+$/, ''), token };
}

return { COLORS, LDRAW_TO_BL, BL_TO_LDRAW, BUILTIN_COLORS, DUPLO, DECOR, nameFlags, tokens, indexPart, search, csvRows, parseCatalog, parseWanted, wantedXml,
  mergeItems, wanted, pabCsv, PAB_MAX, shortName, lookalike, studSize, shelfTag, shelfSee, shelfFind, shelfRoute, cleanPlaces, zipDecrypt, unzip, parseLdraw, parseIo, pack, unpack, labelPdf, parseIds, esc,
  API_VERSION, apiUrl, parseRemote, resultsBody, parseConnect, cleanItem, cleanItems, cleanBins, hex6, safeImg };
})();
if (typeof module !== 'undefined') module.exports = Core;
