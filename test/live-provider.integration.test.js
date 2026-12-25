import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

test('real provider moderates chat over the HTTP API', { skip:process.env.RUN_PROVIDER_TESTS !== '1', timeout:30000 }, async t => {
  assert.ok(process.env.GROQ_API_KEY, 'A configured provider key is required');
  const pool = new pg.Pool(process.env.DATABASE_URL ? { connectionString:process.env.DATABASE_URL } : {});
  const matchId = `provider-test-${randomUUID()}`, email = `provider-test-${randomUUID()}@example.invalid`;
  const reserve = createServer(); reserve.listen(0, '127.0.0.1'); await once(reserve, 'listening');
  const port = reserve.address().port; await new Promise(resolve => reserve.close(resolve));
  let child, userId;
  t.after(async () => {
    if (child && child.exitCode === null) { child.kill(); await once(child, 'exit').catch(() => {}); }
    await pool.query('DELETE FROM chat_messages WHERE match_id=$1', [matchId]);
    await pool.query('DELETE FROM matches WHERE id=$1', [matchId]);
    if (userId) await pool.query('DELETE FROM users WHERE id=$1 AND email=$2', [userId, email]);
    await pool.end();
  });
  child = spawn(process.execPath, ['server/index.js'], { env:{ ...process.env, PORT:String(port), DISABLE_SIMULATOR:'1' }, stdio:['ignore','pipe','pipe'] });
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('Test server exited before becoming ready');
    try { if ((await fetch(`${base}/api/health`)).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve,100));
  }
  assert.ok(ready, 'Test server did not start');
  const post = (path, body, token) => fetch(base + path, { method:'POST', headers:{ 'content-type':'application/json', ...(token ? { authorization:`Bearer ${token}` } : {}) }, body:JSON.stringify(body) });
  const signup = await post('/api/auth/signup', { email, password:randomUUID(), name:'Temporary provider test' });
  assert.equal(signup.status, 200);
  const session = await signup.json(); userId = session.user.id;
  await pool.query('INSERT INTO matches(id,home_team,away_team) VALUES ($1,$2,$3)', [matchId,'Test A','Test B']);
  const good = await post(`/api/matches/${matchId}/chat`, { text:'Great match, well played!' }, session.token);
  assert.equal(good.status, 201);
  const abuse = await post(`/api/matches/${matchId}/chat`, { text:'You are an idiot and should be attacked.' }, session.token);
  assert.equal(abuse.status, 422);
  const messages = await (await fetch(`${base}/api/matches/${matchId}/chat`)).json();
  assert.deepEqual(messages.messages.map(message => message.text), ['Great match, well played!']);
});
