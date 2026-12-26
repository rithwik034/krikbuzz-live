import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessTiming, summarizeCadence, sharedDeliveriesAfter } from '../scripts/live-timing.js';

test('live timing excludes setup replay and waits for every client', () => {
  const first = new Map([[10, {}], [11, {}], [12, {}], [13, {}]]);
  const second = new Map([[10, {}], [11, {}], [12, {}]]);
  assert.equal(sharedDeliveriesAfter([first, second], 11, 2), null);
  second.set(13, {});
  assert.deepEqual(sharedDeliveriesAfter([first, second], 11, 2), [12, 13]);
  assert.equal(sharedDeliveriesAfter([], 11, 2), null);
});

const sample = (start, end, server) => ({ start, end, server, monoStart:start, monoEnd:end });

test('clock uncertainty bounds the worst delivery delay without assuming symmetric network time', () => {
  const samples = [sample(1000, 1100, 2600), sample(2000, 2100, 3600)];
  const delivery = [{ at:1500, mono:1500, generatedAt:2800 }];
  const result = assessTiming(samples, delivery, 4);
  assert.equal(result.status, 'pass');
  assert.deepEqual([result.lower, result.upper], [199, 301]);
  assert.equal(assessTiming(samples, [{ at:2300, mono:2300, generatedAt:2800 }], 4).status, 'inconclusive');
  assert.equal(assessTiming(samples, [{ at:2600, mono:2600, generatedAt:2800 }], 4).status, 'fail');
  assert.equal(assessTiming(samples, delivery, 1000).status, 'fail');
});

test('cadence reports each observed gap above the three-second requirement', () => {
  assert.deepEqual(summarizeCadence([1000,4000,7022,9839]), { count:3, min:2817, max:3022, overLimit:1 });
  assert.equal(summarizeCadence([1000,NaN]), null);
  assert.equal(summarizeCadence([1000,999]), null);
  assert.equal(summarizeCadence([1000]), null);
});

test('inconsistent or shifted clocks do not produce a passing result', () => {
  assert.equal(assessTiming([sample(1000,1100,2600), sample(2000,2100,5000)], [{ at:1500,mono:1500,generatedAt:2800 }], 4).status, 'inconclusive');
  assert.equal(assessTiming([sample(1000,1100,2600), sample(2000,2100,3600)], [{ at:1500,mono:1800,generatedAt:2800 }], 4).status, 'inconclusive');
  assert.equal(assessTiming([sample(1000,1100,2600), sample(2000,2100,3600)], [{ at:1500,mono:1500,generatedAt:NaN }], 4).status, 'inconclusive');
});
