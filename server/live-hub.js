// Each connection subscribes before history is read. New deliveries are buffered
// during that read, then merged in sequence order without duplicates.
export class LiveHub {
  constructor({ readHistory, readPage, send }) {
    this.readHistory = readHistory;
    this.readPage = readPage;
    this.send = send;
    this.clients = new Set();
    this.pendingPages = new Map();
  }

  // Share only an in-flight read, not a stale cached page. Each subscriber is
  // already buffering newly published deliveries before this query begins.
  async readSharedPage(matchId, lastSeq) {
    const key = JSON.stringify([matchId, lastSeq]);
    let request = this.pendingPages.get(key);
    if (!request) {
      request = Promise.resolve().then(() => this.readPage(matchId, lastSeq));
      this.pendingPages.set(key, request);
      const remove = () => { if (this.pendingPages.get(key) === request) this.pendingPages.delete(key); };
      request.then(remove, remove);
    }
    return request;
  }

  async subscribe(socket, matchId, lastSeq) {
    const client = { socket, matchId, lastSeq, replaying: true, pending: [], pendingEvents: [], closed: false };
    this.clients.add(client);
    const remove = () => { client.closed = true; this.clients.delete(client); };
    socket.once('close', remove);
    socket.on('error', remove);
    try {
      // Read bounded pages while new deliveries are buffered. This keeps a long
      // offline history from being materialized as one array per connection.
      let replay;
      do {
        replay = this.readPage ? await this.readSharedPage(matchId, client.lastSeq) : await this.readHistory(matchId, lastSeq);
        if (client.closed) return;
        for (const ball of replay) {
          if (ball.seq > client.lastSeq) {
            this.send(socket, ball);
            client.lastSeq = ball.seq;
          }
        }
      } while (this.readPage && replay.length === 500 && !client.closed);
      for (const ball of client.pending.sort((a, b) => a.seq - b.seq)) {
        if (ball.seq > client.lastSeq) {
          this.send(socket, ball);
          client.lastSeq = ball.seq;
        }
      }
      client.pending = [];
      client.replaying = false;
      for (const event of client.pendingEvents) this.send(socket, event);
      client.pendingEvents = [];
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

  broadcast(event) {
    for (const client of this.clients) {
      if (client.closed || client.matchId !== event.matchId) continue;
      if (client.replaying) client.pendingEvents.push(event);
      else this.send(client.socket, event);
    }
  }
}
