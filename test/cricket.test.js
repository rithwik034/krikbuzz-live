import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDelivery, summarizeBalls } from '../server/cricket.js';

test('scorecard counts only legal balls towards overs and run rate', () => {
  const balls = [
    { runs: 4, wicket: false, legal: true },
    { runs: 1, wicket: false, legal: false },
    { runs: 0, wicket: true, legal: true },
    ...Array.from({ length: 5 }, () => ({ runs: 1, wicket: false, legal: true })),
  ];
  assert.deepEqual(summarizeBalls(balls), { runs: 10, wickets: 1, legalBalls: 7, overs: '1.1', runRate: 8.57 });
});

test('empty innings has a safe run rate', () => {
  assert.deepEqual(summarizeBalls([]), { runs: 0, wickets: 0, legalBalls: 0, overs: '0.0', runRate: 0 });
});

test('simulator can produce a wicket and a six', () => {
  assert.deepEqual(makeDelivery(() => 0.01), { runs: 0, wicket: true, legal: true });
  assert.deepEqual(makeDelivery(() => 0.99), { runs: 6, wicket: false, legal: true });
});
