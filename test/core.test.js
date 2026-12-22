// node test/core.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/core.js');
(async () => {
  // dimension order never matters
  const idx = [C.indexPart('3622', 'Brick 1 x 3'), C.indexPart('3010', 'Brick 1 x 4'),
    C.indexPart('49311', 'Brick 1 x 4 x 3'), C.indexPart('3754', 'Brick 1 x 6 x 5'), C.indexPart('3001', 'Brick 2 x 4'),
    C.indexPart('3062b', 'Brick, Round 1 x 1 Open Stud'), C.indexPart('33909', 'Tile, Modified 2 x 2 x 2/3')];
  const ids = q => C.search(idx, q).map(e => e.id);
  assert.deepStrictEqual(ids('1x4x3'), ['49311']);
  assert.deepStrictEqual(ids('1x3x4'), ['49311']);
  assert.deepStrictEqual(ids('3 x 4 x 1 brick'), ['49311']);
  assert.ok(ids('4x1').includes('3010') && ids('4x1').includes('49311'));
  assert.deepStrictEqual(ids('2/3x2x2'), ['33909']);
  assert.deepStrictEqual(ids('round 1x1'), ['3062b']);
  assert.deepStrictEqual(ids('3001'), ['3001']);
  assert.deepStrictEqual(ids('brick 4x2'), ['3001']);
  // the same size either way round; own size, then common parts first; flags hide
  const idx2 = [C.indexPart('3023', 'Plate 1 x 2', 'P', 13 * 4), C.indexPart('4175', 'Plate Special 1 x 2 with Ladder', 'P', 6 * 4),
    C.indexPart('3023pb09', "Plate 1 x 2 with 'AMG' Print", 'P', 2), C.indexPart('3794', 'Plate 1 x 2 Jumper', 'P', 1 * 4),
    C.indexPart('4066', 'Duplo Brick 1 x 2 x 2', 'P', 1), C.indexPart('3245c', 'Brick 1 x 2 x 2 with Inside Stud Holder', 'P', 10 * 4),
    C.indexPart('772', 'Brick 1 x 2 x 2 without Bottom Tube', 'P', 4)];
  const ids2 = (q, keep) => C.search(idx2, q, 30, keep).map(e => e.id);
  assert.deepStrictEqual(ids2('1x2 plate'), ids2('2x1 plate'));
  assert.deepStrictEqual(ids2('2 x 1 plate').slice(0, 2), ['3023', '4175']);
  assert.deepStrictEqual(ids2('2x2x1 brick')[0], '3245c');
  const plain = e => !(e.f & (C.DUPLO | C.DECOR));
  assert.ok(!ids2('plate 1x2', plain).includes('3023pb09') && !ids2('1x2x2', plain).includes('4066'));
  assert.ok(ids2('1x2x2').includes('4066'));
  assert.strictEqual(C.nameFlags('Duplo Brick 2 x 2'), C.DUPLO);
  assert.strictEqual(C.nameFlags('Tile 1 x 1 with Coin Print'), C.DECOR);
  assert.strictEqual(C.nameFlags('Brick 2 x 4'), 0);

  // wanted list XML
  const xml = `<INVENTORY><ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>3001</ITEMID><COLOR>5</COLOR><MINQTY>4</MINQTY></ITEM>
  <ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>3062b</ITEMID><COLOR>12</COLOR><MINQTY>6</MINQTY><QTYFILLED>1</QTYFILLED></ITEM></INVENTORY>`;
  const w = C.parseWanted(xml);
  assert.deepStrictEqual(w[0], { type: 'P', id: '3001', color: 5, qty: 4, filled: 0 });
  assert.strictEqual(w[1].filled, 1);
  assert.deepStrictEqual(C.parseWanted(C.wantedXml(w)), w);

  // what the list already has, price limits and remarks survive the round trip
  const w2 = C.mergeItems(C.cleanItems(C.parseWanted('<INVENTORY><ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>3001</ITEMID><COLOR>5</COLOR><MAXPRICE>0.25</MAXPRICE><MINQTY>4</MINQTY><QTYFILLED>3</QTYFILLED><CONDITION>U</CONDITION><REMARKS>roof &amp; &#x41;</REMARKS></ITEM><ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>3002</ITEMID><MAXPRICE>-1.0000</MAXPRICE><MINQTY>1</MINQTY><CONDITION>X</CONDITION></ITEM></INVENTORY>')));
  assert.deepStrictEqual(w2, [{ type: 'P', id: '3001', color: 5, qty: 4, cond: 'U', filled: 3, max: 0.25, rem: 'roof & A' }, { type: 'P', id: '3002', color: 0, qty: 1 }]);
  assert.deepStrictEqual(w2.map(C.wanted), [1, 1]);
  assert.strictEqual(C.wantedXml([w2[0]]), '<INVENTORY>\n<ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>3001</ITEMID><COLOR>5</COLOR><MAXPRICE>0.25</MAXPRICE><MINQTY>4</MINQTY><QTYFILLED>3</QTYFILLED><CONDITION>U</CONDITION><REMARKS>roof &amp; A</REMARKS><NOTIFY>N</NOTIFY></ITEM>\n</INVENTORY>\n');

  // Pick a Brick upload: LEGO element numbers, 200 a file, the rest reported
  const el = { 3001: [5, 300121, 11, 300126] };
  const pab = C.pabCsv([{ type: 'P', id: '3001', color: 5, qty: 2, cond: 'N' }, { type: 'P', id: '3001', color: 5, qty: 3 }, { type: 'P', id: '3001', color: 0, qty: 1 }, { type: 'M', id: '3001', color: 5, qty: 1 }], el);
  assert.deepStrictEqual(pab.files, ['elementId,quantity\n300121,5\n']);
  assert.strictEqual(pab.left.length, 2);
  const many = {}; for (let i = 0; i < 401; i++) many['x' + i] = [1, 1000 + i];
  assert.deepStrictEqual(C.pabCsv(Object.keys(many).map(id => ({ type: 'P', id, color: 1, qty: 1 })), many).files.map(t => t.trim().split('\n').length - 1), [200, 200, 1]);

  // names on cards
  assert.strictEqual(C.shortName('Tile 1 x 2 with Groove'), 'Tile 1x2');
  assert.strictEqual(C.shortName('Technic Axle 3'), 'Axle 3');
  assert.strictEqual(C.shortName('Technic Brick 1 x 2 [1 Pin Hole]'), 'Technic Brick 1x2');
  assert.ok(C.lookalike('Tile 1 x 2') && C.lookalike('Technic, Axle  3L') && !C.lookalike('Technic Axle Pin') && !C.lookalike('Brick 2 x 4'));

  // the data that ships with the app
  const gz = f => JSON.parse(require('zlib').gunzipSync(fs.readFileSync(path.join(__dirname, '..', f))));
  const parts = gz('parts.json.gz'), els = gz('elements.json.gz'), common = JSON.parse(fs.readFileSync(path.join(__dirname, '../common.json')));
  const known = new Set(parts.p.map(r => r[0]));
  assert.strictEqual(parts.a['3069b'], '3069');
  assert.ok(Object.keys(parts.a).every(k => !known.has(k)));
  const all = Object.values(common).flat();
  assert.deepStrictEqual(Object.values(common).map(l => l.length), [300, 300, 300]);
  assert.ok(new Set(all).size === 900 && all.every(id => known.has(id)));
  assert.ok(els['3001'].includes(300121));

  // catalog files
  const tsv = 'Category ID\tCategory Name\tNumber\tName\tWeight (in Grams)\n5\tBrick\t3001\tBrick 2 x 4\t2.32\n';
  assert.deepStrictEqual(C.parseCatalog(tsv), { kind: 'parts', rows: [['P', '3001', 'Brick 2 x 4']] });
  const col = 'Color ID\tColor Name\tRGB\tType\n5\tRed\tC91A09\tSolid\n';
  assert.deepStrictEqual(C.parseCatalog(col), { kind: 'colors', rows: [[5, 'Red', 'C91A09']] });
  const cx = '<CATALOG><ITEM><COLOR>11</COLOR><COLORNAME>Black</COLORNAME><COLORRGB>212121</COLORRGB></ITEM></CATALOG>';
  assert.deepStrictEqual(C.parseCatalog(cx).rows, [[11, 'Black', '212121']]);
  const csv = 'part_num,name,part_cat_id\n3001,"Brick 2 x 4",11\n';
  assert.deepStrictEqual(C.parseCatalog(csv).rows, [['P', '3001', 'Brick 2 x 4']]);

  // LDraw with a submodel and inherited color
  const ld = ['0 FILE main.ldr', '1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat', '1 15 0 0 0 1 0 0 0 1 0 0 0 1 sub.ldr',
    '1 15 0 0 0 1 0 0 0 1 0 0 0 1 sub.ldr', '0 FILE sub.ldr', '1 16 0 0 0 1 0 0 0 1 0 0 0 1 3023.dat',
    '1 9999 0 0 0 1 0 0 0 1 0 0 0 1 3024.dat'].join('\n');
  // a custom part inside the file counts as one part
  assert.deepStrictEqual(C.parseLdraw('0 FILE m.ldr\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 my.dat\n0 FILE my.dat\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 stud.dat').items.map(i => i.id), ['my']);
  const r = C.parseLdraw(ld);
  const find = (id) => r.items.find(i => i.id === id);
  assert.deepStrictEqual([find('3001').color, find('3001').qty], [5, 1]);
  assert.deepStrictEqual([find('3023').color, find('3023').qty], [1, 2]);
  assert.deepStrictEqual(r.unmapped, [9999]);

  // encrypted .io made with Info-ZIP
  const tmp = fs.mkdtempSync('/tmp/io-');
  fs.writeFileSync(path.join(tmp, 'model.ldr'), ld);
  require('child_process').execSync(`cd ${tmp} && zip -q -P soho0909 test.io model.ldr`);
  const buf = fs.readFileSync(path.join(tmp, 'test.io'));
  const io = await C.parseIo(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
  assert.strictEqual(io.items.find(i => i.id === '3023').qty, 2);

  // phone link round trip
  const big = { n: 'Pirate ship', i: w.map(x => [x.type, x.id, x.color, x.qty]) };
  assert.deepStrictEqual(await C.unpack(await C.pack(big)), big);

  // labels
  const tags = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/tags36h11.json')));
  assert.strictEqual(tags.length, 587);
  const p = C.labelPdf(C.parseIds('0-25'), tags, 50);
  assert.ok(p.pdf.startsWith('%PDF') && p.pages >= 2, p.perPage);
  assert.deepStrictEqual(C.parseIds('5, 12-14'), [5, 12, 13, 14]);
  fs.writeFileSync('/tmp/labels50.pdf', p.pdf);
  fs.writeFileSync('/tmp/labels40.pdf', C.labelPdf(C.parseIds('27-60'), tags, 40).pdf);
  // labels: no scale bar, number close under the tag
  assert.ok(!p.pdf.includes('100 mm'));
  // bins keep a name
  assert.deepStrictEqual(C.cleanBins({ 31: { name: ' Pirates ', parts: [{ t: 'P', id: '3001', c: 'all' }] }, 32: { name: 5, parts: [] } })[31].name, 'Pirates');
  assert.strictEqual(C.cleanBins({ 32: { name: '', parts: [] } })[32].name, undefined);
  // server contract
  assert.strictEqual(C.apiUrl('https://x.example/api/', '/lists'), 'https://x.example/api/lists');
  assert.strictEqual(C.apiUrl('http://localhost:8787', '/lists'), 'http://localhost:8787/lists');
  assert.throws(() => C.apiUrl('http://x.example', '/lists'));
  assert.throws(() => C.apiUrl('', '/lists'));
  const rl = C.parseRemote({ v: 1, lists: [
    { ref: 'order-1', name: 'Order 1', items: [{ type: 'P', id: '3001', color: 5, qty: 2 }, { id: '3001', color: 5, qty: 1 }, { id: '' }] },
    { ref: 'order-1', name: 'dup', items: [{ id: '1' }] },
    { name: 'no ref', items: [{ id: '1' }] },
    { ref: 7, items: [{ type: 'part', id: ' 3062b ', color: '12', qty: '0' }] },
    { ref: 'empty', items: [] },
  ] });
  assert.deepStrictEqual(rl, [
    { ref: 'order-1', name: 'Order 1', items: [{ type: 'P', id: '3001', color: 5, qty: 3 }] },
    { ref: '7', name: '7', items: [{ type: 'P', id: '3062b', color: 12, qty: 1 }] },
  ]);
  assert.deepStrictEqual(C.parseRemote([]), []);
  assert.throws(() => C.parseRemote({ error: 'x' }));
  const sess = { at: 0, done: 60000, src: [{ ref: 'a', name: 'A' }, { ref: null, name: 'file' }], items: [
    { src: 0, type: 'P', id: '3001', color: 5, qty: 2, st: 'picked', bin: 30 },
    { src: 0, type: 'P', id: '3002', color: 0, qty: 1, st: 'missing', bin: null },
    { src: 1, type: 'P', id: '9', color: 0, qty: 1, st: 'picked', bin: 31 }] };
  assert.deepStrictEqual(C.resultsBody(sess, 0), { v: 1, ref: 'a', name: 'A', started: '1970-01-01T00:00:00.000Z', finished: '1970-01-01T00:01:00.000Z',
    items: [{ type: 'P', id: '3001', color: 5, qty: 2, status: 'picked', bin: 30 }, { type: 'P', id: '3002', color: 0, qty: 1, status: 'missing', bin: null }] });
  assert.deepStrictEqual(C.parseConnect('#connect=' + encodeURIComponent('https://w.example/') + '&token=a%20b'), { endpoint: 'https://w.example', token: 'a b' });
  assert.strictEqual(C.parseConnect('#import=abc'), null);
  assert.throws(() => C.parseConnect('#connect=' + encodeURIComponent('http://evil.example')));

  console.log('core ok', p.perPage, 'per page at 50 mm');
})().catch(e => { console.error(e); process.exit(1) });
