import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { createAuthRouter } from '../server/auth.js';
import { createPredictionRouter, scoreCompletedOver } from '../server/predictions.js';
import { createChatRouter } from '../server/chat.js';
import { createAskRouter } from '../server/ai.js';

test('Postgres schema, account, prediction locking and leaderboard work together', { timeout: 30000 }, async t => {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  // PGlite is a single-connection Postgres build. This adapter is for testing
  // SQL and HTTP flows, not concurrent pool behaviour or deployment capacity.
  const query = async (sql, params) => {
    const result = await db.query(sql, params);
    return { ...result, rowCount: result.rows.length || result.affectedRows || 0 };
  };
  const pool = { query, connect: async () => ({ query, release() {} }) };
  const secret = 'test-only-secret-that-is-at-least-32-characters';
  const app = express(); app.use(express.json());
  app.use('/api/auth', createAuthRouter({ pool, secret }));
  app.use('/api/matches', createPredictionRouter({ pool, secret }));
  const broadcasts = []; let moderationCalls = 0;
  app.use('/api/matches', createChatRouter({ pool, secret, hub: { broadcast: event => broadcasts.push(event) }, moderate: async text => {
    moderationCalls++;
    if (text === 'unavailable') throw new Error('offline');
    return text !== 'blocked';
  } }));
  app.use('/api/matches', createAskRouter({ pool, classify: async question => question === 'What is the score?' ? 'score' : question.includes('top scorer') ? 'top_scorer' : 'unsupported' }));
  app.use((err, _req, res, _next) => { console.error(err); res.status(500).json({ error: 'database error' }); });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, token) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });

  let response = await post('/api/auth/signup', { email: 'fan@example.com', password: 'safe-password', name: 'Fan' });
  assert.equal(response.status, 200);
  const { token } = await response.json();
  response = await post('/api/matches/demo/predictions', { innings: 1, over: 1, bucket: '6-10' }, token);
  assert.equal(response.status, 201);
  response = await post('/api/matches/demo/predictions', { innings: 1, over: 1, bucket: '0-5' }, token);
  assert.equal(response.status, 409);
  await query('INSERT INTO balls(match_id,seq,innings,runs,wicket,legal) VALUES ($1,$2,$3,$4,$5,$6)', ['demo', 1, 1, 1, false, true]);
  response = await post('/api/matches/demo/predictions', { innings: 1, over: 1, bucket: '6-10' }, token);
  assert.equal(response.status, 409);
  response = await post('/api/matches/demo/predictions', { innings: 1, over: 2, bucket: '6-10' }, token);
  assert.equal(response.status, 201);
  await scoreCompletedOver({ query }, 'demo', 1, 1, '6-10');
  response = await fetch(base + '/api/matches/demo/leaderboard');
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).leaderboard.map(row => ({ name: row.name, points: row.points })), [{ name: 'Fan', points: 10 }]);
  response = await post('/api/matches/demo/chat', { text: 'blocked' }, token);
  assert.equal(response.status, 422);
  response = await post('/api/matches/demo/chat', { text: 'unavailable' }, token);
  assert.equal(response.status, 503);
  for (let i = 0; i < 3; i++) {
    response = await post('/api/matches/demo/chat', { text: `hello ${i}` }, token);
    assert.equal(response.status, 201);
  }
  response = await post('/api/matches/demo/chat', { text: 'too many' }, token);
  assert.equal(response.status, 429);
  assert.equal(moderationCalls, 5);
  assert.equal(broadcasts.length, 3);
  await query("UPDATE chat_attempts SET created_at=clock_timestamp() - interval '11 seconds' WHERE match_id=$1", ['demo']);
  response = await post('/api/matches/demo/chat', { text: 'after expiry' }, token);
  assert.equal(response.status, 201);
  response = await fetch(base + '/api/matches/demo/chat');
  assert.equal(response.status, 200);
  const savedMessages = (await response.json()).messages;
  assert.deepEqual(savedMessages.map(message => message.text), ['hello 0', 'hello 1', 'hello 2', 'after expiry']);
  assert.equal(savedMessages[0].user.name, 'Fan');
  response = await fetch(base + '/api/matches/missing/chat');
  assert.equal(response.status, 404);
  response = await post('/api/matches/demo/ask', { question: 'What is the score?' });
  assert.equal(response.status, 200);
  assert.match((await response.json()).answer, /1 runs for 0 wickets/);
  response = await post('/api/matches/demo/ask', { question: 'Who is top scorer?' });
  assert.match((await response.json()).answer, /cannot determine/i);
  await query('UPDATE balls SET batter_name=$1,batter_runs=$2,bowler_name=$3 WHERE match_id=$4 AND seq=$5', ['Test Batter 1', 1, 'Test Bowler', 'demo', 1]);
  response = await post('/api/matches/demo/ask', { question: 'Who is top scorer?' });
  assert.match((await response.json()).answer, /Test Batter 1 with 1 runs/);
  response = await post('/api/matches/demo/ask', { question: 'How many runs did Test Batter 1 score?' });
  assert.match((await response.json()).answer, /Test Batter 1 has 1 run from 1 ball/);
  for (let i = 0; i < 16; i++) assert.equal((await post('/api/matches/demo/ask', { question: 'What is the score?' })).status, 200);
  response = await post('/api/matches/demo/ask', { question: 'What is the score?' });
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get('retry-after')) > 0);
});
