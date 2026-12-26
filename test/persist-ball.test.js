import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { persistDelivery } from '../server/persist-ball.js';

test('delivery, commentary and prediction scoring persist atomically', { timeout:30000 }, async t => {
  const db = new PGlite(); await db.waitReady; t.after(() => db.close());
  await db.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  const user = await db.query("INSERT INTO users(email,password_hash,name) VALUES ('temporary@example.test','hash','Temporary') RETURNING id");
  await db.query("INSERT INTO predictions(match_id,user_id,innings,over_number,bucket) VALUES ('demo',$1,1,1,'0-5')", [user.rows[0].id]);
  const input = { matchId:'demo', innings:1, nextState:{ striker:2,nonstriker:1,nextBatter:3 }, seq:1,
    ball:{ runs:4,wicket:false,legal:true }, batter:'A · Batter', bowler:'B · Bowler',
    dismissal:null, generatedAt:new Date().toISOString(), scoredOver:null, bucket:null };
  const first = await persistDelivery(db, input);
  assert.equal(first.seq, 1);
  assert.equal(first.batter_runs, 4);
  assert.ok(first.generated_at);
  assert.equal((await db.query("SELECT count(*)::int AS count FROM ball_commentary WHERE match_id='demo' AND seq=1")).rows[0].count, 1);
  assert.equal((await db.query("SELECT points FROM predictions WHERE match_id='demo'")).rows[0].points, null);
  await assert.rejects(persistDelivery(db, { ...input, nextState:{ ...input.nextState,striker:9 } }));
  assert.equal((await db.query("SELECT striker_index FROM matches WHERE id='demo'")).rows[0].striker_index, 2);
  await persistDelivery(db, { ...input, seq:2, scoredOver:1, bucket:'0-5' });
  assert.equal((await db.query("SELECT points FROM predictions WHERE match_id='demo'")).rows[0].points, 10);
  assert.equal((await db.query("SELECT count(*)::int AS count FROM ball_commentary WHERE match_id='demo'")).rows[0].count, 2);
});
