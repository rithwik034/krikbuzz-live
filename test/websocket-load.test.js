import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';
import { LiveHub } from '../server/live-hub.js';

test('50 local WebSocket clients receive a sequence of live balls', { timeout: 15000 }, async (t) => {
  const server = createServer();
  const wss = new WebSocketServer({ server });
  const clients = [];
  t.after(async () => {
    for (const client of clients) client.terminate();
    for (const client of wss.clients) client.terminate();
    await new Promise(resolve => wss.close(resolve));
    await new Promise(resolve => server.close(resolve));
  });
  const hub = new LiveHub({
    readHistory: async () => [],
    send: (socket, ball) => socket.send(JSON.stringify(ball)),
  });
  wss.on('connection', socket => { void hub.subscribe(socket, 'demo', 0); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `ws://127.0.0.1:${server.address().port}`;
  const received = Array.from({ length: 50 }, () => []);
  let resolveAll;
  const allReceived = new Promise(resolve => { resolveAll = resolve; });
  let complete = 0;
  for (let i = 0; i < 50; i++) {
    const ws = new WebSocket(url);
    clients.push(ws);
    ws.on('message', data => {
      received[i].push(JSON.parse(data).seq);
      if (received[i].length === 20 && ++complete === 50) resolveAll();
    });
  }
  await Promise.all(clients.map(client => once(client, 'open')));
  assert.equal(hub.clients.size, 50);
  const started = performance.now();
  for (let seq = 1; seq <= 20; seq++) hub.publish({ type: 'ball', matchId: 'demo', seq });
  await allReceived;
  const elapsed = performance.now() - started;
  for (const actual of received) assert.deepEqual(actual, Array.from({ length: 20 }, (_, i) => i + 1));
  assert.ok(elapsed < 1000, `Local delivery took ${elapsed.toFixed(1)} ms`);
});
