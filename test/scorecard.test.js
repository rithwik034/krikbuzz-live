import test from 'node:test';
import assert from 'node:assert/strict';
import { applyScorecard, emptyScorecard } from '../client/scorecard.js';

test('scorecard updates every ball and retains dismissed batters', () => {
  const ball = (seq, batter, runs, wicket = false) => ({ seq, innings:1, batter, batterRuns:runs, runs, wicket, legal:true, bowler:'Bowler' });
  let card = emptyScorecard(1);
  card = applyScorecard(card, ball(1, 'First', 4));
  card = applyScorecard(card, ball(2, 'First', 0, true));
  card = applyScorecard(card, ball(3, 'Next', 1));
  assert.deepEqual(card.batters.map(({ name, runs, out }) => ({ name, runs, out })), [
    { name:'First', runs:4, out:true }, { name:'Next', runs:1, out:false },
  ]);
  assert.equal(card.bowlers[0].wickets, 1);
  assert.strictEqual(applyScorecard(card, ball(3, 'Next', 1)), card);
  card = applyScorecard(card, { ...ball(4, 'New innings', 6), innings:2 });
  assert.equal(card.innings, 2);
  assert.deepEqual(card.batters.map(item => item.name), ['New innings']);
  assert.equal(applyScorecard(emptyScorecard(1), { ...ball(1, null, 1), batterRuns:null }).incomplete, true);
});
