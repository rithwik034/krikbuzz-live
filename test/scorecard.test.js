import test from 'node:test';
import assert from 'node:assert/strict';
import { applyScorecard, emptyScorecard, dismissalLabel } from '../client/scorecard.js';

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

test('records and formats dismissals without inventing missing details', () => {
  const ball = { seq:1, innings:1, batter:'Batters · One', batterRuns:0, runs:0,
    wicket:true, legal:true, bowler:'Bowlers · Bowler',
    dismissal:{ type:'caught', bowler:'Bowlers · Bowler', fielder:'Bowlers · Fielder' } };
  const card = applyScorecard(emptyScorecard(1), ball);
  assert.deepEqual(card.batters[0].dismissal, ball.dismissal);
  assert.equal(dismissalLabel(card.batters[0]), 'c Fielder b Bowler');
  assert.equal(dismissalLabel({ out:true, dismissal:{ type:'bowled', bowler:'Bowlers · Bowler' } }), 'b Bowler');
  assert.equal(dismissalLabel({ out:true, dismissal:{ type:'lbw', bowler:'Bowlers · Bowler' } }), 'lbw b Bowler');
  assert.equal(dismissalLabel({ out:true, dismissal:null }), 'Out (details not recorded)');
  assert.equal(dismissalLabel({ out:true, dismissal:{ type:'caught', bowler:'Bowlers · Bowler' } }), 'Out (details not recorded)');
  assert.equal(dismissalLabel({ out:false }), 'Not out');
  assert.equal(dismissalLabel({ out:false }, true), '—');
});
