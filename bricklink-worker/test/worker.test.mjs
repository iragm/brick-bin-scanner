// node test/worker.test.mjs  (Node 18+). Signatures were computed independently with Python's oauthlib.
import assert from 'node:assert';
import { signedRequest, toItems } from '../src/index.js';

const env = { BRICKLINK_CONSUMER_KEY: 'ck123', BRICKLINK_CONSUMER_SECRET: 'cs/+=456', BRICKLINK_TOKEN: 'tk789', BRICKLINK_TOKEN_SECRET: 'ts&!*000' };
const sigOf = r => decodeURIComponent(r.init.headers.Authorization.match(/oauth_signature="([^"]+)"/)[1]);

const g = await signedRequest(env, 'GET', '/orders', { direction: 'in', status: 'PAID,PENDING', filed: 'false' }, undefined, 1700000000000, 'abc123');
assert.strictEqual(sigOf(g), 'lBWOl9hqPoRV76ByQN+7wcjpg58=');
assert.strictEqual(g.url, 'https://api.bricklink.com/api/store/v1/orders?direction=in&status=PAID%2CPENDING&filed=false');
const p = await signedRequest(env, 'PUT', '/orders/9001/status', {}, { field: 'status', value: 'PACKED' }, 1700000000000, 'abc123');
assert.strictEqual(sigOf(p), 'alQxupYTbgDk+TCjaT8Z6Gjo5YE=');
assert.strictEqual(p.init.body, '{"field":"status","value":"PACKED"}');

assert.deepStrictEqual(toItems([
  [{ item: { no: '3001', type: 'PART' }, color_id: 5, quantity: 4 }, { item: { no: 'sw0001', type: 'MINIFIG' }, color_id: 0, quantity: 1 }],
  [{ item: { no: 'x', type: 'UNSORTED_LOT' }, quantity: 1 }, { item: { no: '3002', type: 'PART' }, color_id: 1, quantity: 0 }, null],
]), [{ type: 'P', id: '3001', color: 5, qty: 4 }, { type: 'M', id: 'sw0001', color: 0, qty: 1 }]);
assert.deepStrictEqual(toItems(null), []);
console.log('worker ok');
