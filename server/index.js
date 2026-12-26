import 'dotenv/config';
import express from 'express';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { WebSocketServer, WebSocket } from 'ws';
import { makeDelivery, makeDismissal, dismissalFromRow, summarizeBalls, runBucket, runsInCurrentOver, nextBattingState, completedOver } from './cricket.js';
import { LiveHub } from './live-hub.js';
import { createAuthRouter, requireRole } from './auth.js';
import { createPredictionRouter, scoreCompletedOver } from './predictions.js';
import { createChatRouter } from './chat.js';
import { createAskRouter, isGroundedCommentary } from './ai.js';
import { createCommentaryWorker } from './commentary-worker.js';
import { createSnapshotRouter } from './snapshot.js';
import { createSummaryWorker } from './summary-worker.js';
import { databaseOptions, preparePrivateSchema } from './database.js';
import { PLAYER_NAMES } from '../client/match-display.js';

const { Pool } = pg;
if (!process.env.DATABASE_URL && !(process.env.PGHOST && process.env.PGUSER && process.env.PGDATABASE)) {
  throw new Error('Set DATABASE_URL or the PostgreSQL connection fields; see .env.example');
}
const pool = new Pool(databaseOptions());
const root = dirname(dirname(fileURLToPath(import.meta.url)));
await preparePrivateSchema(pool);
await pool.query(await readFile(join(root, 'server/schema.sql'), 'utf8'));
const app = express();
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.use(express.json({ limit: '16kb' }));
app.use('/api/matches', createSnapshotRouter({ pool }));
app.use('/api/auth', createAuthRouter({ pool, secret: process.env.JWT_SECRET }));
app.use('/api/matches', createPredictionRouter({ pool, secret: process.env.JWT_SECRET }));
const server = createServer(app);
const sockets = new WebSocketServer({ noServer: true });
const simulating = new Set();

function ballJson(row) {
  return { type: 'ball', matchId: row.match_id, seq: Number(row.seq), innings: row.innings,
    runs: row.runs, wicket: row.wicket, legal: row.legal, batter: row.batter_name, batterRuns: row.batter_runs, bowler: row.bowler_name, dismissal: dismissalFromRow(row), generatedAt: row.generated_at, createdAt: row.created_at };
}
function send(ws, message) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}
async function history(matchId, since) {
  const { rows } = await pool.query('SELECT * FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq ASC', [matchId, since]);
  return rows.map(ballJson);
}
async function historyPage(matchId, since) {
  const { rows } = await pool.query('SELECT * FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq ASC LIMIT 500', [matchId, since]);
  return rows.map(ballJson);
}
const hub = new LiveHub({ readPage: historyPage, send });
const processCommentary = createCommentaryWorker({ pool, hub });
const processSummary = createSummaryWorker({ pool, hub });
app.use('/api/matches', createChatRouter({ pool, secret: process.env.JWT_SECRET, hub }));
app.use('/api/matches', createAskRouter({ pool }));
function parseSequence(value) {
  const n = Number(value ?? 0);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

app.get('/api/clock', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ serverTime: Date.now() });
});

