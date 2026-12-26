import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startHeartbeat } from '../client/heartbeat.js';

test('heartbeat sends only while connected and stops its timer on cleanup', t => {
  let tick;
  const timer = {};
  t.mock.method(globalThis, 'setInterval', fn => { tick = fn; return timer; });
  const clear = t.mock.method(globalThis, 'clearInterval', () => {});
  const messages = [];
  const socket = { readyState:WebSocket.OPEN, send:value => messages.push(value) };
  const stop = startHeartbeat(socket);
  tick();
  socket.readyState = WebSocket.CLOSED;
  tick();
  assert.deepEqual(messages, ['ping']);
  stop();
  assert.equal(clear.mock.calls[0].arguments[0], timer);
});
