import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDelivery, makeDismissal, dismissalFromRow, summarizeBalls, runBucket, predictionPoints, runsInCurrentOver } from '../server/cricket.js';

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

test('simulated dismissals are recorded only for wickets and match bowler credit', () => {
  const bowler = 'Bowling team · Bowler', fielder = 'Bowling team · Fielder';
  assert.equal(makeDismissal({ wicket:false }, bowler, [fielder]), null);
  assert.deepEqual(makeDismissal({ wicket:true }, bowler, [bowler, fielder], () => 0.1), { type:'bowled', bowler, fielder:null });
  assert.deepEqual(makeDismissal({ wicket:true }, bowler, [bowler, fielder], () => 0.4), { type:'lbw', bowler, fielder:null });
  assert.deepEqual(makeDismissal({ wicket:true }, bowler, [bowler, fielder], () => 0.7), { type:'caught', bowler, fielder });
  assert.equal(dismissalFromRow({ wicket:true, bowler_name:bowler }), null);
  assert.equal(dismissalFromRow({ wicket:true, bowler_name:bowler, dismissal_type:'caught' }), null);
  assert.deepEqual(dismissalFromRow({ wicket:true, bowler_name:bowler, dismissal_type:'caught', fielder_name:fielder }), { type:'caught', bowler, fielder });
});

test('prediction buckets include their boundaries and adjacent buckets earn three points', () => {
  assert.deepEqual([0, 5, 6, 10, 11].map(runBucket), ['0-5', '0-5', '6-10', '6-10', '11+']);
  assert.equal(predictionPoints('6-10', '6-10'), 10);
  assert.equal(predictionPoints('0-5', '6-10'), 3);
  assert.equal(predictionPoints('11+', '0-5'), 0);
});

test('over totals include illegal deliveries without counting them as legal balls', () => {
  const previous = Array.from({ length: 6 }, () => ({ runs: 1, legal: true }));
  const current = [{ runs: 1, legal: false }, ...Array.from({ length: 6 }, () => ({ runs: 2, legal: true }))];
  assert.equal(runsInCurrentOver([...previous, ...current]), 13);
});
