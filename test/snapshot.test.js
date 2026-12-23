import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createSnapshotRouter } from '../server/snapshot.js';
import { applyBall } from '../client/score.js';

test('snapshot bounds history while retaining the full score and a replay cursor', async () => {
  const db = new PGlite();
  try {
    await db.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
    await db.query(`INSERT INTO balls (match_id,seq,innings,runs,wicket,legal)
      SELECT 'demo', n, 1, 1, n=15, n<>20 FROM generate_series(1,60) n`);
    const handler = createSnapshotRouter({ pool: db }).stack.find(layer => layer.route.path === '/:id/snapshot').route.stack[0].handle;
    const getSnapshot = async id => {
      let status = 200, body;
      await handler({ params: { id } }, { status(value) { status = value; return this; }, json(value) { body = value; return this; } }, error => { throw error; });
      return { status, body };
    };
    const { body } = await getSnapshot('demo');
    assert.equal(body.balls.length, 50);
    assert.equal(body.balls[0].seq, 11);
    assert.equal(body.balls.at(-1).seq, 60);
    assert.equal(body.match.lastSeq, 60);
    assert.equal(body.scorecard.lastSeq, 60);
    assert.equal(body.scorecard.incomplete, true);
    assert.deepEqual(body.match.score, { runs: 60, wickets: 1, legalBalls: 59, overs: '9.5', runRate: 6.1 });
    const next = { seq: 61, innings: 1, runs: 4, wicket: false, legal: true };
    const updated = applyBall(body.match, next);
    assert.deepEqual(updated.score, { runs: 64, wickets: 1, legalBalls: 60, overs: '10.0', runRate: 6.4 });
    assert.strictEqual(applyBall(updated, next), updated);
    assert.deepEqual(applyBall(updated, { ...next, seq: 62, innings: 2 }).score,
      { runs: 4, wickets: 0, legalBalls: 1, overs: '0.1', runRate: 24 });
    assert.equal((await getSnapshot('missing')).status, 404);
    const scorecardHandler = createSnapshotRouter({ pool: db }).stack.find(layer => layer.route.path === '/:id/scorecard').route.stack[0].handle;
    let card;
    const response = { json(value) { card = value; }, status() { return this; } };
    await scorecardHandler({ params: { id: 'demo' } }, response, error => { throw error; });
    assert.equal(card.incomplete, true);
    await db.query("UPDATE balls SET batter_name='Test batter', batter_runs=runs, bowler_name='Test bowler' WHERE match_id='demo'");
    await scorecardHandler({ params: { id: 'demo' } }, response, error => { throw error; });
    assert.equal(card.incomplete, false);
    assert.equal(card.batters[0].runs, 60);
    assert.equal(card.bowlers[0].wickets, 1);
  } finally { await db.close(); }
});
