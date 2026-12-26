import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createAskRouter } from '../server/ai.js';

test('previous-innings questions query the previous innings, not the live innings', { timeout:30000 }, async t => {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  await db.query("UPDATE matches SET innings=2 WHERE id='demo'");
  await db.query(`INSERT INTO balls(match_id,seq,innings,runs,wicket,legal,batter_name,batter_runs,bowler_name) VALUES
    ('demo',1,1,4,false,true,'Home · Batter',4,'Away · Bowler'),
    ('demo',2,2,6,false,true,'Away · Batter',6,'Home · Bowler')`);
  const pool = { query:async (...args) => { const result = await db.query(...args); return { ...result, rowCount:result.rows.length }; } };
  const handler = createAskRouter({ pool }).stack.find(layer => layer.route.path === '/:id/ask').route.stack.at(-1).handle;
  let body;
  await handler({ params:{id:'demo'}, body:{question:'What was the score in the previous innings?'} }, { json(value) { body=value; } }, error => { throw error; });
  assert.match(body.answer, /4 runs for 0 wickets after 0\.1 overs/);
  await handler({ params:{id:'demo'}, body:{question:'Who was the top scorer in the previous innings?'} }, { json(value) { body=value; } }, error => { throw error; });
  assert.match(body.answer, /Home · Batter.*4 runs/);
});
