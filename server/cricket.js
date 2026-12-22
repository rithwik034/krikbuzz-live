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
