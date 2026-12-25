import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createAuthRouter, requireRole } from '../server/auth.js';

test('signup and login hash passwords and enforce roles from stored users', { timeout: 20000 }, async t => {
  const users = [];
  const pool = { async query(sql, args) {
    if (sql.startsWith('INSERT')) {
      if (users.some(user => user.email === args[0])) throw Object.assign(new Error('duplicate'), { code: '23505' });
      const row = { id: users.length + 1, email: args[0], password_hash: args[1], name: args[2], role: 'fan' };
      users.push(row); return { rows: [row] };
    }
    if (sql.includes('WHERE email=')) return { rows: users.filter(user => user.email === args[0]) };
    if (sql.includes('WHERE id=')) return { rows: users.filter(user => String(user.id) === String(args[0])) };
    throw new Error('Unexpected query');
  } };
  const secret = 'test-only-secret-that-is-at-least-32-characters';
  const app = express(); app.use(express.json());
  app.use('/api/auth', createAuthRouter({ pool, secret }));
  app.use('/placeholder', createAuthRouter({ pool, secret: 'replace-with-a-long-random-secret' }));
  app.get('/admin', requireRole({ pool, secret, roles: ['admin'] }), (_req, res) => res.json({ ok: true }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  const rejectedPlaceholder = await post('/placeholder/login', { email: 'fan@example.com', password: 'password' });
  assert.equal(rejectedPlaceholder.status, 503);

  let response = await post('/api/auth/signup', { email: 'Fan@Example.com', password: 'safe-password', name: 'Fan', role: 'admin' });
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.equal(session.user.role, 'fan');
  assert.equal(session.user.email, 'fan@example.com');
  assert.notEqual(users[0].password_hash, 'safe-password');
  assert.equal('password_hash' in session.user, false);
  response = await post('/api/auth/signup', { email: 'fan@example.com', password: 'safe-password', name: 'Other' });
  assert.equal(response.status, 409);
  response = await post('/api/auth/login', { email: 'fan@example.com', password: 'incorrect' });
  assert.equal(response.status, 401);
  response = await post('/api/auth/login', { email: 'fan@example.com', password: 'safe-password' });
  assert.equal(response.status, 200);
  const forgedRole = jwt.sign({ sub: '1', role: 'admin' }, secret);
  response = await fetch(base + '/admin', { headers: { authorization: `Bearer ${forgedRole}` } });
  assert.equal(response.status, 403);
  response = await fetch(base + '/admin', { headers: { authorization: 'Bearer invalid' } });
  assert.equal(response.status, 401);
  for (let i = 0; i < 16; i++) assert.equal((await post('/api/auth/login', {})).status, 400);
  response = await post('/api/auth/login', {});
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get('retry-after')) > 0);
});
