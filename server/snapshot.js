import express from 'express';

// One statement gives the scoreboard, the replay cursor and recent balls a
// consistent database snapshot, even if the simulator commits concurrently.
export function createSnapshotRouter({ pool }) {
  const router = express.Router();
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
          COALESCE((SELECT json_agg(row_to_json(recent) ORDER BY recent.seq) FROM recent),'[]'::json) AS recent_balls
        FROM target m CROSS JOIN score`, [req.params.id]);
      if (!rows.length) return res.status(404).json({ error: 'Match not found' });
      const row = rows[0], legalBalls = Number(row.legal_balls), runs = Number(row.runs);
      return res.json({ match: { id: row.id, homeTeam: row.home_team, awayTeam: row.away_team,
        innings: row.innings, lastSeq: Number(row.last_seq), score: { runs, wickets: Number(row.wickets), legalBalls,
          overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
          runRate: legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0 } },
        balls: row.recent_balls.map(ball => ({ type: 'ball', matchId: ball.match_id, seq: Number(ball.seq), innings: ball.innings,
          runs: ball.runs, wicket: ball.wicket, legal: ball.legal, batter: ball.batter_name, batterRuns: ball.batter_runs, createdAt: ball.created_at })) });
    } catch (error) { next(error); }
  });
  return router;
}
