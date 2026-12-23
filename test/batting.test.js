import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextBattingState, topScorers } from '../server/cricket.js';
import { answerFromScore } from '../server/ai.js';

test('strike changes on odd runs, over endings and wickets', () => {
  const start = { striker: 1, nonstriker: 2, nextBatter: 3 };
  assert.deepEqual(nextBattingState(start, { runs: 1, wicket: false, legal: true }, 0), { striker: 2, nonstriker: 1, nextBatter: 3 });
  assert.deepEqual(nextBattingState(start, { runs: 1, wicket: false, legal: true }, 5), start);
  assert.deepEqual(nextBattingState(start, { runs: 0, wicket: true, legal: true }, 5), { striker: 2, nonstriker: 3, nextBatter: 4 });
  const lastPair = { striker: 10, nonstriker: 11, nextBatter: 12 };
  assert.deepEqual(nextBattingState(lastPair, { runs: 0, wicket: true, legal: true }, 4), lastPair);
});

test('top scorer uses recorded batter runs and refuses incomplete history', () => {
  assert.equal(topScorers([]).status, 'empty');
  assert.equal(topScorers([{ batter_name: null, batter_runs: null }]).status, 'incomplete');
  assert.match(answerFromScore('top_scorer', {}, topScorers([{ batter_name: null, batter_runs: null }])), /cannot determine/i);
  const leaders = topScorers([
    { batter_name: 'Batter B', batter_runs: 4 },
    { batter_name: 'Batter A', batter_runs: 1 },
    { batter_name: 'Batter A', batter_runs: 3 },
    { batter_name: 'Batter C', batter_runs: 0 },
  ]);
  assert.deepEqual(leaders.leaders, [{ name: 'Batter A', runs: 4 }, { name: 'Batter B', runs: 4 }]);
  assert.match(answerFromScore('top_scorer', {}, leaders), /Batter A and Batter B, each with 4 runs/);
});
