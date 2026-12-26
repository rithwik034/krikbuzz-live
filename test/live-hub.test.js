import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { LiveHub } from '../server/live-hub.js';

const ball = (seq, matchId = 'demo') => ({ type: 'ball', matchId, seq });
const socket = () => Object.assign(new EventEmitter(), { received: [] });
const send = (client, value) => client.received.push(value.seq);

test('replay merges deliveries that arrive during the database query in order', async () => {
  let resolveHistory;
  const hub = new LiveHub({ readHistory: () => new Promise(resolve => { resolveHistory = resolve; }), send });
  const client = socket();
  const connected = hub.subscribe(client, 'demo', 5);
  hub.publish(ball(8));
  hub.publish(ball(7));
  resolveHistory([ball(6), ball(7)]);
  await connected;
  hub.publish(ball(9));
  assert.deepEqual(client.received, [6, 7, 8, 9]);
});

test('paged replay catches up in order while live deliveries arrive', async () => {
  const cursors = [];
  let hub;
  hub = new LiveHub({ readPage: async (_id, since) => {
    cursors.push(since);
    if (since === 0) {
      hub.publish(ball(1002));
      return Array.from({ length: 500 }, (_, i) => ball(i + 1));
    }
    if (since === 500) return Array.from({ length: 500 }, (_, i) => ball(i + 501));
    return [ball(1001), ball(1002)];
  }, send });
  const fan = socket();
  await hub.subscribe(fan, 'demo', 0);
  hub.publish(ball(1003));
  assert.deepEqual(cursors, [0, 500, 1000]);
  assert.deepEqual(fan.received, Array.from({ length: 1003 }, (_, i) => i + 1));
});

test('simultaneous subscribers share an in-flight page and receive buffered live balls', async () => {
  let resolvePage, calls = 0;
  const hub = new LiveHub({ readPage: () => { calls++; return new Promise(resolve => { resolvePage = resolve; }); }, send });
  const fans = Array.from({ length: 50 }, socket);
  const subscriptions = fans.map(fan => hub.subscribe(fan, 'demo', 0));
  await Promise.resolve();
  assert.equal(calls, 1);
  hub.publish(ball(2));
  resolvePage([ball(1), ball(2)]);
  await Promise.all(subscriptions);
  hub.publish(ball(3));
  for (const fan of fans) assert.deepEqual(fan.received, [1, 2, 3]);
  assert.equal(hub.pendingPages.size, 0);
  const other = socket();
  const next = hub.subscribe(other, 'demo', 0);
  await Promise.resolve();
  assert.equal(calls, 2, 'a later subscriber must read fresh history');
  resolvePage([ball(1), ball(2), ball(3)]);
  await next;
  assert.deepEqual(other.received, [1, 2, 3]);
});

test('failed shared replay reads remove all subscribers and can be retried', async () => {
  let rejectPage, calls = 0;
  const hub = new LiveHub({ readPage: () => { calls++; return new Promise((_resolve, reject) => { rejectPage = reject; }); }, send });
  const attempts = [hub.subscribe(socket(), 'demo', 0), hub.subscribe(socket(), 'demo', 0)];
  await Promise.resolve();
  assert.equal(calls, 1);
  rejectPage(new Error('database unavailable'));
  const results = await Promise.allSettled(attempts);
  assert.ok(results.every(result => result.status === 'rejected'));
  assert.equal(hub.clients.size, 0);
  assert.equal(hub.pendingPages.size, 0);
});

test('fans only receive their match and are removed on disconnect', async () => {
  const hub = new LiveHub({ readHistory: async () => [], send });
  const a = socket(), b = socket();
  await Promise.all([hub.subscribe(a, 'demo', 0), hub.subscribe(b, 'other', 0)]);
  hub.publish(ball(1));
  a.emit('close');
  hub.publish(ball(2));
  hub.publish(ball(1, 'other'));
  assert.deepEqual(a.received, [1]);
  assert.deepEqual(b.received, [1]);
  assert.equal(hub.clients.size, 1);
});

test('fifty concurrent fans receive every published ball', async () => {
  const hub = new LiveHub({ readHistory: async () => [], send });
  const fans = Array.from({ length: 50 }, socket);
  await Promise.all(fans.map(fan => hub.subscribe(fan, 'demo', 0)));
  for (let seq = 1; seq <= 20; seq++) hub.publish(ball(seq));
  for (const fan of fans) assert.deepEqual(fan.received, Array.from({ length: 20 }, (_, i) => i + 1));
});

test('failed history reads remove a disconnected subscriber', async () => {
  const hub = new LiveHub({ readHistory: async () => { throw new Error('database unavailable'); }, send });
  await assert.rejects(hub.subscribe(socket(), 'demo', 0), /database unavailable/);
  assert.equal(hub.clients.size, 0);
});

test('closing a connection while replay is loading prevents later sends', async () => {
  let resolveHistory;
  const hub = new LiveHub({ readHistory: () => new Promise(resolve => { resolveHistory = resolve; }), send });
  const client = socket();
  const connected = hub.subscribe(client, 'demo', 0);
  client.emit('close');
  resolveHistory([ball(1)]);
  await connected;
  assert.deepEqual(client.received, []);
  assert.equal(hub.clients.size, 0);
});

test('chat messages are isolated by match and buffered during replay', async () => {
  let resolveHistory;
  const hub = new LiveHub({ readHistory: () => new Promise(resolve => { resolveHistory = resolve; }), send: (client, value) => client.received.push(value) });
  const fan = socket();
  const connected = hub.subscribe(fan, 'demo', 0);
  hub.broadcast({ type: 'chat', matchId: 'other', text: 'elsewhere' });
  hub.broadcast({ type: 'chat', matchId: 'demo', text: 'hello' });
  assert.deepEqual(fan.received, []);
  resolveHistory([ball(1)]);
  await connected;
  assert.deepEqual(fan.received.map(event => event.type), ['ball', 'chat']);
  assert.equal(fan.received[1].text, 'hello');
});
