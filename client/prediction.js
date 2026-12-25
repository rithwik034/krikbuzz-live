export function nextPrediction(innings, legalBalls, wickets) {
  if (legalBalls >= 120 || wickets >= 10) return { innings: innings + 1, over: 1 };
  const over = Math.floor(legalBalls / 6) + 1 + (legalBalls % 6 ? 1 : 0);
  return over <= 20 ? { innings, over } : null;
}
