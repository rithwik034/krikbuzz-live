# Architecture

The browser reads match history over HTTP and receives new deliveries over a WebSocket. The Express service persists matches and deliveries in PostgreSQL. A single process runs the demo simulator every three seconds. When a client reconnects, it sends its last sequence number; the server registers the connection before querying history and buffers new deliveries until replay completes.

```text
React browser <---- HTTP + WebSocket ----> Express + simulator <----> PostgreSQL
```

The current design assumes one server process. Multiple processes require shared event distribution and coordinated simulator ownership. The replay hub is tested for events arriving during a history query, deduplication, and fan isolation. Tests use 50 local WebSocket clients; one smoke test connected all clients to the running server with real local PostgreSQL. This does not establish live-host performance. Authentication hashes passwords and checks roles from the database; signup and login were checked against local PostgreSQL with a temporary test user. Prediction submissions lock the match row, so an over cannot start during a submission; scoring runs in the simulator transaction. The prediction SQL also has an isolated PGlite integration test, but concurrent PostgreSQL transactions and the live leaderboard UI still need testing. Admin setup, chat and AI remain unfinished.
