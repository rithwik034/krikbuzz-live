import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { WebSocket } from 'ws';
import { scoreCompletedOver } from '../server/predictions.js';

test('real PostgreSQL: signup, prediction, leaderboard, chat safety and replay', { skip: process.env.RUN_POSTGRES_TESTS !== '1', timeout: 30000 }, async t => {
  const pool = new pg.Pool(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {});
  const matchId = `test-${randomUUID()}`;
  const email = `test-${randomUUID()}@example.invalid`;
  const password = randomUUID();
  let userId, child;
  const reserve = createServer();
  reserve.listen(0, '127.0.0.1'); await once(reserve, 'listening');
  const port = reserve.address().port;
  await new Promise(resolve => reserve.close(resolve));
  t.after(async () => {
    if (child && child.exitCode === null) { child.kill(); await once(child, 'exit').catch(() => {}); }
    if (userId) await pool.query('DELETE FROM predictions WHERE match_id=$1 AND user_id=$2', [matchId, userId]);
    await pool.query('DELETE FROM balls WHERE match_id=$1', [matchId]);
    await pool.query('DELETE FROM matches WHERE id=$1', [matchId]);
    if (userId) await pool.query('DELETE FROM users WHERE id=$1 AND email=$2', [userId, email]);
    await pool.end();
  });
  child = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(port), GROQ_API_KEY: '', DISABLE_SIMULATOR: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 50; i++) {
    if (child.exitCode !== null) throw new Error('Test server exited before becoming ready');
    try { if ((await fetch(`${base}/api/health`)).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(ready, true, 'Test server did not start');
  const post = (path, body, token) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  let response = await post('/api/auth/signup', { email, password, name: 'Temporary integration test' });
  assert.equal(response.status, 200);
  const session = await response.json(); userId = session.user.id;
  response = await post('/api/auth/login', { email, password }); assert.equal(response.status, 200);
  await pool.query('INSERT INTO matches(id,home_team,away_team) VALUES ($1,$2,$3)', [matchId, 'Test A', 'Test B']);
  response = await post(`/api/matches/${matchId}/predictions`, { innings: 1, over: 1, bucket: '6-10' }, session.token); assert.equal(response.status, 201);
  response = await post(`/api/matches/${matchId}/predictions`, { innings: 1, over: 1, bucket: '0-5' }, session.token); assert.equal(response.status, 409);
  for (let seq = 1; seq <= 6; seq++) await pool.query('INSERT INTO balls(match_id,seq,innings,runs,wicket,legal) VALUES ($1,$2,1,1,false,true)', [matchId, seq]);
  await scoreCompletedOver(pool, matchId, 1, 1, '6-10');
  const simultaneous = await Promise.all([post(`/api/matches/${matchId}/predictions`, { innings: 1, over: 2, bucket: '0-5' }, session.token), post(`/api/matches/${matchId}/predictions`, { innings: 1, over: 2, bucket: '0-5' }, session.token)]);
  assert.deepEqual(simultaneous.map(item => item.status).sort(), [201, 409]);
  const leaderboard = await (await fetch(`${base}/api/matches/${matchId}/leaderboard`)).json();
  assert.equal(leaderboard.leaderboard[0].points, 10);
  response = await post(`/api/matches/${matchId}/chat`, { text: 'Hello' }, session.token); assert.equal(response.status, 503);
  const answer = await (await post(`/api/matches/${matchId}/ask`, { question: 'Who is the top scorer?' })).json();
  assert.match(answer.answer, /cannot answer/i);
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=${matchId}&since=3`);
  t.after(() => socket.terminate());
  const received = [];
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Replay timed out')), 5000);
    socket.on('message', data => { const value = JSON.parse(data); if (value.type === 'ball') received.push(value.seq); if (received.length === 3) { clearTimeout(timer); resolve(); } });
    socket.on('error', error => { clearTimeout(timer); reject(error); });
  });
  assert.deepEqual(received, [4, 5, 6]);
});
