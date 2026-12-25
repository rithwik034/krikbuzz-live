import express from 'express';
import { applyScorecard, emptyScorecard } from '../client/scorecard.js';
import { summarizeBalls, dismissalFromRow } from './cricket.js';

// One statement gives the scoreboard, the replay cursor and recent balls a
// consistent database snapshot, even if the simulator commits concurrently.
export function createSnapshotRouter({ pool }) {
  const router = express.Router();
  router.get('/:id/scorecard', async (req, res, next) => {
    try {
      const value = req.query?.innings;
      if (value !== undefined && (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || Number(value) > 2147483647)) {
        return res.status(400).json({ error: 'innings must be a positive integer' });
      }
      const selected = value === undefined ? null : Number(value);
      const { rows } = await pool.query(`SELECT m.innings AS current_innings,COALESCE($2::int,m.innings) AS innings,
          m.home_team,m.away_team,b.batter_name,b.batter_runs,b.bowler_name,b.dismissal_type,b.fielder_name,b.runs,b.wicket,b.legal
        FROM matches m LEFT JOIN balls b ON b.match_id=m.id AND b.innings=COALESCE($2::int,m.innings)
        WHERE m.id=$1 ORDER BY b.seq`, [req.params.id, selected]);
      if (!rows.length) return res.status(404).json({ error: 'Match not found' });
      if (rows[0].innings > rows[0].current_innings) return res.status(404).json({ error: 'Innings not found' });
      const batters = new Map(), bowlers = new Map();
      let incomplete = false;
      for (const b of rows) {
        if (b.runs == null) continue;
        if (!b.batter_name || b.batter_runs == null || !b.bowler_name) incomplete = true;
        if (b.batter_name && b.batter_runs != null) {
          const p = batters.get(b.batter_name) || { name:b.batter_name,runs:0,balls:0,fours:0,sixes:0,out:false };
          p.runs += b.batter_runs; if (b.legal) p.balls++; if (b.batter_runs === 4) p.fours++; if (b.batter_runs === 6) p.sixes++; if (b.wicket) { p.out = true; p.dismissal = dismissalFromRow(b); } batters.set(p.name,p);
        }
        if (b.bowler_name) {
          const p = bowlers.get(b.bowler_name) || { name:b.bowler_name,runs:0,balls:0,wickets:0 };
          p.runs += b.runs; if (b.legal) p.balls++; if (b.wicket) p.wickets++; bowlers.set(p.name,p);
        }
      }
      const innings = rows[0].innings;
      res.json({ innings, currentInnings:rows[0].current_innings,
        battingTeam:innings % 2 ? rows[0].home_team : rows[0].away_team,
        score:summarizeBalls(rows.filter(ball => ball.runs != null)),
        batters:[...batters.values()], bowlers:[...bowlers.values()], incomplete });
    } catch (error) { next(error); }
  });
  router.get('/:id/snapshot', async (req, res, next) => {
    try {
      const { rows } = await pool.query(`
        WITH target AS (SELECT * FROM matches WHERE id=$1),
        score AS (
          SELECT COALESCE(SUM(b.runs),0)::int AS runs,
                 COUNT(*) FILTER (WHERE b.wicket)::int AS wickets,
                 COUNT(*) FILTER (WHERE b.legal)::int AS legal_balls
          FROM balls b JOIN target m ON b.match_id=m.id AND b.innings=m.innings
        ),
        recent AS (SELECT b.* FROM balls b JOIN target m ON b.match_id=m.id ORDER BY b.seq DESC LIMIT 50)
        SELECT m.id,m.home_team,m.away_team,m.innings,score.runs,score.wickets,score.legal_balls,
          COALESCE((SELECT MAX(seq) FROM balls WHERE match_id=m.id),0) AS last_seq,
          COALESCE((SELECT json_agg(row_to_json(recent) ORDER BY recent.seq) FROM recent),'[]'::json) AS recent_balls,
          COALESCE((SELECT json_agg(row_to_json(b) ORDER BY b.seq) FROM balls b WHERE b.match_id=m.id AND b.innings=m.innings),'[]'::json) AS innings_balls
        FROM target m CROSS JOIN score`, [req.params.id]);
      if (!rows.length) return res.status(404).json({ error: 'Match not found' });
      const row = rows[0], legalBalls = Number(row.legal_balls), runs = Number(row.runs);
      const currentBalls = row.innings_balls.map(ball => ({ seq:Number(ball.seq), innings:ball.innings, runs:ball.runs, wicket:ball.wicket, legal:ball.legal, batter:ball.batter_name, batterRuns:ball.batter_runs, bowler:ball.bowler_name, dismissal:dismissalFromRow(ball) }));
      const scorecard = currentBalls.reduce(applyScorecard, emptyScorecard(row.innings));
      scorecard.lastSeq = Number(row.last_seq);
      return res.json({ scorecard, inningsBalls: currentBalls, match: { id: row.id, homeTeam: row.home_team, awayTeam: row.away_team,
        innings: row.innings, lastSeq: Number(row.last_seq), score: { runs, wickets: Number(row.wickets), legalBalls,
          overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
          runRate: legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0 } },
        balls: row.recent_balls.map(ball => ({ type: 'ball', matchId: ball.match_id, seq: Number(ball.seq), innings: ball.innings,
          runs: ball.runs, wicket: ball.wicket, legal: ball.legal, batter: ball.batter_name, batterRuns: ball.batter_runs, bowler: ball.bowler_name, dismissal:dismissalFromRow(ball), createdAt: ball.created_at })) });
    } catch (error) { next(error); }
  });
  return router;
}
