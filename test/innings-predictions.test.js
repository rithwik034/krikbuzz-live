import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import express from 'express';
import jwt from 'jsonwebtoken';
import { PGlite } from '@electric-sql/pglite';
import { createPredictionRouter, scoreCompletedOver } from '../server/predictions.js';

test('first-over predictions open at innings end and lock at first ball', { timeout:30000 }, async t => {
  const db = new PGlite(); await db.waitReady; t.after(() => db.close());
  await db.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  const query = async (sql, args) => { const result = await db.query(sql,args); return { ...result, rowCount:result.rows.length || result.affectedRows || 0 }; };
  const pool = { query, connect:async () => ({ query, release() {} }) };
  const secret = 'test-only-innings-prediction-secret-at-least-32';
  const users = [];
  for (const name of ['one','two']) {
    const result = await query('INSERT INTO users(email,password_hash,name) VALUES ($1,$2,$3) RETURNING id', [`${name}@example.invalid`,'unused',name]);
    users.push(jwt.sign({ sub:String(result.rows[0].id) },secret,{ algorithm:'HS256' }));
  }
  const app = express(); app.use(express.json()); app.use('/api/matches', createPredictionRouter({ pool, secret }));
  app.use((_error, _req, res, _next) => res.status(500).json({ error:'test error' }));
  const server = app.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const post = (matchId, innings, over, token = users[0]) => fetch(`http://127.0.0.1:${server.address().port}/api/matches/${matchId}/predictions`, {
    method:'POST', headers:{ 'content-type':'application/json', authorization:`Bearer ${token}` }, body:JSON.stringify({ innings,over,bucket:'6-10' }),
  });
  await query("INSERT INTO balls(match_id,seq,innings,runs,wicket,legal) SELECT 'demo',n,1,0,false,true FROM generate_series(1,119) n");
  assert.equal((await post('demo',2,1)).status,409);
  await query("INSERT INTO balls(match_id,seq,innings,runs,wicket,legal) VALUES ('demo',120,1,0,false,true)");
  assert.equal((await post('demo',2,1)).status,201);
  assert.equal((await post('demo',2,1)).status,409);
  assert.equal((await post('demo',2,2)).status,409);
  assert.equal((await post('demo',1,20)).status,409);
  await query("UPDATE matches SET innings=2 WHERE id='demo'");
  await query("INSERT INTO balls(match_id,seq,innings,runs,wicket,legal) VALUES ('demo',121,2,1,false,true)");
  assert.equal((await post('demo',2,1,users[1])).status,409);
  await query("INSERT INTO balls(match_id,seq,innings,runs,wicket,legal) SELECT 'demo',n,2,1,false,true FROM generate_series(122,126) n");
  await scoreCompletedOver({ query }, 'demo',2,1,'6-10');
  const stored = await query("SELECT points FROM predictions WHERE match_id='demo' AND innings=2 AND over_number=1");
  assert.equal(stored.rows[0].points,10);
  await query("INSERT INTO matches(id,home_team,away_team) VALUES ('allout','A','B')");
  await query("INSERT INTO balls(match_id,seq,innings,runs,wicket,legal) SELECT 'allout',n,1,0,true,true FROM generate_series(1,10) n");
  assert.equal((await post('allout',2,1,users[1])).status,201);
});
