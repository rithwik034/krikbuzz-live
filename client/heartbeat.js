// Send activity only while the viewer's WebSocket is open. Render uses inbound
// WebSocket traffic to keep an actively viewed free service from idling.
export function startHeartbeat(socket, intervalMs = 30000) {
  const timer = setInterval(() => {
    if (socket.readyState === WebSocket.OPEN) socket.send('ping');
  }, intervalMs);
  return () => clearInterval(timer);
}
