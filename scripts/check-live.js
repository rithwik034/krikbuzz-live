import { WebSocket } from 'ws';
import { assessTiming, summarizeCadence, sharedDeliveriesAfter } from './live-timing.js';

const base = new URL(process.argv[2] || 'http://127.0.0.1:3000');
if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.pathname !== '/') throw new Error('Provide an HTTP(S) origin such as https://example.com');
const countArg = process.argv[3];
if (process.argv.length > 4 || (countArg && !/^--balls=(?:[3-9]|[1-9]\d|100)$/.test(countArg))) throw new Error('Use --balls=N with N from 3 to 100, for example --balls=20');
const ballCount = countArg ? Number(countArg.slice('--balls='.length)) : 3;
const wsBase = new URL('/ws', base);
wsBase.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
async function sampleClock() {
  const start = Date.now(), monoStart = performance.now();
  const response = await fetch(new URL('/api/clock', base), { cache:'no-store' });
  if (!response.ok) throw new Error('Server clock unavailable. Restart the updated app and retry.');
  const { serverTime } = await response.json();
  return { start, monoStart, end:Date.now(), monoEnd:performance.now(), server:serverTime };
}
const samples = [await sampleClock(), await sampleClock(), await sampleClock()];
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
    map.set(seq, { at:Date.now(), mono:performance.now(), generatedAt:Date.parse(message.generatedAt) });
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
  const setupStarted = performance.now();
  const connected = await Promise.all(Array.from({ length:50 }, (_, index) => connect(index, cursor)));
  // Connections can open at different times and replay deliveries generated
  // during setup. Wait for every client to catch up to a common snapshot,
  // then measure deliveries generated after that point as live traffic.
  const barrierResponse = await fetch(new URL('/api/matches/demo/snapshot', base));
  if (!barrierResponse.ok) throw new Error(`Synchronization snapshot failed: HTTP ${barrierResponse.status}`);
  const barrier = (await barrierResponse.json()).match.lastSeq;
  await waitFor(() => barrier <= cursor || seen.every(map => map.has(barrier)));
  console.log(`50 clients connected and caught up in ${(performance.now() - setupStarted).toFixed(0)} ms.`);
  const common = await waitFor(() => sharedDeliveriesAfter(seen, barrier, ballCount), Math.max(30000, ballCount * 6000 + 10000));
  let maxSpread = 0;
  const deliveries = [];
  for (const seq of common) {
    const arrivals = seen.map(map => map.get(seq));
    maxSpread = Math.max(maxSpread, Math.max(...arrivals.map(item => item.mono)) - Math.min(...arrivals.map(item => item.mono)));
    deliveries.push(...arrivals);
  }
  samples.push(await sampleClock(), await sampleClock(), await sampleClock());
  const timing = assessTiming(samples, deliveries, maxSpread);
  console.log(`50 clients received ${common.length} shared deliveries; maximum arrival spread: ${maxSpread.toFixed(1)} ms.`);
  const generated = common.map(seq => seen[0].get(seq).generatedAt);
  const cadence = summarizeCadence(generated);
  if (cadence) console.log(`Sampled ${cadence.count} generation gaps: ${cadence.min}–${cadence.max} ms; ${cadence.overLimit} exceeded 3000 ms. Subject to server clock stability; a sample does not establish continuous uptime.`);
  else console.log('Generation cadence inconclusive: timestamps are missing or out of order.');
  if (Number.isFinite(timing.lower)) console.log(`Worst generation-to-arrival delay is between ${Math.max(0, Math.floor(timing.lower))} and ${Math.ceil(timing.upper)} ms (including clock uncertainty).`);
  else console.log(`Timing ${timing.status}: ${timing.reason}`);
  const closed = new Promise(resolve => connected[0].once('close', resolve));
  connected[0].close();
  await closed;
  const lastSeen = [...seen[0].keys()].at(-1);
  await waitFor(() => [...seen[1].keys()].some(seq => seq >= lastSeen + 2));
  await connect(0, lastSeen);
  await waitFor(() => seen[0].has(lastSeen + 1) && seen[0].has(lastSeen + 2));
  console.log('Reconnect replay delivered both missed balls in order.');
  if (timing.status !== 'pass') throw new Error(`One-second timing ${timing.status}. ${timing.reason || 'Review the delay bounds above.'}`);
  console.log('All measured generation-to-arrival delays were below one second.');
  if (countArg && (!cadence || cadence.overLimit)) throw new Error(cadence ? 'Observed generation gaps exceeded three seconds.' : 'Generation cadence could not be verified.');
} finally {
  for (const fan of fans) fan.terminate();
}
