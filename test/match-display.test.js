import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayMatch, matchResult } from '../client/match-display.js';
import { applyScorecard, emptyScorecard } from '../client/scorecard.js';
import { completedOver } from '../server/cricket.js';

test('continuous innings display as pairs of matches and results use both scores', () => {
  assert.deepEqual(displayMatch(1), { match:1, innings:1 });
  assert.deepEqual(displayMatch(38), { match:19, innings:2 });
  assert.deepEqual(displayMatch(39), { match:20, innings:1 });
  assert.equal(matchResult({runs:100}, {runs:101,wickets:3}, 'Home', 'Away'), 'Away won by 7 wickets');
  assert.equal(matchResult({runs:100}, {runs:95,wickets:10}, 'Home', 'Away'), 'Home won by 5 runs');
  assert.equal(matchResult({runs:100}, {runs:100,wickets:5}, 'Home', 'Away'), 'Match tied');
});

test('scorecard tracks the next striker across runs, wickets and over endings', () => {
  let card = emptyScorecard(1);
  const ball = (seq, batter, runs, wicket=false) => ({ seq, innings:1, batter:`Home · ${batter}`, batterRuns:runs, bowler:'Away · Vikram Nair', runs, wicket, legal:true });
  card = applyScorecard(card, ball(1, 'Aarav Shah', 1));
  assert.equal(card.crease.strikerName, 'Home · Rohan Mehta');
  card = applyScorecard(card, ball(2, 'Rohan Mehta', 0, true));
  assert.equal(card.crease.strikerName, 'Home · Dev Kapoor');
  for (let seq=3; seq<=6; seq++) card = applyScorecard(card, ball(seq, 'Dev Kapoor', 0));
  assert.equal(card.crease.strikerName, 'Home · Aarav Shah');
  assert.equal(card.lastBowler, 'Away · Vikram Nair');
  assert.equal(card.batters.find(player => player.name.endsWith('Rohan Mehta')).out, true);
});

test('a chase-winning delivery completes its partial over for prediction scoring', () => {
  assert.equal(completedOver(7, 0, {runs:4,wicket:false,legal:true}, true), 2);
  assert.equal(completedOver(7, 0, {runs:4,wicket:false,legal:true}, false), null);
});
