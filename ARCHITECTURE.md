# Architecture

The browser reads match history over HTTP and receives new deliveries over a WebSocket. The Express service persists matches and deliveries in PostgreSQL. A single process runs the demo simulator every three seconds. When a client reconnects, it sends its last sequence number; the server registers the connection before querying history and buffers new deliveries until replay completes.

```text
React browser <---- HTTP + WebSocket ----> Express + simulator <----> PostgreSQL
```

The current design assumes one server process. Multiple processes require shared event distribution and coordinated simulator ownership. Tests cover replay and 50 local WebSocket clients; this does not establish live-host performance. Authentication hashes passwords and checks database roles. Prediction submissions lock the match row; a real PostgreSQL test covers concurrent duplicate predictions. Commentary jobs are persisted alongside balls; a worker retries failures and reuses one AI-generated line per identical ball outcome to reduce calls. This can produce repetitive commentary, and factual quality and sustained free-tier availability remain to be evaluated. Admin setup and full deployment remain unfinished.

## Data and AI

PostgreSQL stores users, matches, sequenced balls, predictions, chat, commentary and innings summaries. Each delivery is committed with its sequence and a commentary job before it is sent to connected clients. Predictions reference the innings and over and are scored after that over finishes; unique constraints prevent duplicate predictions. The scoreboard and scorecards are derived from stored deliveries.

Indexes support current-innings ball reads, pending commentary, unscored predictions and recent per-user chat checks as the demo history grows. Indexes improve access paths but do not establish production capacity; query plans and performance should be measured on the deployed database.

At an innings transition, the server queues a summary in the same transaction. A separate worker computes candidate facts from stored balls and asks the model to select three. The application accepts only distinct valid selections and publishes the server-written facts. Failed jobs remain pending for retry and do not delay the live ball. One process owns the worker; multi-instance production use would need coordinated job claims and shared broadcasts.
