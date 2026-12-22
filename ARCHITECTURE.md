# Architecture

The browser reads match history over HTTP and receives new deliveries over a WebSocket. The Express service persists matches and deliveries in PostgreSQL. A single process runs the demo simulator every three seconds. When a client reconnects, it sends its last sequence number; the server registers the connection before querying history and buffers new deliveries until replay completes.

```text
React browser <---- HTTP + WebSocket ----> Express + simulator <----> PostgreSQL
```

The current design assumes one server process. Multiple processes require shared event distribution and coordinated simulator ownership. Tests cover replay and 50 local WebSocket clients; this does not establish live-host performance. Authentication hashes passwords and checks database roles. Prediction submissions lock the match row; a real PostgreSQL test covers concurrent duplicate predictions. Commentary jobs are persisted alongside balls; a worker retries failures and reuses one AI-generated line per identical ball outcome to reduce calls. This can produce repetitive commentary, and factual quality and sustained free-tier availability remain to be evaluated. Admin setup and full deployment remain unfinished.
