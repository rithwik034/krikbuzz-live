# Krikbuzz Live

Work in progress for the India AI Open Full Stack Developer build. The demo provides a PostgreSQL-backed simulated match, live scorecards, predictions, chat and AI features. It is not yet deployed or a complete competition submission.

## Setup

1. Install Node.js 20+ and PostgreSQL, then create a database named `krikbuzz`.
2. Copy `.env.example` to `.env`, set `DATABASE_URL` and replace the JWT secret. Alternatively use `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, and `PGDATABASE` instead of `DATABASE_URL`. Do not publish `.env`.
3. Run `npm install`, then `npm run dev`. Open the Vite address printed in the terminal. The database tables and demo match are created on server startup. If the development server encounters a filesystem error, use the production build and start command below.
4. Run `npm test` for the current score calculation checks. Run `npm run build` to build the frontend; `npm start` serves that build with the API.
5. To run the opt-in integration test against the configured PostgreSQL database in PowerShell, run `$env:RUN_POSTGRES_TESTS='1'` followed by `npm run test:postgres`. It creates uniquely named temporary test records, removes them afterward, disables the simulator, and does not call the AI provider. Use a dedicated development database.
6. To test real AI moderation through the HTTP API, run `$env:RUN_PROVIDER_TESTS='1'` followed by `npm run test:provider`. This sends two synthetic messages to the configured Groq service, uses temporary database records, and removes them afterward. This consumes provider quota; use a development database and a suitable test account.
7. To check live delivery and replay for 50 clients, run `node scripts/check-live.js http://127.0.0.1:3000` while the simulator is running. After deployment, replace the address with the public HTTPS origin. The timing check compares the client clock with the database timestamp and requires synchronized clocks; run it from an appropriate network and repeat if necessary. This test does not prove availability over time.

## Feature status

- Health endpoint, demo simulator, sequenced ball history, live WebSocket feed with replay and responsive scorecard are implemented. Local PostgreSQL integration passed, including delivery of a ball to 50 connected local clients within one second. Live-host performance and deployed behavior remain unverified.
- Signup, login, prediction locking, scoring, and the leaderboard have an isolated SQL integration test using PGlite (an in-memory PostgreSQL build). The opt-in local PostgreSQL test also checks signup, login, duplicate predictions submitted concurrently, scoring, leaderboard, fail-closed chat, WebSocket replay, admin creation and admin-only simulation. The deployed app and production-scale concurrency still need testing. No default admin or test logins are created.
- Prediction submission and leaderboard are connected to the match interface. Fans can predict the upcoming over while the current over is being played; predictions lock when their target over starts. Overs are one-based; the brief's "next one" scoring is interpreted as either adjacent bucket and should be confirmed with the organisers. Full browser testing remains.
- The chat endpoint stores and broadcasts moderated messages and applies a five-per-ten-second limit. It requires a Groq API key; when moderation is unavailable, it rejects messages rather than accepting unmoderated content. The interface loads the latest 50 messages when connecting or reconnecting. One real-provider HTTP test accepted a benign message and rejected an abusive message; a real PostgreSQL test confirmed that eight simultaneous requests yielded five accepted messages and three rate-limited responses. Provider availability, broader cases and deployed behavior remain unverified.
- AI question answering returns server-calculated current-innings facts, including the top scorer. It accepts common top-scorer questions and refuses unsupported or ambiguous player questions. Simulated deliveries use fictional batter names; old deliveries without batter data cannot produce a reliable top scorer. Commentary is generated asynchronously and validated against a narrow set of delivery-only phrases; unsupported details are rejected. Older cached and stored lines are not reused or displayed unless they pass the new check. Invalid or unavailable provider responses delay commentary and are retried. Identical outcomes reuse a cached AI response to reduce free-tier usage, so lines may repeat. Four live provider examples passed; sustained availability, quotas and deployed behavior still need verification.
- The match centre loads a complete score and the latest 50 deliveries in one snapshot, then catches up via WebSocket sequence numbers.
- The demo uses fictional players and records batter and bowler details for new balls. The current-innings scorecard updates with live deliveries and retains dismissed batters. Innings with legacy deliveries missing player details show recorded figures with an incomplete-data notice. The simulator currently generates legal balls without extras.
- When an innings ends, an asynchronous AI job selects three highlights from server-calculated facts. It stores and broadcasts the selection; invalid or unavailable model responses leave the job pending for retry. A single live provider test passed; production reliability is not yet verified.
- The installable web app caches its shell and the last live scorecard for offline viewing after an initial online visit. Offline data is labelled with its saved time; private API responses are not cached. A local browser reload with the server stopped passed; installation and behavior across devices still need testing.
- Where the browser supports the Web Speech API, fans can dictate a question, review the text, then submit it. The browser requests microphone access and may send audio to its speech provider; the app does not record audio. Voice recognition and microphone permissions have not yet been tested on the deployed site or across devices.
- Not implemented yet: production deployment, full contract tests, and a 50-client load test against the live deployment. The activity interface still needs full end-to-end testing.

## Admin setup

After the database tables have been created, set `ADMIN_EMAIL`, `ADMIN_NAME` and `ADMIN_PASSWORD` in the server process environment, then run `npm run create:admin`. The password must contain at least 12 characters and no more than 72 UTF-8 bytes. The command refuses to overwrite an existing account. Supply the password privately, remove it from the environment afterward, and never commit it. An admin bearer token can call `POST /api/matches/:id/simulate`; ordinary fans receive 403.

## Reviewer test access

No shared test credentials are included in the repository. A reviewer can create a fan account using the sign-up form and then try predictions and chat. The operator can create a dedicated admin account using the process above when admin access is needed, and provide its credentials privately through the agreed submission channel. Before submission, verify what reviewer access the organisers require and provide appropriate test access without exposing personal credentials.

## AI usage log

OpenAI Codex assisted with planning, scaffolding, the live replay hub, authentication, prediction endpoints, chat moderation and history, AI match features and innings summaries, the activity interface, admin simulation, batter scoring, bounded match snapshots and SQL integration tests including real PostgreSQL checks. The participant should review each change, record additional AI usage as work progresses, and understand the code before submitting.
