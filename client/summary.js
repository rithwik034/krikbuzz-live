// A delayed HTTP response must not replace newer or completed WebSocket data.
export function mergeSummary(previous, incoming) {
  if (!incoming) return previous;
  if (!previous || incoming.innings > previous.innings) return incoming;
  if (incoming.innings < previous.innings) return previous;
  if (previous.highlights && !incoming.highlights) return previous;
  return incoming;
}
