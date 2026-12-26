import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { trustedProxyHops } from '../server/proxy-config.js';

test('trusts the closest forwarded hop only when configured or on Render', () => {
  assert.equal(trustedProxyHops({}), false);
  assert.equal(trustedProxyHops({ RENDER:'true' }), 1);
  assert.equal(trustedProxyHops({ RENDER:'true', TRUST_PROXY:'0' }), false);
  assert.equal(trustedProxyHops({ TRUST_PROXY:'1' }), 1);
  const app = express();
  app.set('trust proxy', trustedProxyHops({ RENDER:'true' }));
  const req = Object.create(app.request);
  req.connection = { remoteAddress:'10.0.0.2' };
  req.headers = { 'x-forwarded-for':'192.0.2.123, 198.51.100.1' };
  assert.equal(req.ip, '198.51.100.1');
});
