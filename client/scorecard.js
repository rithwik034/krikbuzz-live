export function emptyScorecard(innings, lastSeq = 0) {
  return { innings, lastSeq, batters: [], bowlers: [], incomplete: false };
}

// The simulator currently emits legal balls, no extras, and only striker wickets.
export function applyScorecard(card, ball) {
  if (ball.seq <= card.lastSeq) return card;
  const base = card.innings === ball.innings ? card : emptyScorecard(ball.innings, card.lastSeq);
  const batters = base.batters.map(player => ({ ...player }));
  const bowlers = base.bowlers.map(player => ({ ...player }));
  if (ball.batter && ball.batterRuns != null) {
    let player = batters.find(item => item.name === ball.batter);
    if (!player) { player = { name:ball.batter, runs:0, balls:0, fours:0, sixes:0, out:false }; batters.push(player); }
    player.runs += ball.batterRuns;
    if (ball.legal) player.balls++;
    if (ball.batterRuns === 4) player.fours++;
    if (ball.batterRuns === 6) player.sixes++;
    if (ball.wicket) player.out = true;
  }
  if (ball.bowler) {
    let player = bowlers.find(item => item.name === ball.bowler);
    if (!player) { player = { name:ball.bowler, runs:0, balls:0, wickets:0 }; bowlers.push(player); }
    player.runs += ball.runs; if (ball.legal) player.balls++; if (ball.wicket) player.wickets++;
  }
  return { ...base, lastSeq:ball.seq, batters, bowlers,
    incomplete:base.incomplete || !ball.batter || ball.batterRuns == null || !ball.bowler };
}
