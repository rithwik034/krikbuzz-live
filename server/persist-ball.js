// The match row is already locked by the caller's transaction. Store the
// delivery, queue its commentary, and score a completed over in one database
// round trip; publish to fans only after that transaction commits.
export async function persistDelivery(client, { matchId, innings, nextState, seq, ball, batter, bowler, dismissal, generatedAt, scoredOver, bucket }) {
  const { rows } = await client.query(`
    WITH updated_match AS (
      UPDATE matches SET innings=$2, striker_index=$3, nonstriker_index=$4, next_batter_index=$5
      WHERE id=$1 RETURNING id
    ), new_ball AS (
      INSERT INTO balls (match_id,seq,innings,runs,wicket,legal,batter_name,batter_runs,bowler_name,dismissal_type,fielder_name,generated_at,created_at)
      SELECT id,$6,$2,$7,$8,$9,$10,$7,$11,$12,$13,$14,clock_timestamp() FROM updated_match
      RETURNING *
    ), queued AS (
      INSERT INTO ball_commentary(match_id,seq) SELECT match_id,seq FROM new_ball RETURNING seq
    ), scored AS (
      UPDATE predictions SET points = CASE
        WHEN bucket=$16::text THEN 10
        WHEN ABS(array_position(ARRAY['0-5','6-10','11+']::text[], bucket) - array_position(ARRAY['0-5','6-10','11+']::text[], $16::text)) = 1 THEN 3
        ELSE 0 END
      WHERE match_id=$1 AND innings=$2 AND over_number=$15::int AND points IS NULL
        AND EXISTS (SELECT 1 FROM new_ball)
      RETURNING id
    )
    SELECT * FROM new_ball`, [matchId, innings, nextState.striker, nextState.nonstriker, nextState.nextBatter,
      seq, ball.runs, ball.wicket, ball.legal, batter, bowler, dismissal?.type ?? null,
      dismissal?.fielder ?? null, generatedAt, scoredOver, bucket]);
  if (rows.length !== 1) throw new Error('Match not found while storing delivery');
  return rows[0];
}

// A single autocommitted SQL statement locks, checks and stores the delivery,
// including prediction settlement and any completed-innings summary job.
export async function persistDeliveryAtomic(client, { matchId, expected, innings, nextState, seq, ball, batter, bowler, dismissal, generatedAt, scoredOver, bucket }) {
  const { rows } = await client.query(`SELECT * FROM store_simulated_delivery(
    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`, [
    matchId, expected.innings, expected.striker_index, expected.nonstriker_index, expected.next_batter_index,
    seq, innings, nextState.striker, nextState.nonstriker, nextState.nextBatter,
    ball.runs, ball.wicket, ball.legal, batter, bowler, dismissal?.type ?? null,
    dismissal?.fielder ?? null, generatedAt, scoredOver, bucket,
  ]);
  if (rows.length !== 1) throw new Error('Match not found while storing delivery');
  return rows[0];
}
