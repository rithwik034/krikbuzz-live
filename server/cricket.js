// Runs include the runs from the bat plus any extras on the delivery.
export function summarizeBalls(balls) {
  let runs = 0, wickets = 0, legalBalls = 0;
  for (const ball of balls) {
    runs += Number(ball.runs) || 0;
    if (ball.wicket) wickets += 1;
    if (ball.legal) legalBalls += 1;
  }
  return {
    runs,
    wickets,
    legalBalls,
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    runRate: legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0,
  };
}

// The demo uses legal deliveries only initially; the scoring function also
// handles illegal deliveries so wides and no-balls can be added later.
export function makeDelivery(random = Math.random) {
  const roll = random();
  if (roll < 0.05) return { runs: 0, wicket: true, legal: true };
  if (roll < 0.35) return { runs: 0, wicket: false, legal: true };
  if (roll < 0.65) return { runs: 1, wicket: false, legal: true };
  if (roll < 0.78) return { runs: 2, wicket: false, legal: true };
  if (roll < 0.94) return { runs: 4, wicket: false, legal: true };
  return { runs: 6, wicket: false, legal: true };
}

// These simulated dismissals all credit the bowler and dismiss the striker,
// matching the simulator's existing wicket and batting-state rules.
export function makeDismissal(ball, bowler, fielders, random = Math.random) {
  if (!ball.wicket) return null;
  const roll = random();
  if (roll < 0.3) return { type: 'bowled', bowler, fielder: null };
  if (roll < 0.5) return { type: 'lbw', bowler, fielder: null };
  const eligible = fielders.filter(name => name !== bowler);
  if (!eligible.length) return { type: 'bowled', bowler, fielder: null };
  return { type: 'caught', bowler, fielder: eligible[Math.floor(random() * eligible.length)] };
}

// Old deliveries did not record a dismissal kind. Do not infer one from the
// bowler name: that would invent a detail about an existing wicket.
export function dismissalFromRow(row) {
  if (!row.wicket || !row.bowler_name || !['caught', 'bowled', 'lbw'].includes(row.dismissal_type)) return null;
  if (row.dismissal_type === 'caught' && !row.fielder_name) return null;
  return { type: row.dismissal_type, bowler: row.bowler_name, fielder: row.dismissal_type === 'caught' ? row.fielder_name : null };
}

// Each delivery is credited to the current striker before ends are swapped.
export function nextBattingState(state, ball, legalBallsBefore) {
  let { striker, nonstriker, nextBatter } = state;
  if (ball.wicket && nextBatter <= 11) { striker = nextBatter; nextBatter += 1; }
  if (ball.runs % 2 === 1) [striker, nonstriker] = [nonstriker, striker];
  if (ball.legal && (legalBallsBefore + 1) % 6 === 0) [striker, nonstriker] = [nonstriker, striker];
  return { striker, nonstriker, nextBatter };
}

export function topScorers(balls) {
  if (!balls.length) return { status: 'empty', leaders: [] };
  if (balls.some(ball => !ball.batter_name || ball.batter_runs == null || ('bowler_name' in ball && !ball.bowler_name))) return { status: 'incomplete', leaders: [] };
  const totals = new Map();
  for (const ball of balls) totals.set(ball.batter_name, (totals.get(ball.batter_name) || 0) + Number(ball.batter_runs));
  const highest = Math.max(...totals.values());
  return { status: 'complete', leaders: [...totals.entries()].filter(([, runs]) => runs === highest).sort(([a], [b]) => a.localeCompare(b)).map(([name, runs]) => ({ name, runs })) };
}

export function runBucket(runs) {
  return runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+';
}

// Interpret the brief's "next one" as either adjacent bucket; confirm with organisers.
export function predictionPoints(predicted, actual) {
  const buckets = ['0-5', '6-10', '11+'];
  const distance = Math.abs(buckets.indexOf(predicted) - buckets.indexOf(actual));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}

// An innings ending all out also ends its partial final over.
export function completedOver(legalBallsBefore, wicketsBefore, ball, chaseWon = false) {
  const overEnded = ball.legal && (legalBallsBefore + 1) % 6 === 0;
  const inningsEnded = ball.wicket && wicketsBefore + 1 >= 10;
  return overEnded || inningsEnded || chaseWon ? Math.floor(legalBallsBefore / 6) + 1 : null;
}

export function runsInCurrentOver(balls) {
  let legal = 0, runs = 0, previousWasLegal = false;
  for (const ball of balls) {
    if (previousWasLegal && legal > 0 && legal % 6 === 0) runs = 0;
    runs += Number(ball.runs) || 0;
    if (ball.legal) legal += 1;
    previousWasLegal = ball.legal;
  }
  return runs;
}
