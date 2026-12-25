import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeSummary } from '../client/summary.js';

test('late pending or older summary responses do not overwrite newer highlights', () => {
  const complete = { innings:3, highlights:['a','b','c'] };
  assert.strictEqual(mergeSummary(complete, { innings:3, highlights:null }), complete);
  assert.strictEqual(mergeSummary(complete, { innings:2, highlights:['old'] }), complete);
  assert.strictEqual(mergeSummary(complete, null), complete);
  const next = { innings:4, highlights:null };
  assert.strictEqual(mergeSummary(complete, next), next);
  const ready = { innings:4, highlights:['x','y','z'] };
  assert.strictEqual(mergeSummary(next, ready), ready);
});
