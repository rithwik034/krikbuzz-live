import { WebSocket } from 'ws';

const origin = new URL(process.argv[2] || 'http://127.0.0.1:3000');
if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/') {
  throw new Error('Provide an HTTP(S) origin');
}
const durationMinutes = Number(process.argv[3] || 16);
if (!Number.isFinite(durationMinutes) || durationMinutes <= 0 || durationMinutes > 60) throw new Error('Duration must be between 0 and 60 minutes');
const response = await fetch(new URL('/api/matches/demo/snapshot', origin), { signal:AbortSignal.timeout(30000) });
if (!response.ok) throw new Error(`Snapshot failed: HTTP ${response.status}`);
const initial = (await response.json()).match.lastSeq;
const url = new URL('/ws', origin);
url.protocol = origin.protocol === 'https:' ? 'wss:' : 'ws:';
url.searchParams.set('matchId', 'demo');
url.searchParams.set('since', String(initial));
const socket = new WebSocket(url);
let lastSeq = initial, pongs = 0, balls = 0, heartbeat;
const started = Date.now();
socket.on('open', () => {
  console.log(`Connected at delivery ${initial}; observing for ${durationMinutes} minutes.`);
  socket.send('ping');
  heartbeat = setInterval(() => { if (socket.readyState === WebSocket.OPEN) socket.send('ping'); }, 30000);
});
socket.on('message', raw => {
  let event;
  try { event = JSON.parse(raw.toString()); } catch { console.error('Invalid WebSocket message'); process.exitCode = 1; socket.terminate(); return; }
  if (event.type === 'pong') {
    pongs++;
    if (pongs % 10 === 0) console.log(`Still connected: ${pongs} heartbeat responses and ${balls} deliveries.`);
  }
  if (event.type === 'ball') {
    if (event.seq !== lastSeq + 1) { console.error('Missing or out-of-order delivery'); process.exitCode = 1; socket.terminate(); return; }
    lastSeq = event.seq;
    balls++;
  }
});
const timer = setTimeout(() => {
  const minimumPongs = Math.floor(durationMinutes * 60 / 30);
  console.log(`Observed ${balls} ordered deliveries and ${pongs} heartbeat responses over ${Math.round((Date.now()-started)/1000)} seconds.`);
  if (balls === 0 || pongs < minimumPongs) process.exitCode = 1;
  socket.close();
}, durationMinutes * 60000);
socket.on('close', (code, reason) => {
  clearInterval(heartbeat);
  clearTimeout(timer);
  if (Date.now() - started < durationMinutes * 60000 - 1000) {
    console.error(`Connection closed after ${Math.round((Date.now()-started)/1000)} seconds with code ${code}; observed ${balls} deliveries and ${pongs} heartbeat responses${reason.length ? `; reason: ${reason}` : ''}.`);
    process.exitCode = 1;
  }
});
socket.on('error', error => { console.error(`WebSocket error: ${error.message}`); process.exitCode = 1; clearInterval(heartbeat); clearTimeout(timer); });
