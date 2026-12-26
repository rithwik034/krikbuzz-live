// Each server clock sample occurred somewhere between the client's request
// and response. Intersect those bounds; do not assume symmetric latency.
export function assessTiming(samples, deliveries, maxSpread, limit = 1000) {
  if (maxSpread >= limit) return { status:'fail', reason:'Client arrival spread exceeded the limit.' };
  if (samples.length < 2 || !deliveries.length) return { status:'inconclusive', reason:'Not enough timing data.' };
  if (samples.some(s => !Number.isFinite(s.server) || !Number.isFinite(s.start) || !Number.isFinite(s.end) || s.end < s.start)) {
    return { status:'inconclusive', reason:'Invalid clock sample.' };
  }
  const first = samples[0], last = samples.at(-1);
  const stable = (wall, mono) => Number.isFinite(mono) && Math.abs((wall - first.start) - (mono - first.monoStart)) <= 50;
  if (!Number.isFinite(first.monoStart) || !stable(last.end, last.monoEnd) || deliveries.some(item => !stable(item.at, item.mono))) {
    return { status:'inconclusive', reason:'The client clock changed during the test.' };
  }
  // Allow 1 ms for JavaScript timestamp precision.
  const low = Math.max(...samples.map(s => s.server - s.end - 1));
  const high = Math.min(...samples.map(s => s.server - s.start + 1));
  if (low > high) return { status:'inconclusive', reason:'Clock samples are inconsistent.' };
  if (deliveries.some(item => !Number.isFinite(item.generatedAt) || item.at - item.generatedAt + high < 0)) {
    return { status:'inconclusive', reason:'Delivery and clock samples are inconsistent.' };
  }
  const lower = Math.max(...deliveries.map(item => item.at - item.generatedAt + low));
  const upper = Math.max(...deliveries.map(item => item.at - item.generatedAt + high));
  return { status:lower >= limit ? 'fail' : upper < limit ? 'pass' : 'inconclusive', lower, upper, offsetLow:low, offsetHigh:high };
}
