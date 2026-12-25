import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupOvers } from '../client/overs.js';

const delivery = (seq, runs = 0, legal = true, innings = 1) => ({ seq, innings, runs, legal, wicket: false });

test('separates the current over from completed overs and updates on the sixth legal ball', () => {
  const five = [1, 2, 3, 4, 5].map(n => delivery(n, n === 3 ? 4 : 1));
  let result = groupOvers(five, 1, 5);
  assert.equal(result.current.over, 1);
  assert.equal(result.current.runs, 8);
  assert.equal(result.current.balls.length, 5);
  assert.deepEqual(result.previous, []);
  result = groupOvers([...five, delivery(6, 2)], 1, 6);
  assert.equal(result.current.over, 2);
  assert.deepEqual(result.current.balls, []);
  assert.equal(result.previous[0].over, 1);
  assert.equal(result.previous[0].runs, 10);
  assert.equal(result.previous[0].complete, true);
});

test('uses legal balls to assign extras, includes extras in runs and respects innings boundaries', () => {
  const balls = [delivery(1, 1, false), ...[2, 3, 4, 5, 6, 7].map(n => delivery(n, 1)), delivery(8, 2, false), delivery(9, 4), delivery(10, 6, true, 2)];
  const result = groupOvers(balls, 1, 7);
  assert.deepEqual(result.previous[0].balls.map(b => b.seq), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(result.previous[0].runs, 7);
  assert.deepEqual(result.current.balls.map(b => b.seq), [8, 9]);
  assert.equal(result.current.runs, 6);
});

test('anchors a truncated suffix to the right overs and flags an incomplete oldest over', () => {
  const suffix = [8, 9, 10, 11, 12, 13].map(n => delivery(n, 1));
  const result = groupOvers(suffix, 1, 13);
  assert.equal(result.current.over, 3);
  assert.equal(result.current.balls[0].seq, 13);
  assert.equal(result.previous[0].over, 2);
  assert.equal(result.previous[0].partial, true);
  assert.equal(result.previous[0].runs, 5);
});

test('moves a partial final over into previous overs when the innings is complete', () => {
  const deliveries = [1, 2, 3].map(n => delivery(n, 1));
  const result = groupOvers(deliveries, 1, 3, { inningsComplete: true });
  assert.equal(result.current, null);
  assert.equal(result.previous[0].over, 1);
  assert.equal(result.previous[0].complete, true);
});
