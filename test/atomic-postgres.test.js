import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { readSimulatorContext } from '../server/simulator-state.js';
import { persistDeliveryAtomic } from '../server/persist-ball.js';

test('real PostgreSQL serializes atomic deliveries with predictions', { skip:process.env.RUN_POSTGRES_TESTS !== '1', timeout:30000 }, async t => {
  const pool = new pg.Pool(process.env.DATABASE_URL ? {connectionString:process.env.DATABASE_URL} : {});
  const matchId = `atomic-${randomUUID()}`;
  const email = `atomic-${randomUUID()}@example.invalid`;
  let userId;
  t.after(async () => {
    await pool.query('DELETE FROM predictions WHERE match_id=$1', [matchId]);
    await pool.query('DELETE FROM ball_commentary WHERE match_id=$1', [matchId]);
    await pool.query('DELETE FROM innings_summaries WHERE match_id=$1', [matchId]);
    await pool.query('DELETE FROM balls WHERE match_id=$1', [matchId]);
    await pool.query('DELETE FROM matches WHERE id=$1', [matchId]);
    if (userId) await pool.query('DELETE FROM users WHERE id=$1 AND email=$2', [userId, email]);
    await pool.end();
  });
  await pool.query(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  await pool.query('INSERT INTO matches(id,home_team,away_team) VALUES ($1,$2,$3)', [matchId,'Home','Away']);
  userId = (await pool.query('INSERT INTO users(email,password_hash,name) VALUES($1,$2,$3) RETURNING id', [email,'hash','Atomic test'])).rows[0].id;
  let expected = await readSimulatorContext(pool, matchId);
  const input = { matchId, expected, innings:1, nextState:{striker:1,nonstriker:2,nextBatter:3}, seq:expected.next_seq,
    ball:{runs:4,wicket:false,legal:true}, batter:'Home · Batter', bowler:'Away · Bowler',
    dismissal:null, generatedAt:new Date().toISOString(), scoredOver:null, bucket:null };
  const results = await Promise.allSettled([persistDeliveryAtomic(pool, input), persistDeliveryAtomic(pool, input)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, '40001');
  assert.equal((await pool.query('SELECT COUNT(*)::int AS count FROM balls WHERE match_id=$1', [matchId])).rows[0].count, 1);

  expected = await readSimulatorContext(pool, matchId);
  const predictionClient = await pool.connect();
  try {
    await predictionClient.query('BEGIN');
    await predictionClient.query('SELECT id FROM matches WHERE id=$1 FOR UPDATE', [matchId]);
    await predictionClient.query("INSERT INTO predictions(match_id,user_id,innings,over_number,bucket) VALUES($1,$2,1,1,'0-5')", [matchId,userId]);
    const delivery = persistDeliveryAtomic(pool, { ...input, expected, seq:expected.next_seq, scoredOver:1, bucket:'0-5' });
    await new Promise(resolve => setTimeout(resolve, 100));
    await predictionClient.query('COMMIT');
    await delivery;
  } finally {
    await predictionClient.query('ROLLBACK').catch(() => {});
    predictionClient.release();
  }
  assert.equal((await pool.query('SELECT points FROM predictions WHERE match_id=$1 AND user_id=$2', [matchId,userId])).rows[0].points, 10);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS count FROM ball_commentary WHERE match_id=$1', [matchId])).rows[0].count, 2);
});
