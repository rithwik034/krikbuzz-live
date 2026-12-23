// Incremental updates start from a server snapshot, not from the bounded feed.
export function applyBall(match, ball) {
  if (!match || ball.seq <= match.lastSeq) return match;
  const previous = match.innings === ball.innings ? match.score : { runs: 0, wickets: 0, legalBalls: 0 };
  const runs = previous.runs + ball.runs;
  const wickets = previous.wickets + (ball.wicket ? 1 : 0);
  const legalBalls = previous.legalBalls + (ball.legal ? 1 : 0);
  return { ...match, innings: ball.innings, lastSeq: ball.seq,
    score: { runs, wickets, legalBalls, overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
      runRate: legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0 } };
}
