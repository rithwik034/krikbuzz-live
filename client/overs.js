// `balls` may be the whole innings or a contiguous recent suffix. The total
// legal-ball count anchors the suffix to its true over instead of treating the
// first visible delivery as the first delivery of the innings.
export function groupOvers(balls, innings, totalLegalBalls, { inningsComplete = false } = {}) {
  const selected = balls.filter(ball => ball.innings === innings).slice().sort((a, b) => a.seq - b.seq);
  let legal = totalLegalBalls;
  const groups = new Map();
  for (let i = selected.length - 1; i >= 0; i--) {
    const ball = selected[i];
    if (ball.legal) legal--;
    if (legal < 0) throw new RangeError('Visible deliveries exceed the innings legal-ball count');
    const over = Math.floor(legal / 6) + 1;
    if (!groups.has(over)) groups.set(over, { over, balls: [], runs: 0, legalBalls: 0, partial: false, complete: false });
    const group = groups.get(over);
    group.balls.unshift(ball);
    group.runs += Number(ball.runs) || 0;
    if (ball.legal) group.legalBalls++;
  }
  const sorted = [...groups.values()].sort((a, b) => b.over - a.over);
  if (selected.length && legal % 6 !== 0) groups.get(Math.floor(legal / 6) + 1).partial = true;
  const activeOver = Math.floor(totalLegalBalls / 6) + 1;
  for (const group of sorted) group.complete = group.over < activeOver || (inningsComplete && group === sorted[0]);
  if (inningsComplete) return { current: null, previous: sorted };
  const current = groups.get(activeOver) || { over: activeOver, balls: [], runs: 0, legalBalls: 0, partial: false, complete: false };
  return { current, previous: sorted.filter(group => group.over !== activeOver) };
}
