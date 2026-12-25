import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { createChatRouter } from '../server/chat.js';

test('real PostgreSQL enforces chat limit during simultaneous requests', { skip:process.env.RUN_POSTGRES_TESTS !== '1', timeout:30000 }, async t => {
  const pool = new pg.Pool(process.env.DATABASE_URL ? { connectionString:process.env.DATABASE_URL } : {});
  const matchId = `chat-test-${randomUUID()}`, email = `chat-test-${randomUUID()}@example.invalid`;
  let server, userId;
  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    await pool.query('DELETE FROM chat_messages WHERE match_id=$1', [matchId]);
    await pool.query('DELETE FROM matches WHERE id=$1', [matchId]);
    if (userId) await pool.query('DELETE FROM users WHERE id=$1 AND email=$2', [userId,email]);
    await pool.end();
  });
  await pool.query('INSERT INTO matches(id,home_team,away_team) VALUES ($1,$2,$3)', [matchId,'Test A','Test B']);
  const result = await pool.query('INSERT INTO users(email,password_hash,name) VALUES ($1,$2,$3) RETURNING id', [email,'test-placeholder','Temporary concurrency test']);
  userId = result.rows[0].id;
  const secret = 'test-only-jwt-secret-at-least-thirty-two-characters';
  const token = jwt.sign({ sub:String(userId) },secret,{ algorithm:'HS256' });
  const app = express(); app.use(express.json());
  let moderationCalls = 0;
  app.use('/api/matches', createChatRouter({ pool, secret, hub:{ broadcast() {} }, moderate:async text => {
    moderationCalls++;
    if (text.startsWith('failure')) throw new Error('provider unavailable');
    return !text.startsWith('blocked');
  } }));
  app.use((error, _req, res, _next) => res.status(500).json({ error:error.message }));
  server = app.listen(0,'127.0.0.1'); await once(server,'listening');
  const url = `http://127.0.0.1:${server.address().port}/api/matches/${matchId}/chat`;
  const request = text => fetch(url, { method:'POST', headers:{ 'content-type':'application/json', authorization:`Bearer ${token}` }, body:JSON.stringify({ text }) });
  const responses = await Promise.all(Array.from({ length:8 }, (_, index) => request(`${index % 2 ? 'failure' : 'blocked'} ${index}`)));
  assert.equal(responses.filter(response => [422,503].includes(response.status)).length, 5);
  assert.equal(responses.filter(response => response.status === 429).length, 3);
  assert.equal(moderationCalls, 5);
  await pool.query("UPDATE chat_attempts SET created_at=clock_timestamp() - interval '11 seconds' WHERE match_id=$1 AND user_id=$2", [matchId,userId]);
  const accepted = await Promise.all(Array.from({ length:8 }, (_, index) => request(`Synthetic message ${index}`)));
  assert.equal(accepted.filter(response => response.status === 201).length, 5);
  assert.equal(accepted.filter(response => response.status === 429).length, 3);
  const count = await pool.query('SELECT COUNT(*)::int AS count FROM chat_messages WHERE match_id=$1 AND user_id=$2', [matchId,userId]);
  assert.equal(count.rows[0].count, 5);
});
