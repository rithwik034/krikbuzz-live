import { WebSocket } from 'ws';

const base = new URL(process.argv[2] || 'http://127.0.0.1:3000');
if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.pathname !== '/') throw new Error('Provide an HTTP(S) origin such as https://example.com');
const wsBase = new URL('/ws', base);
wsBase.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
const snapshot = await fetch(new URL('/api/matches/demo/snapshot', base));
if (!snapshot.ok) throw new Error(`Snapshot failed: HTTP ${snapshot.status}`);
const cursor = (await snapshot.json()).match.lastSeq;
const fans = [], seen = Array.from({ length:50 }, () => new Map());
let socketError = null;
function connect(index, since) {
  const url = new URL(wsBase);
  url.searchParams.set('matchId', 'demo'); url.searchParams.set('since', String(since));
  const socket = new WebSocket(url);
  fans.push(socket);
  socket.on('error', () => { socketError = 'WebSocket connection failed'; });
  socket.on('message', data => {
    let message; try { message = JSON.parse(data.toString()); } catch { socketError = 'Invalid WebSocket JSON'; return; }
    if (message.type !== 'ball') return;
    const map = seen[index], seq = message.seq;
    if (!Number.isSafeInteger(seq) || seq <= 0) { socketError = 'Invalid ball sequence'; return; }
    const previous = [...map.keys()].at(-1) ?? since;
    if (seq !== previous + 1) { socketError = `Missing or out-of-order delivery for fan ${index + 1}`; return; }
    map.set(seq, { at:Date.now(), createdAt:Date.parse(message.createdAt) });
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WebSocket connection timed out')), 10000);
    socket.once('open', () => { clearTimeout(timer); resolve(socket); });
    socket.once('error', () => { clearTimeout(timer); reject(new Error('WebSocket connection failed')); });
  });
}
async function waitFor(test, timeoutMs = 30000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (socketError) throw new Error(socketError);
    const result = test(); if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for live deliveries');
}
try {
  const connected = await Promise.all(Array.from({ length:50 }, (_, index) => connect(index, cursor)));
  const common = await waitFor(() => {
    const sequences = [...seen[0].keys()].filter(seq => seen.every(map => map.has(seq)));
    return sequences.length >= 3 ? sequences.slice(0, 3) : null;
  });
  let maxSpread = 0, maxAge = -Infinity, minAge = Infinity;
  for (const seq of common) {
    const arrivals = seen.map(map => map.get(seq));
    maxSpread = Math.max(maxSpread, Math.max(...arrivals.map(item => item.at)) - Math.min(...arrivals.map(item => item.at)));
    for (const item of arrivals) {
      if (!Number.isFinite(item.createdAt)) throw new Error('Missing delivery timestamp');
      const age = item.at - item.createdAt; maxAge = Math.max(maxAge, age); minAge = Math.min(minAge, age);
    }
  }
  console.log(`50 clients received ${common.length} shared deliveries; maximum arrival spread: ${maxSpread} ms.`);
  console.log(`Measured delivery age: ${minAge}–${maxAge} ms (requires client/server clocks to be synchronized).`);
  if (maxSpread >= 1000 || minAge < -1000 || maxAge >= 1000) throw new Error('Delivery timing did not meet the one-second check, or clocks differ');
  const closed = new Promise(resolve => connected[0].once('close', resolve));
  connected[0].close();
  await closed;
  const lastSeen = [...seen[0].keys()].at(-1);
  await waitFor(() => [...seen[1].keys()].some(seq => seq >= lastSeen + 2));
  await connect(0, lastSeen);
  await waitFor(() => seen[0].has(lastSeen + 1) && seen[0].has(lastSeen + 2));
  console.log('Reconnect replay delivered both missed balls in order.');
} finally {
  for (const fan of fans) fan.terminate();
}
