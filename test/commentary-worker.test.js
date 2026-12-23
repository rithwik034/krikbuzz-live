import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createCommentaryWorker } from '../server/commentary-worker.js';

test('commentary is persisted for each ball and identical facts reuse one AI response', { timeout: 30000 }, async t => {
  const db = new PGlite(); await db.waitReady; t.after(() => db.close());
  await db.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  await db.query('INSERT INTO commentary_templates(template_key,text) VALUES ($1,$2)', ['4:0:1', 'Four runs to the leg side']);
  for (const seq of [1, 2]) {
    await db.query('INSERT INTO balls(match_id,seq,innings,runs,wicket,legal) VALUES ($1,$2,1,4,false,true)', ['demo', seq]);
    await db.query('INSERT INTO ball_commentary(match_id,seq) VALUES ($1,$2)', ['demo', seq]);
  }
  const pool = { query: async (sql, params) => { const result = await db.query(sql, params); return { ...result, rowCount: result.rows.length || result.affectedRows || 0 }; } };
  const messages = []; let calls = 0;
  const process = createCommentaryWorker({ pool, hub: { broadcast: item => messages.push(item) }, available: () => true, generate: async () => { calls++; return 'Four runs!'; } });
  await process();
  const result = await db.query('SELECT seq,text FROM ball_commentary ORDER BY seq');
  assert.equal(calls, 1);
  assert.deepEqual(result.rows.map(row => row.text), ['Four runs!', 'Four runs!']);
  assert.deepEqual(messages.map(item => item.seq), [1, 2]);
  await process(); assert.equal(calls, 1);
});

test('provider failure leaves commentary queued and backs off', async () => {
  let attempts = 0;
  const pool = { query: async sql => sql.startsWith('SELECT b.match_id') ? { rows: [{ match_id: 'demo', seq: 1, runs: 0, wicket: false, legal: true }] } : { rows: [] } };
  const process = createCommentaryWorker({ pool, hub: { broadcast: () => { throw new Error('Unexpected broadcast'); } }, available: () => true, generate: async () => { attempts++; throw new Error('offline'); } });
  await process(); await process();
  assert.equal(attempts, 1);
});
