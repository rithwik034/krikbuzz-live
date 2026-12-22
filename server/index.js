import 'dotenv/config';
import express from 'express';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { WebSocketServer, WebSocket } from 'ws';
import { makeDelivery, summarizeBalls } from './cricket.js';

const { Pool } = pg;
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required; see .env.example');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const root = dirname(dirname(fileURLToPath(import.meta.url)));
await pool.query(await readFile(join(root, 'server/schema.sql'), 'utf8'));
const app = express();
app.use(express.json({ limit: '16kb' }));
const server = createServer(app);
const sockets = new WebSocketServer({ noServer: true });
const clients = new Set();
let simulatorBusy = false;

function ballJson(row) {
  return { type: 'ball', matchId: row.match_id, seq: Number(row.seq), innings: row.innings,
    runs: row.runs, wicket: row.wicket, legal: row.legal, createdAt: row.created_at };
}
function send(ws, message) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}
function publish(ball) {
  for (const client of clients) {
    if (client.matchId !== ball.matchId) continue;
    if (client.replaying) client.pending.push(ball);
    else if (ball.seq > client.lastSeq) { send(client.ws, ball); client.lastSeq = ball.seq; }
  }
}
async function history(matchId, since) {
  const { rows } = await pool.query('SELECT * FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq ASC', [matchId, since]);
  return rows.map(ballJson);
}
function parseSequence(value) {
  const n = Number(value ?? 0);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/api/matches', async (_req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM matches ORDER BY created_at');
    const matches = await Promise.all(rows.map(async row => {
      const balls = (await history(row.id, 0)).filter(ball => ball.innings === row.innings);
      return { id: row.id, homeTeam: row.home_team, awayTeam: row.away_team, innings: row.innings,
        score: summarizeBalls(balls), lastSeq: balls.at(-1)?.seq ?? 0 };
    }));
    res.json({ matches });
  } catch (err) { next(err); }
});
app.get('/api/matches/:id/balls', async (req, res, next) => {
  try {
    const since = parseSequence(req.query.since);
    if (since === null) return res.status(400).json({ error: 'since must be a non-negative integer' });
    const match = await pool.query('SELECT 1 FROM matches WHERE id=$1', [req.params.id]);
    if (!match.rowCount) return res.status(404).json({ error: 'Match not found' });
    res.json({ balls: await history(req.params.id, since) });
  } catch (err) { next(err); }
});

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/ws' || !url.searchParams.get('matchId') || parseSequence(url.searchParams.get('since')) === null) {
    socket.destroy(); return;
  }
  sockets.handleUpgrade(req, socket, head, ws => sockets.emit('connection', ws, url));
});
sockets.on('connection', async (ws, url) => {
  const client = { ws, matchId: url.searchParams.get('matchId'), lastSeq: parseSequence(url.searchParams.get('since')), replaying: true, pending: [] };
  clients.add(client);
  ws.on('close', () => clients.delete(client));
  ws.on('error', () => clients.delete(client));
  try {
    const replay = await history(client.matchId, client.lastSeq);
    // Subscribe before querying; then merge and deduplicate messages produced during replay.
    for (const ball of [...replay, ...client.pending].sort((a, b) => a.seq - b.seq)) {
      if (ball.seq > client.lastSeq) { send(ws, ball); client.lastSeq = ball.seq; }
    }
    client.pending = [];
    client.replaying = false;
  } catch (err) { console.error('WebSocket replay failed:', err.message); ws.close(1011, 'Replay unavailable'); }
});

async function simulateBall() {
  if (simulatorBusy) return;
  simulatorBusy = true;
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const match = (await client.query('SELECT * FROM matches WHERE id=$1 FOR UPDATE', ['demo'])).rows[0];
    const all = (await client.query('SELECT * FROM balls WHERE match_id=$1 AND innings=$2 ORDER BY seq', ['demo', match.innings])).rows;
    const score = summarizeBalls(all);
    let innings = match.innings;
    if (score.legalBalls >= 120 || score.wickets >= 10) {
      innings += 1;
      await client.query('UPDATE matches SET innings=$1 WHERE id=$2', [innings, 'demo']);
    }
    const nextSeq = (await client.query('SELECT COALESCE(MAX(seq),0)+1 AS seq FROM balls WHERE match_id=$1', ['demo'])).rows[0].seq;
    const ball = makeDelivery();
    const result = await client.query('INSERT INTO balls (match_id,seq,innings,runs,wicket,legal) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', ['demo', nextSeq, innings, ball.runs, ball.wicket, ball.legal]);
    await client.query('COMMIT');
    publish(ballJson(result.rows[0]));
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('Simulator failed:', err.message);
  } finally { client?.release(); simulatorBusy = false; }
}
app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not implemented' }));
if (existsSync(join(root, 'dist/index.html'))) {
  app.use(express.static(join(root, 'dist')));
  app.get('*', (_req, res) => res.sendFile(join(root, 'dist/index.html')));
}
app.use((err, _req, res, _next) => { console.error(err); res.status(500).json({ error: 'Server error' }); });
server.listen(Number(process.env.PORT || 3000), () => console.log(`Krikbuzz server listening on port ${process.env.PORT || 3000}`));
setInterval(() => { simulateBall().catch(err => console.error('Simulator connection error:', err.message)); }, 3000);
