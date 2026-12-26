import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { readSimulatorState } from '../server/simulator-state.js';

test('simulator reads ordered innings, target and next sequence together', { timeout: 30000 }, async t => {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  let state = await readSimulatorState(db, 'demo', 1);
  assert.deepEqual(state.deliveries, []);
  assert.equal(Number(state.next_seq), 1);
  assert.equal(state.target_runs, null);
  await db.query(`INSERT INTO balls(match_id,seq,innings,runs,wicket,legal) VALUES
    ('demo',1,1,4,false,true), ('demo',2,1,6,false,true),
    ('demo',3,2,1,false,true), ('demo',4,2,0,true,true)`);
  state = await readSimulatorState(db, 'demo', 2);
  assert.deepEqual(state.deliveries.map(ball => Number(ball.seq)), [3, 4]);
  assert.equal(state.target_runs, 10);
  assert.equal(Number(state.next_seq), 5);
  assert.equal(state.deliveries[1].wicket, true);
});
