import { selectSummaryHighlights } from './ai.js';
import { summarizeBalls, topScorers } from './cricket.js';

export function summaryFacts(team, balls) {
  const score = summarizeBalls(balls);
  const leaders = topScorers(balls);
  const facts = [
    `${team} scored ${score.runs} runs in ${score.overs} overs.`,
    `${score.wickets} wickets fell during the innings.`,
    `${balls.filter(ball => ball.runs === 4).length} deliveries produced four runs.`,
    `${balls.filter(ball => ball.runs === 6).length} deliveries produced six runs.`,
  ];
  if (leaders.status === 'complete') facts.push(`Top scorer${leaders.leaders.length > 1 ? 's' : ''}: ${leaders.leaders.map(player => `${player.name} (${player.runs})`).join(', ')}.`);
  return facts;
}

export function createSummaryWorker({ pool, hub, select = selectSummaryHighlights, available = () => !!process.env.GROQ_API_KEY }) {
  let busy = false, retryAfter = 0;
  return async function processSummary() {
    if (busy || !available() || Date.now() < retryAfter) return;
    busy = true;
    try {
      const jobs = await pool.query('SELECT s.match_id,s.innings,m.home_team,m.away_team FROM innings_summaries s JOIN matches m ON m.id=s.match_id WHERE s.highlights IS NULL ORDER BY s.created_at LIMIT 1');
      if (!jobs.rows.length) return;
      const job = jobs.rows[0];
      const balls = (await pool.query('SELECT runs,wicket,legal,batter_name,batter_runs,bowler_name FROM balls WHERE match_id=$1 AND innings=$2 ORDER BY seq', [job.match_id, job.innings])).rows;
      if (!balls.length) throw new Error('EMPTY_INNINGS');
      const facts = summaryFacts(job.innings % 2 ? job.home_team : job.away_team, balls);
      const highlights = await select(facts);
      if (!Array.isArray(highlights) || highlights.length !== 3 || new Set(highlights).size !== 3 || highlights.some(line => !facts.includes(line))) throw new Error('INVALID_SUMMARY');
      const saved = await pool.query('UPDATE innings_summaries SET highlights=$1::jsonb WHERE match_id=$2 AND innings=$3 AND highlights IS NULL RETURNING innings', [JSON.stringify(highlights), job.match_id, job.innings]);
      if (saved.rowCount) hub.broadcast({ type:'summary', matchId:job.match_id, innings:job.innings, highlights });
    } catch { retryAfter = Date.now() + 60000; console.error('Innings summary is temporarily unavailable; retrying later.'); }
    finally { busy = false; }
  };
}
