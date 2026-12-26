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

// Generation timestamps share the server clock, so no client clock offset is
// needed for the gaps. A clock step or missing time makes cadence inconclusive.
export function summarizeCadence(generated, limit = 3000) {
  if (generated.length < 2 || !generated.every(Number.isFinite)) return null;
  const gaps = generated.slice(1).map((time, index) => time - generated[index]);
  if (gaps.some(gap => gap < 0)) return null;
  return { count:gaps.length, min:Math.min(...gaps), max:Math.max(...gaps), overLimit:gaps.filter(gap => gap > limit).length };
}

// Only compare balls generated after all clients have caught up to the same
// snapshot. Earlier deliveries measure connection/replay time instead.
export function sharedDeliveriesAfter(maps, barrier, count) {
  if (!maps.length) return null;
  const sequences = [...maps[0].keys()].filter(seq => seq > barrier && maps.every(map => map.has(seq)));
  return sequences.length >= count ? sequences.slice(0, count) : null;
}
