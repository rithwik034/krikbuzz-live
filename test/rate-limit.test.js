import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rateLimit } from '../server/rate-limit.js';

test('limits per IP and globally with a retry indication', () => {
  const middleware = rateLimit({ limit: 2, globalLimit: 3, windowMs: 1000 });
  function request(ip) {
    let status = 200, headers = {}, passed = false;
    const res = { set(k, v) { headers[k] = v; return this; }, status(n) { status = n; return this; }, json() { return this; } };
    middleware({ ip, socket:{} }, res, () => { passed = true; });
    return { status, headers, passed };
  }
  assert.equal(request('a').passed, true);
  assert.equal(request('a').passed, true);
  assert.equal(request('a').status, 429);
  assert.equal(request('b').passed, true);
  const denied = request('c');
  assert.equal(denied.status, 429);
  assert.ok(Number(denied.headers['Retry-After']) > 0);
});
