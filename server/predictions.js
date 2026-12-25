import express from 'express';
import { requireRole } from './auth.js';
import { summarizeBalls } from './cricket.js';

export async function scoreCompletedOver(client, matchId, innings, over, bucket) {
  await client.query(`UPDATE predictions SET points = CASE
    WHEN bucket=$4 THEN 10
    WHEN ABS(array_position(ARRAY['0-5','6-10','11+']::text[], bucket) - array_position(ARRAY['0-5','6-10','11+']::text[], $4::text)) = 1 THEN 3
    ELSE 0 END
    WHERE match_id=$1 AND innings=$2 AND over_number=$3 AND points IS NULL`, [matchId, innings, over, bucket]);
}

export function createPredictionRouter({ pool, secret }) {
  const router = express.Router();
  router.get('/:id/predictions', requireRole({ pool, secret, roles: ['fan', 'admin'] }), async (req, res, next) => {
    try {
      const match = await pool.query('SELECT 1 FROM matches WHERE id=$1', [req.params.id]);
      if (!match.rowCount) return res.status(404).json({ error: 'Match not found' });
      // Only the signed-in fan's recent choices are returned; never trust a
      // user ID supplied in the URL or query string.
      const { rows } = await pool.query(`SELECT id,innings,over_number,bucket,points
        FROM predictions WHERE match_id=$1 AND user_id=$2 ORDER BY id DESC LIMIT 20`, [req.params.id, req.user.id]);
      return res.json({ predictions: rows.map(row => ({ id: Number(row.id), innings: row.innings,
        over: row.over_number, bucket: row.bucket, points: row.points })) });
    } catch (error) { next(error); }
  });
  router.post('/:id/predictions', requireRole({ pool, secret, roles: ['fan', 'admin'] }), async (req, res, next) => {
    const { innings, over, bucket } = req.body || {};
    if (!Number.isInteger(innings) || innings < 1 || !Number.isInteger(over) || over < 1 || !['0-5', '6-10', '11+'].includes(bucket)) {
      return res.status(400).json({ error: 'Provide a valid innings, one-based over and bucket' });
    }
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const result = await client.query('SELECT * FROM matches WHERE id=$1 FOR UPDATE', [req.params.id]);
      if (!result.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Match not found' }); }
      const match = result.rows[0];
      const { rows: balls } = await client.query('SELECT runs,wicket,legal FROM balls WHERE match_id=$1 AND innings=$2 ORDER BY seq', [match.id, match.innings]);
      const score = summarizeBalls(balls);
      const currentOver = Math.floor(score.legalBalls / 6) + 1;
      // During an over, fans may predict the next one. At the boundary they
      // may still predict the about-to-start over; neither may have started.
      const allowedOver = score.legalBalls % 6 === 0 && (!balls.length || balls.at(-1).legal) ? currentOver : currentOver + 1;
      let chaseComplete = false;
      if (match.innings % 2 === 0) {
        const first = await client.query('SELECT COUNT(*)::int AS ball_count,COALESCE(SUM(runs),0)::int AS runs FROM balls WHERE match_id=$1 AND innings=$2', [match.id, match.innings - 1]);
        chaseComplete = first.rows[0].ball_count > 0 && score.runs > first.rows[0].runs;
      }
      const completed = score.legalBalls >= 120 || score.wickets >= 10 || chaseComplete;
      // The next innings becomes predictable as soon as the previous one ends.
      // The match row lock serializes this check with the simulator's first ball.
      const nextInningsFirstOver = completed && innings === match.innings + 1 && over === 1;
      const currentInningsUpcomingOver = !completed && innings === match.innings && over === allowedOver && over <= 20;
      if (!nextInningsFirstOver && !currentInningsUpcomingOver) {
        await client.query('ROLLBACK'); return res.status(409).json({ error: 'Predictions are locked for this over' });
      }
      const inserted = await client.query('INSERT INTO predictions (match_id,user_id,innings,over_number,bucket) VALUES ($1,$2,$3,$4,$5) RETURNING id,innings,over_number,bucket,points', [match.id, req.user.id, innings, over, bucket]);
      await client.query('COMMIT');
      return res.status(201).json({ prediction: inserted.rows[0] });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      if (error.code === '23505') return res.status(409).json({ error: 'You already predicted this over' });
      next(error);
    } finally { client?.release(); }
  });
  router.get('/:id/leaderboard', async (req, res, next) => {
    try {
      const match = await pool.query('SELECT 1 FROM matches WHERE id=$1', [req.params.id]);
      if (!match.rowCount) return res.status(404).json({ error: 'Match not found' });
      const { rows } = await pool.query('SELECT u.id,u.name,COALESCE(SUM(p.points),0)::int AS points FROM predictions p JOIN users u ON u.id=p.user_id WHERE p.match_id=$1 GROUP BY u.id,u.name ORDER BY points DESC,u.name ASC,u.id ASC', [req.params.id]);
      res.json({ leaderboard: rows.map(row => ({ ...row, id: Number(row.id) })) });
    } catch (error) { next(error); }
  });
  return router;
}
