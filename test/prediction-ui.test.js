import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextPrediction } from '../client/prediction.js';

test('prediction target advances to the next innings after the last ball or wicket', () => {
  assert.deepEqual(nextPrediction(5, 0, 0), { innings:5, over:1 });
  assert.deepEqual(nextPrediction(5, 1, 0), { innings:5, over:2 });
  assert.deepEqual(nextPrediction(5, 119, 9), null);
  assert.deepEqual(nextPrediction(5, 120, 4), { innings:6, over:1 });
  assert.deepEqual(nextPrediction(5, 63, 10), { innings:6, over:1 });
  assert.deepEqual(nextPrediction(6, 30, 2, 101, 101), { innings:7, over:1 });
  assert.deepEqual(nextPrediction(6, 30, 2, 100, 101), { innings:6, over:6 });
});
