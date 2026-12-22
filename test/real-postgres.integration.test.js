import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { WebSocket } from 'ws';
import { scoreCompletedOver } from '../server/predictions.js';

test('real PostgreSQL: signup, prediction, leaderboard, chat safety and replay', { skip: process.env.RUN_POSTGRES_TESTS !== '1', timeout: 30000 }, async t => {
  const pool = new pg.Pool(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {});
  const matchId = `test-${randomUUID()}`;
  const email = `test-${randomUUID()}@example.invalid`;
  const adminEmail = `admin-test-${randomUUID()}@example.invalid`;
  const password = randomUUID();
  let userId, child;
  const reserve = createServer();
  reserve.listen(0, '127.0.0.1'); await once(reserve, 'listening');
  const port = reserve.address().port;
  await new Promise(resolve => reserve.close(resolve));
  t.after(async () => {
    if (child && child.exitCode === null) { child.kill(); await once(child, 'exit').catch(() => {}); }
    if (userId) await pool.query('DELETE FROM predictions WHERE match_id=$1 AND user_id=$2', [matchId, userId]);
    await pool.query('DELETE FROM chat_messages WHERE match_id=$1', [matchId]);
    await pool.query('DELETE FROM ball_commentary WHERE match_id=$1', [matchId]);
    await pool.query('DELETE FROM balls WHERE match_id=$1', [matchId]);
    await pool.query('DELETE FROM matches WHERE id=$1', [matchId]);
    if (userId) await pool.query('DELETE FROM users WHERE id=$1 AND email=$2', [userId, email]);
    await pool.query('DELETE FROM users WHERE email=$1 AND role=$2', [adminEmail, 'admin']);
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
  await pool.query('INSERT INTO chat_messages(match_id,user_id,text) VALUES ($1,$2,$3)', [matchId, userId, 'Stored message']);
  response = await fetch(`${base}/api/matches/${matchId}/chat`); assert.equal(response.status, 200);
  assert.equal((await response.json()).messages[0].text, 'Stored message');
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
  response = await post(`/api/matches/${matchId}/simulate`, {}, session.token); assert.equal(response.status, 403);
  await pool.query('UPDATE users SET role=$1 WHERE id=$2 AND email=$3', ['admin', userId, email]);
  response = await post(`/api/matches/${matchId}/simulate`, {}, session.token);
  assert.equal(response.status, 201);
  const simulated = await response.json();
  assert.equal(simulated.ball.matchId, matchId);
  assert.equal(simulated.ball.seq, 7);
  response = await post('/api/matches/missing-match/simulate', {}, session.token); assert.equal(response.status, 404);
  const adminEnv = { ...process.env, ADMIN_EMAIL: adminEmail, ADMIN_NAME: 'Temporary admin', ADMIN_PASSWORD: randomUUID() };
  const exec = promisify(execFile);
  await exec(process.execPath, ['scripts/create-admin.js'], { env: adminEnv });
  await assert.rejects(exec(process.execPath, ['scripts/create-admin.js'], { env: adminEnv }));
  const adminRows = await pool.query('SELECT role,password_hash FROM users WHERE email=$1', [adminEmail]);
  assert.equal(adminRows.rowCount, 1);
  assert.equal(adminRows.rows[0].role, 'admin');
  assert.notEqual(adminRows.rows[0].password_hash, adminEnv.ADMIN_PASSWORD);
});