app.get('/api/health', async (_req, res) => {
  try {
    const { rows } = await pool.query("SELECT MAX(created_at) AS latest, clock_timestamp() AS database_time FROM balls WHERE match_id='demo'");
    const latest = rows[0].latest;
    const simulatorEnabled = process.env.DISABLE_SIMULATOR !== '1';
    const age = latest == null ? Infinity : new Date(rows[0].database_time).getTime() - new Date(latest).getTime();
    const fresh = age >= 0 && age < 15000;
    const healthy = !simulatorEnabled || fresh;
    res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'degraded', database: 'connected', simulator: !simulatorEnabled ? 'disabled' : fresh ? 'active' : 'waiting', latestDelivery: latest });
  } catch {
    res.status(503).json({ status: 'unavailable', database: 'unavailable' });
  }
});
app.get('/api/matches', async (_req, res, next) => {
  try {
    // One SQL statement observes the innings, totals and replay cursor at the
    // same database snapshot, even when a delivery commits concurrently.
    const { rows } = await pool.query(`SELECT m.id,m.home_team,m.away_team,m.innings,
      s.runs,s.wickets,s.legal_balls,
      COALESCE((SELECT MAX(seq) FROM balls WHERE match_id=m.id),0) AS last_seq
      FROM matches m CROSS JOIN LATERAL (
        SELECT COALESCE(SUM(b.runs),0)::int AS runs,
          COUNT(*) FILTER (WHERE b.wicket)::int AS wickets,
          COUNT(*) FILTER (WHERE b.legal)::int AS legal_balls
        FROM balls b WHERE b.match_id=m.id AND b.innings=m.innings
      ) s ORDER BY m.created_at`);
    const matches = rows.map(row => {
      const runs = Number(row.runs), legalBalls = Number(row.legal_balls);
      return { id:row.id, homeTeam:row.home_team, awayTeam:row.away_team, innings:row.innings,
        score:{ runs, wickets:Number(row.wickets), legalBalls, overs:`${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
          runRate:legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0 }, lastSeq:Number(row.last_seq) };
    });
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
app.get('/api/matches/:id/commentary', async (req, res, next) => {
  try {
    const since = parseSequence(req.query.since);
    if (since === null) return res.status(400).json({ error: 'since must be a non-negative integer' });
    const { rows } = await pool.query('SELECT c.seq,c.text,b.runs,b.wicket,b.legal FROM ball_commentary c JOIN balls b ON b.match_id=c.match_id AND b.seq=c.seq WHERE c.match_id=$1 AND c.seq>$2 AND c.text IS NOT NULL ORDER BY c.seq', [req.params.id, since]);
    res.json({ commentary: rows.filter(row => isGroundedCommentary(row, row.text)).map(row => ({ seq: Number(row.seq), text: row.text })) });
  } catch (error) { next(error); }
});
app.get('/api/matches/:id/summary', async (req, res, next) => {
  try {
    const match = await pool.query('SELECT 1 FROM matches WHERE id=$1', [req.params.id]);
    if (!match.rowCount) return res.status(404).json({ error: 'Match not found' });
    const { rows } = await pool.query('SELECT innings,highlights FROM innings_summaries WHERE match_id=$1 ORDER BY innings DESC LIMIT 1', [req.params.id]);
    return res.json({ summary: rows.length ? { innings: rows[0].innings, highlights: rows[0].highlights } : null });
  } catch (error) { next(error); }
});
app.post('/api/matches/:id/simulate', requireRole({ pool, secret: process.env.JWT_SECRET, roles: ['admin'] }), async (req, res, next) => {
  try {
    const ball = await simulateBall(req.params.id);
    if (!ball) return res.status(409).json({ error: 'A delivery is already being generated' });
    return res.status(201).json({ ball });
  } catch (error) {
    if (error.code === 'MATCH_NOT_FOUND') return res.status(404).json({ error: 'Match not found' });
    next(error);
  }
});

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/ws' || !url.searchParams.get('matchId') || parseSequence(url.searchParams.get('since')) === null) {
    socket.destroy(); return;
  }
  sockets.handleUpgrade(req, socket, head, ws => sockets.emit('connection', ws, url));
});
sockets.on('connection', async (ws, url) => {
  try {
    await hub.subscribe(ws, url.searchParams.get('matchId'), parseSequence(url.searchParams.get('since')));
  } catch (err) { console.error('WebSocket replay failed:', err.message); ws.close(1011, 'Replay unavailable'); }
});

async function simulateBall(matchId = 'demo') {
  if (simulating.has(matchId)) return null;
  simulating.add(matchId);
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const match = (await client.query('SELECT * FROM matches WHERE id=$1 FOR UPDATE', [matchId])).rows[0];
    if (!match) throw Object.assign(new Error('Match not found'), { code: 'MATCH_NOT_FOUND' });
    const all = (await client.query('SELECT * FROM balls WHERE match_id=$1 AND innings=$2 ORDER BY seq', [matchId, match.innings])).rows;
    const score = summarizeBalls(all);
    let firstInnings = match.innings % 2 === 0
      ? (await client.query('SELECT COALESCE(SUM(runs),0)::int AS runs FROM balls WHERE match_id=$1 AND innings=$2', [matchId, match.innings - 1])).rows[0].runs
      : null;
    let innings = match.innings;
    let batting = { striker: match.striker_index, nonstriker: match.nonstriker_index, nextBatter: match.next_batter_index };
    if (score.legalBalls >= 120 || score.wickets >= 10 || (firstInnings !== null && score.runs > firstInnings)) {
      await client.query('INSERT INTO innings_summaries(match_id,innings) VALUES ($1,$2) ON CONFLICT (match_id,innings) DO NOTHING', [matchId, innings]);
      innings += 1;
      // When the next ball starts a chase, the just-completed innings is
      // the target even though the match row still held the previous innings.
      firstInnings = innings % 2 === 0 ? score.runs : null;
      batting = { striker: 1, nonstriker: 2, nextBatter: 3 };
    }
    const nextSeq = (await client.query('SELECT COALESCE(MAX(seq),0)+1 AS seq FROM balls WHERE match_id=$1', [matchId])).rows[0].seq;
    const generatedAt = new Date().toISOString();
    const ball = makeDelivery();
    const battingTeam = innings % 2 === 1 ? match.home_team : match.away_team;
    const batter = `${battingTeam} · ${PLAYER_NAMES[batting.striker - 1]}`;
    const legalBallsBefore = innings === match.innings ? score.legalBalls : 0;
    const bowlingTeam = innings % 2 === 1 ? match.away_team : match.home_team;
    const bowler = `${bowlingTeam} · ${PLAYER_NAMES[6 + Math.floor(legalBallsBefore / 6) % 5]}`;
    const dismissal = makeDismissal(ball, bowler, PLAYER_NAMES.map(name => `${bowlingTeam} · ${name}`));
    const nextState = nextBattingState(batting, ball, legalBallsBefore);
    await client.query('UPDATE matches SET innings=$1,striker_index=$2,nonstriker_index=$3,next_batter_index=$4 WHERE id=$5', [innings, nextState.striker, nextState.nonstriker, nextState.nextBatter, matchId]);
    const result = await client.query('INSERT INTO balls (match_id,seq,innings,runs,wicket,legal,batter_name,batter_runs,bowler_name,dismissal_type,fielder_name,generated_at,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,clock_timestamp()) RETURNING *', [matchId, nextSeq, innings, ball.runs, ball.wicket, ball.legal, batter, ball.runs, bowler, dismissal?.type ?? null, dismissal?.fielder ?? null, generatedAt]);
    await client.query('INSERT INTO ball_commentary(match_id,seq) VALUES ($1,$2)', [matchId, nextSeq]);
    const currentRuns = innings === match.innings ? score.runs : 0;
    const currentWickets = innings === match.innings ? score.wickets : 0;
    const chaseWon = firstInnings !== null && currentRuns + ball.runs > firstInnings;
    const scoredOver = completedOver(legalBallsBefore, currentWickets, ball, chaseWon);
    if (scoredOver !== null) {
      const bucket = runBucket(runsInCurrentOver(innings === match.innings ? [...all, ball] : [ball]));
      await scoreCompletedOver(client, matchId, innings, scoredOver, bucket);
    }
    await client.query('COMMIT');
    const publishedBall = ballJson(result.rows[0]);
    hub.publish(publishedBall);
    void processCommentary();
    void processSummary();
    return publishedBall;
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally { client?.release(); simulating.delete(matchId); }
}
app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not implemented' }));
if (existsSync(join(root, 'dist/index.html'))) {
  app.use(express.static(join(root, 'dist')));
  app.get('*', (_req, res) => res.sendFile(join(root, 'dist/index.html')));
}
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error:'Invalid JSON body' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error:'Request body is too large' });
  console.error('Request failed:', err.code || err.name || 'unknown');
  return res.status(500).json({ error:'Server error' });
});
server.listen(Number(process.env.PORT || 3000), () => console.log(`Krikbuzz server listening on port ${process.env.PORT || 3000}`));
if (process.env.DISABLE_SIMULATOR !== '1') {
  setInterval(() => { simulateBall().catch(err => console.error('Simulator connection error:', err.message)); }, 3000);
  setInterval(() => { void processCommentary(); }, 3000);
  setInterval(() => { void processSummary(); }, 3000);
}
