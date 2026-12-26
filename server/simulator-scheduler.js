// Start the next run relative to the previous start, rather than letting an
// interval skip a whole tick while a slow database transaction is running.
// Network outages can still interrupt the intended cadence.
export function startSimulatorScheduler({ simulate, onError = () => {}, intervalMs = 2400,
  minDelayMs = 250, retryDelayMs = 2400, now = () => performance.now(),
  setTimer = setTimeout, clearTimer = clearTimeout }) {
  let stopped = false;
  let timer;
  async function tick() {
    if (stopped) return;
    const started = now();
    let delay;
    try {
      const result = await simulate();
      // A separate admin-triggered simulation may already hold the match.
      delay = result === null ? minDelayMs : Math.max(minDelayMs, intervalMs - (now() - started));
    } catch (error) {
      onError(error);
      delay = retryDelayMs;
    }
    if (!stopped) timer = setTimer(tick, delay);
  }
  timer = setTimer(tick, intervalMs);
  return () => { stopped = true; clearTimer(timer); };
}
