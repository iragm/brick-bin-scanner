// Smallest server the scanner can connect to. Node 18+, no packages.
//
//   TOKEN=secret node examples/server.js        (listens on :8787)
//   scanner › Data › Server › http://localhost:8787 and the token
//
// It serves the lists below and prints the results of each pick. Copy it as a
// starting point: swap LISTS for a call to your store, order system or
// inventory, and do something useful in onResults. See "Connect a server" in
// the README for the full contract.
const http = require('http');

const PORT = +process.env.PORT || 8787;
const TOKEN = process.env.TOKEN || '';

let LISTS = [
  { ref: 'demo-1', name: 'Demo order 1', items: [
    { type: 'P', id: '3001', color: 5, qty: 4 },
    { type: 'P', id: '3062b', color: 12, qty: 6 },
  ] },
  { ref: 'demo-2', name: 'Demo order 2', items: [{ type: 'P', id: '3010', color: 11, qty: 2 }] },
];

function onResults(r) {
  console.log(`${r.name}: ${r.items.filter(i => i.status === 'picked').length}/${r.items.length} picked`);
  for (const i of r.items) if (i.status === 'missing') console.log(`  missing ${i.name || i.id} ${i.colorName || 'color ' + i.color} x${i.qty}`);
  // Done with it: stop listing it, so it leaves the phone on the next refresh.
  LISTS = LISTS.filter(l => l.ref !== r.ref);
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};
const send = (res, code, body) => {
  res.writeHead(code, { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(body === undefined ? '' : JSON.stringify(body));
};

http.createServer((req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204);
  if (TOKEN && req.headers.authorization !== 'Bearer ' + TOKEN) return send(res, 401, { error: 'token' });
  const path = new URL(req.url, 'http://x').pathname.replace(/\/+$/, '');
  if (req.method === 'GET' && path === '/lists') return send(res, 200, { v: 1, lists: LISTS });
  if (req.method === 'POST' && path === '/results') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 5e6) req.destroy() });
    req.on('end', () => {
      try { onResults(JSON.parse(body)) } catch (e) { return send(res, 400, { error: 'json' }) }
      send(res, 200, { ok: true });
    });
    return;
  }
  send(res, 404, { error: 'not found' });
}).listen(PORT, () => console.log(`http://localhost:${PORT}  token: ${TOKEN || '(none)'}`));
