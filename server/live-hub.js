// Each connection subscribes before history is read. New deliveries are buffered
// during that read, then merged in sequence order without duplicates.
export class LiveHub {
  constructor({ readHistory, send }) {
    this.readHistory = readHistory;
    this.send = send;
    this.clients = new Set();
  }

  async subscribe(socket, matchId, lastSeq) {
    const client = { socket, matchId, lastSeq, replaying: true, pending: [], closed: false };
    this.clients.add(client);
    const remove = () => { client.closed = true; this.clients.delete(client); };
    socket.once('close', remove);
    socket.on('error', remove);
    try {
      const replay = await this.readHistory(matchId, lastSeq);
      if (client.closed) return;
      for (const ball of [...replay, ...client.pending].sort((a, b) => a.seq - b.seq)) {
        if (ball.seq > client.lastSeq) {
          this.send(socket, ball);
          client.lastSeq = ball.seq;
        }
      }
      client.pending = [];
      client.replaying = false;
    } catch (error) {
      remove();
      throw error;
    }
  }

  publish(ball) {
    for (const client of this.clients) {
      if (client.closed || client.matchId !== ball.matchId) continue;
      if (client.replaying) client.pending.push(ball);
      else if (ball.seq > client.lastSeq) {
        this.send(client.socket, ball);
        client.lastSeq = ball.seq;
      }
    }
  }
}
