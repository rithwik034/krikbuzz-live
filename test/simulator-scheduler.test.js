import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startSimulatorScheduler } from '../server/simulator-scheduler.js';

function fakeTimers() {
  let time = 0, nextId = 0;
  const pending = new Map();
  return {
    now: () => time,
    setTimer: (fn, delay) => { const id = ++nextId; pending.set(id, { fn, delay }); return id; },
    clearTimer: id => pending.delete(id),
    advance: async () => {
      const [id, item] = pending.entries().next().value;
      pending.delete(id); time += item.delay;
      const result = item.fn();
      await Promise.resolve();
      return result;
    },
    elapse: ms => { time += ms; },
    get delays() { return [...pending.values()].map(value => value.delay); },
  };
}

test('scheduler waits for a slow delivery before scheduling the next run', async () => {
  const timers = fakeTimers();
  let resolveRun, calls = 0;
  const stop = startSimulatorScheduler({ ...timers, simulate: () => { calls++; return new Promise(resolve => { resolveRun = resolve; }); } });
  assert.deepEqual(timers.delays, [2400]);
  const running = timers.advance();
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.deepEqual(timers.delays, [], 'no new run can overlap an unfinished delivery');
  timers.elapse(3000);
  resolveRun({ seq:1 });
  await running;
  assert.deepEqual(timers.delays, [250], 'a slow run retries promptly without a tight loop');
  stop();
  assert.deepEqual(timers.delays, []);
});

test('scheduler backs off after errors and retries a busy match promptly', async () => {
  const timers = fakeTimers(), errors = [];
  let calls = 0;
  const stop = startSimulatorScheduler({ ...timers, onError: error => errors.push(error.message), simulate: async () => {
    calls++;
    if (calls === 1) throw new Error('database unavailable');
    return calls === 2 ? null : { seq:1 };
  } });
  await timers.advance();
  assert.deepEqual(errors, ['database unavailable']);
  assert.deepEqual(timers.delays, [2400]);
  await timers.advance();
  assert.deepEqual(timers.delays, [250]);
  await timers.advance();
  assert.deepEqual(timers.delays, [2400]);
  stop();
});
