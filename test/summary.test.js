import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { selectSummaryHighlights } from '../server/ai.js';
import { createSummaryWorker, summaryFacts } from '../server/summary-worker.js';

const reply = value => async () => ({ ok:true, json:async () => ({ choices:[{ message:{ content:JSON.stringify(value) } }] }) });
test('AI selects three different server-calculated highlights only', async () => {
  const candidates = ['fact A', 'fact B', 'fact C', 'fact D'];
  assert.deepEqual(await selectSummaryHighlights(candidates, { apiKey:'test', fetchFn:reply({ indices:[3,0,2] }) }), ['fact D','fact A','fact C']);
  for (const indices of [[0,0,2], [0,1,4], [0,1,'2']]) await assert.rejects(selectSummaryHighlights(candidates, { apiKey:'test', fetchFn:reply({ indices }) }), /INVALID_SUMMARY/);
  const facts = summaryFacts('Test team', [{ runs:4,wicket:false,legal:true,batter_name:null,batter_runs:null,bowler_name:null }]);
  assert.equal(facts.length, 4);
  assert.match(facts[0], /4 runs in 0.1 overs/);
});

test('completed-innings highlights persist and broadcast without invented facts', { timeout:30000 }, async t => {
  const db = new PGlite(); await db.waitReady; t.after(() => db.close());
  await db.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  await db.query("INSERT INTO balls(match_id,seq,innings,runs,wicket,legal,batter_name,batter_runs,bowler_name) VALUES ('demo',1,1,4,false,true,'Example',4,'Bowler')");
  await db.query("INSERT INTO innings_summaries(match_id,innings) VALUES ('demo',1)");
  const pool = { query:async (sql, params) => { const result = await db.query(sql, params); return { ...result, rowCount:result.rows.length || result.affectedRows || 0 }; } };
  const broadcasts = [];
  const process = createSummaryWorker({ pool, hub:{ broadcast:event => broadcasts.push(event) }, available:() => true, select:async facts => [facts[0],facts[1],facts[4]] });
  await process(); await process();
  const { rows } = await db.query("SELECT highlights FROM innings_summaries WHERE match_id='demo' AND innings=1");
  assert.equal(rows[0].highlights.length, 3);
  assert.match(rows[0].highlights[2], /Example \(4\)/);
  assert.equal(broadcasts.length, 1);
  await db.query("INSERT INTO balls(match_id,seq,innings,runs,wicket,legal) VALUES ('demo',2,2,1,false,true)");
  await db.query("INSERT INTO innings_summaries(match_id,innings) VALUES ('demo',2)");
  const bad = createSummaryWorker({ pool, hub:{ broadcast:() => assert.fail('Invalid highlights must not broadcast') }, available:() => true, select:async facts => [facts[0],facts[1],'Invented outcome'] });
  await bad();
  const pending = await db.query("SELECT highlights FROM innings_summaries WHERE match_id='demo' AND innings=2");
  assert.equal(pending.rows[0].highlights, null);
});
