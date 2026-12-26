import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { readSimulatorContext } from '../server/simulator-state.js';
import { persistDeliveryAtomic } from '../server/persist-ball.js';

test('atomic delivery rejects stale snapshots and rolls back failed writes', { timeout:30000 }, async t => {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  const match = await readSimulatorContext(db, 'demo');
  assert.equal(match.deliveries.length, 0);
  assert.equal(Number(match.next_seq), 1);
  const input = { matchId:'demo', expected:match, innings:1, nextState:{ striker:2,nonstriker:1,nextBatter:3 },
    seq:match.next_seq, ball:{ runs:4,wicket:false,legal:true }, batter:'Home · Batter', bowler:'Away · Bowler',
    dismissal:null, generatedAt:new Date().toISOString(), scoredOver:null, bucket:null };
  const row = await persistDeliveryAtomic(db, input);
  assert.equal(Number(row.seq), 1);
  assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM ball_commentary WHERE match_id='demo'")).rows[0].count, 1);
  await assert.rejects(persistDeliveryAtomic(db, input), error => error.code === '40001');
  const updated = await readSimulatorContext(db, 'demo');
  assert.equal(updated.deliveries.length, 1);
  assert.equal(updated.striker_index, 2);
  await assert.rejects(persistDeliveryAtomic(db, { ...input, expected:updated, seq:updated.next_seq, ball:{...input.ball,runs:-1}, nextState:{...input.nextState,striker:7} }));
  const afterFailure = await readSimulatorContext(db, 'demo');
  assert.equal(afterFailure.striker_index, 2);
  assert.equal(afterFailure.deliveries.length, 1);
  assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM ball_commentary WHERE match_id='demo'")).rows[0].count, 1);
});

test('atomic innings transition creates a summary and scores the correct prediction', { timeout:30000 }, async t => {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  const user = await db.query("INSERT INTO users(email,password_hash,name) VALUES ('atomic@example.invalid','hash','Test') RETURNING id");
  await db.query("INSERT INTO predictions(match_id,user_id,innings,over_number,bucket) VALUES ('demo',$1,2,1,'0-5')", [user.rows[0].id]);
  const match = await readSimulatorContext(db, 'demo');
  await persistDeliveryAtomic(db, { matchId:'demo', expected:match, innings:2, nextState:{striker:1,nonstriker:2,nextBatter:3},
    seq:match.next_seq, ball:{runs:4,wicket:false,legal:true}, batter:'Away · Batter', bowler:'Home · Bowler',
    dismissal:null, generatedAt:new Date().toISOString(), scoredOver:1, bucket:'0-5' });
  assert.equal((await db.query("SELECT innings FROM matches WHERE id='demo'")).rows[0].innings, 2);
  assert.equal((await db.query("SELECT innings FROM innings_summaries WHERE match_id='demo'")).rows[0].innings, 1);
  assert.equal((await db.query("SELECT points FROM predictions WHERE match_id='demo'")).rows[0].points, 10);
});
