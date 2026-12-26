# Krikbuzz Live walkthrough notes

Use these notes to study the actual code before the interview. The match and player names are simulated. The demo is deployed at https://krikbuzz-live-604n.onrender.com/ using Render and Supabase.

## What the app does

The simulator targets a new run every 2.4 seconds to provide headroom for variable database latency; network stalls can still delay deliveries. The continuous stream is presented as a series of two-innings matches; a chase finishes when the target is reached, and a new match follows. Previously recorded deliveries are retained and older chases are not rewritten. Fans can follow the score and scorecards, predict a future over, use moderated chat, and ask questions about recorded match data. Optional features include three AI-selected innings highlights, a saved offline scorecard and browser-supported voice input.

## How a ball reaches fans

1. `server/index.js` reads the match and its deliveries in one query, then computes the next ball. The PostgreSQL function in `server/schema.sql` locks the match row and checks the sequence and batting state. If the state is still current, it saves the ball, queues commentary and any innings summary, and settles eligible predictions in one transaction.
2. After the transaction commits, the server sends the ball through `server/live-hub.js` to connected fans. The React interface applies each new sequence number once.
3. The browser begins with a snapshot from `server/snapshot.js`: it includes the full current score, current scorecard, latest 50 balls and the latest sequence number.

## How reconnect catches missed balls

The WebSocket URL includes the last sequence number the client has seen. The hub registers the connection before reading missing history in pages, buffers balls that arrive during the database reads, then sends the replay and buffered balls in order without duplicates. Sequence numbers remain increasing for the demo. The initial snapshot bootstraps the client; on reconnect, it retains the last processed sequence and requests the missed balls. A saved offline snapshot can also supply the starting cursor. Long outages, slow clients and many simultaneous reconnects need further memory and load testing.

## How predictions are protected

`server/predictions.js` checks authentication and locks the match row while checking and saving a prediction. A fan may predict an upcoming over, but not one that has started. Once an innings ends, fans can predict the next innings' first over until its first delivery starts; at the simulator's approximately 2.4-second schedule, this window is short. A database uniqueness constraint prevents a second prediction by the same fan for that innings and over. The simulator scores predictions after the sixth legal ball or when an innings ends all out or with a winning chase partway through an over: 10 points for the exact bucket and 3 for an adjacent bucket. A signed-in fan can see recent personal choices and points. The brief's wording for the 3-point case should be confirmed with the organisers.

## How chat and accounts work

Passwords are hashed with bcrypt; the app issues signed JWT tokens and looks up each account's current role on the server. Admin-only simulation checks the stored role. Chat messages go through Groq moderation before storage. If moderation is unavailable, the server rejects the message. It uses a short locked database transaction to enforce at most five valid message attempts per ten seconds per user and match, including concurrent requests; rejected messages and moderation failures count toward that limit.

Authentication and match-question requests also have per-IP and global limits. These are held in the single server process, reset on restart and are not shared across replicas. Render and the Compose setup trust one proxy hop; trusted-proxy settings must match the real network topology. Account signup does not verify email ownership.

## How the AI is grounded

For supported questions, the app derives numbers from stored balls. The model can classify a limited set of team-score questions; the server checks the question against allowed intent patterns and builds the actual answer. Clearly recognized score questions fall back to their known meaning if the model is unavailable. Selected named-batter questions and explicitly phrased previous-innings questions use recorded figures. Unsupported or ambiguous questions are refused. Top scorers and batter figures are withheld when needed data is incomplete. Natural-language coverage remains limited.

Commentary is generated in the background. A validator permits only short statements supported by the delivery's recorded runs and wicket data; it rejects unsupported player, shot and direction claims. A valid line can be reused for identical delivery facts. If the provider is unavailable or its output fails validation, commentary waits for retry and the score keeps updating.

When an innings ends, an asynchronous job computes candidate facts such as score, wickets and recorded scoring deliveries. The model selects three different candidates; the server displays its own fact text, never an invented model sentence. Failed jobs remain pending. `server/summary-worker.js` implements this feature.

## Offline and voice features

The service worker caches the app shell, not private API responses. After an online visit, the browser stores the most recent public scorecard locally. If the server is unreachable, the interface shows the saved time and identifies the score as offline. Supported browsers can use microphone input to fill a question; the fan reviews the text before submitting. Microphone access is requested by the browser and the speech provider may process the audio.

## Tests and limits

The public link passed a short 50-client delivery and ordered replay check, and signup, login, prediction, chat and selected questions were exercised through the deployed API. `scripts/check-live.js` measures generation-to-arrival timing with bounded clock uncertainty and can report an inconclusive result. Sustained public performance, Docker container startup and actual-device testing still need verification.

One server process owns the simulator, replay hub and background workers. Running multiple uncoordinated instances would duplicate deliveries and fail to distribute events across all fans. At much larger scale, use coordinated simulator/job ownership, shared event distribution such as Redis, pooled database connections, capacity tests and monitoring. The current design is not proven at 100,000 users. A failed AI commentary request can delay later pending commentary while retries back off, and provider quota and availability remain risks. The offline and voice features also need device-level testing.

Active viewers send WebSocket heartbeats, but Render's free service sleeps after inactivity and pauses the simulator. Free-tier quotas and service uptime need monitoring; a successful test does not prove availability until the submission deadline. OpenAI Codex helped write and test the app; review the repository and understand the code before submitting.
