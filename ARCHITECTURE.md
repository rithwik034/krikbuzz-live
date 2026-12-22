# Architecture

The browser reads match history over HTTP and receives new deliveries over a WebSocket. The Express service persists matches and deliveries in PostgreSQL. A single process runs the demo simulator every three seconds. When a client reconnects, it sends its last sequence number; the server registers the connection before querying history and buffers new deliveries until replay completes.

```text
React browser <---- HTTP + WebSocket ----> Express + simulator <----> PostgreSQL
```

The current design assumes one server process. Multiple processes require shared event distribution and coordinated simulator ownership. Authentication, predictions, chat and AI have not yet been implemented. The live deployment, load capacity, and reconnect behaviour have not yet been verified end-to-end.
