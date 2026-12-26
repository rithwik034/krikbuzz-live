# Architecture

The React client loads a snapshot over HTTP and receives new deliveries over a WebSocket. One Express process on Render runs the simulator and targets a ball every 2.4 seconds. Supabase PostgreSQL stores the match history. On reconnect, the browser sends its last sequence number. The hub subscribes the client before reading missing balls in pages, buffers new deliveries and sends them in order without duplicates.

```text
React browser <--- HTTP + WebSocket ---> Render: Express, simulator, hub
                                               |               |
                                        Supabase Postgres     Groq
                                        match and user data   moderation, Q&A,
                                                              commentary, highlights
```

One server owns the simulator, WebSocket connections and background jobs. This keeps ordering simple. At 100,000 viewers, connection memory, outbound traffic and simultaneous reconnects would strain that process. Each viewer also requests leaderboard data on each ball. I would share leaderboard updates, run multiple hubs with Redis pub/sub and coordinate a single simulator owner. PostgreSQL would remain the source for replay after a missed broadcast.

The public 50-client check covered 20 live deliveries and two missed balls. The slowest delivery was within 519 ms in that run. Earlier runs showed network variability. Render's free service sleeps when idle, pausing the simulator. Active viewers send heartbeats.

## Data and AI

Users have bcrypt password hashes and server-checked roles. The match row tracks innings and batting order. Balls use a composite key of match ID and sequence number. Predictions are unique per fan, match, innings and over. Chat records reference the match and user. Commentary jobs reference a ball, and summaries reference a match and innings.

The simulator reads the current state, generates a ball and calls `store_simulated_delivery`. PostgreSQL locks the match and checks the expected sequence and batting state. It writes the ball, queues commentary, settles completed overs and queues any innings summary in one transaction. The server broadcasts only after success. Prediction submissions take the same lock so a fan cannot submit after an over starts.

Groq moderates chat before storage. The dedicated moderation model has a separate quota from the main model. A rate limit triggers one fallback request, and messages require an explicit approval. The assistant calculates statistics from stored balls and refuses unsupported questions. Commentary uses validated lines cached by delivery outcome, which saves requests but can repeat phrasing.

Indexes support current-innings ball reads, pending commentary, unscored predictions and recent per-user chat checks as the demo history grows. Indexes improve access paths but do not establish production capacity; query plans and performance should be measured on the deployed database.

At an innings transition, the server queues a summary in the same transaction. A separate worker computes candidate facts from stored balls and asks the model to select three. The application accepts only distinct valid selections and publishes the server-written facts. Failed jobs remain pending for retry and do not delay the live ball. One process owns the worker; multi-instance production use would need coordinated job claims and shared broadcasts.
