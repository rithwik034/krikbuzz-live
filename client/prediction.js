export function nextPrediction(innings, legalBalls, wickets, runs = 0, matchTarget = null) {
  const chaseComplete = innings % 2 === 0 && matchTarget != null && runs >= matchTarget;
  if (legalBalls >= 120 || wickets >= 10 || chaseComplete) return { innings: innings + 1, over: 1 };
  const over = Math.floor(legalBalls / 6) + 1 + (legalBalls % 6 ? 1 : 0);
  return over <= 20 ? { innings, over } : null;
}
