// Bounded, process-local limits for this single-instance deployment. The
// aggregate budget also protects the free AI quota when many IPs are used.
export function rateLimit({ limit, windowMs, globalLimit = limit * 10, maxClients = 10000 }) {
  const clients = new Map();
  let total = { count: 0, expires: 0 };
  return (req, res, next) => {
    const now = Date.now();
    if (now >= total.expires) total = { count: 0, expires: now + windowMs };
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    let client = clients.get(ip);
    if (!client || now >= client.expires) {
      if (clients.size >= maxClients) {
        for (const [key, value] of clients) if (value.expires <= now) clients.delete(key);
        if (clients.size >= maxClients) {
          res.set('Retry-After', String(Math.ceil(windowMs / 1000)));
          return res.status(429).json({ error: 'Too many requests. Please try again later.' });
        }
      }
      client = { count: 0, expires: now + windowMs };
      clients.set(ip, client);
    }
    if (client.count >= limit || total.count >= globalLimit) {
      const expires = client.count >= limit ? client.expires : total.expires;
      res.set('Retry-After', String(Math.max(1, Math.ceil((expires - now) / 1000))));
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }
    client.count++; total.count++;
    next();
  };
}
