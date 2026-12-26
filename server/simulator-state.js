// Call after acquiring the match row lock, so predictions and simulation
// observe a consistent sequence of deliveries.
export async function readSimulatorState(client, matchId, innings) {
  const { rows } = await client.query(`
    SELECT
      COALESCE((SELECT json_agg(b ORDER BY b.seq) FROM
        (SELECT seq, runs, wicket, legal FROM balls WHERE match_id=$1 AND innings=$2) b), '[]'::json) AS deliveries,
      (SELECT COALESCE(MAX(seq),0)+1 FROM balls WHERE match_id=$1) AS next_seq,
      CASE WHEN $2::int % 2 = 0 THEN
        (SELECT COALESCE(SUM(runs),0)::int FROM balls WHERE match_id=$1 AND innings=$2::int-1)
      END AS target_runs`, [matchId, innings]);
  return rows[0];
}

// Fetch the match and its inputs in one MVCC snapshot. The atomic write later
// verifies this state under the match lock before accepting the delivery.
export async function readSimulatorContext(client, matchId) {
  const { rows } = await client.query(`
    SELECT m.*,
      COALESCE((SELECT json_agg(b ORDER BY b.seq) FROM
        (SELECT seq,runs,wicket,legal FROM balls WHERE match_id=m.id AND innings=m.innings) b), '[]'::json) AS deliveries,
      (SELECT COALESCE(MAX(seq),0)+1 FROM balls WHERE match_id=m.id) AS next_seq,
      CASE WHEN m.innings % 2 = 0 THEN
        (SELECT COALESCE(SUM(runs),0)::int FROM balls WHERE match_id=m.id AND innings=m.innings-1)
      END AS target_runs
    FROM matches m WHERE m.id=$1`, [matchId]);
  return rows[0];
}
