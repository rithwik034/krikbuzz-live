# Krikbuzz Live

India AI Open Full Stack Developer demo with a PostgreSQL-backed simulated match, live scorecards, predictions, chat and AI features. Open the [public demo](https://krikbuzz-live-604n.onrender.com/) or read the [architecture](ARCHITECTURE.md) and [walkthrough](WALKTHROUGH.md).

The `supabase-integration` branch runs one Node server on Render with Supabase PostgreSQL. See [Supabase setup](deploy/SUPABASE.md). Active viewers send WebSocket heartbeats; the free service still sleeps after inactivity, so the simulator pauses until the service wakes.

## Setup

1. Install Node.js 20+ and PostgreSQL, then create a database named `krikbuzz`.
2. Copy `.env.example` to `.env`, set `DATABASE_URL`, replace the JWT secret with a random value of at least 32 characters and add `GROQ_API_KEY` for the AI features. Alternatively use `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, and `PGDATABASE` instead of `DATABASE_URL`. Keep `.env` private.
3. Run `npm install`, then `npm run dev`. Open the Vite address printed in the terminal. The database tables and demo match are created on server startup. If the development server encounters a filesystem error, use the production build and start command below.
4. Run `npm test` for the automated suite or `node --test --test-concurrency=1` on a machine with limited memory. Run `npm run build` to build the frontend. Use `npm start` to serve that build with the API.
5. To run the opt-in integration test against the configured PostgreSQL database in PowerShell, run `$env:RUN_POSTGRES_TESTS='1'` followed by `npm run test:postgres`. It creates uniquely named temporary test records, removes them afterward, disables the simulator, and does not call the AI provider. Use a dedicated development database.
6. To test real AI moderation through the HTTP API, run `$env:RUN_PROVIDER_TESTS='1'` followed by `npm run test:provider`. This sends two synthetic messages to the configured Groq service, uses temporary database records, and removes them afterward. This consumes provider quota; use a development database and a suitable test account.
7. To check live delivery and replay for 50 clients, run `node scripts/check-live.js http://127.0.0.1:3000` while the simulator is running. After deployment, replace the address with the public HTTPS origin. It measures the time from ball generation to arrival using clock-offset bounds; it reports inconclusive when uncertainty prevents a reliable decision. This test does not prove availability over time.

## Public verification

Run `node scripts/check-live.js https://krikbuzz-live-604n.onrender.com --balls=20` to measure live delivery to 50 clients after catch-up. The 26 December sample had a maximum gap of 2.409 seconds and a worst arrival delay of 399–519 ms including clock uncertainty. Both missed balls replayed in order. This is a short sample.

The production build passed. The sequential suite passed 72 tests. Four real PostgreSQL checks and the Groq moderation test passed separately. Fresh Chrome sessions loaded the site at 320, 390 and 1280 pixels, used keyboard tabs, showed the saved score offline and reconnected. The authenticated mobile flow was tested against local PostgreSQL.

## Feature status

- The health endpoint checks PostgreSQL and the freshness of the latest simulated delivery. The simulator groups innings into two-innings matches, shows a chase target and result, and starts another match after completion. Historical deliveries and sequence numbers remain intact. Free-tier sleep and outages pause the simulator.
- Signup, login, prediction locking, scoring and the leaderboard have isolated SQL integration tests. A deployed API audit exercised signup, login, predictions and chat. Production-scale concurrency still needs testing. Signup does not currently verify email ownership, and no default admin account is created.
- Predictions lock when the target over starts. A partial final over is scored when an innings ends all out or a chase is won. The first over of the next innings has a short prediction window. Overs are one-based. The app awards 10 points for an exact bucket and 3 for either adjacent bucket.
- Chat uses Groq's dedicated moderation model by default. A rate limit triggers one fallback to the general model. The server only stores and broadcasts explicitly approved messages. Each fan gets five attempts per match per ten seconds, including rejected messages and moderation failures. The interface loads the latest 50 messages on connection.
- AI question answering returns server-calculated current-innings facts, selected named-batter figures, and explicitly phrased previous-innings score, runs, wickets and top-scorer answers. It refuses unsupported, ambiguous or incomplete-data questions. Simulated deliveries use fictional batter names. Commentary is generated asynchronously and validated against recorded delivery facts; invalid or unavailable provider responses delay commentary and are retried. Identical outcomes reuse a cached AI response, so lines may repeat.
- The match centre loads a complete score and the latest 50 deliveries in one snapshot, then catches up via WebSocket sequence numbers. Reconnecting clients request missed deliveries from their last processed sequence; the server reads replay history in pages and buffers new deliveries during replay. Long outages, slow clients and simultaneous reconnects require further load testing.
- The demo uses fictional players and records batter and bowler details for new balls. The current-innings scorecard updates with live deliveries, retains dismissed batters and identifies the next striker when recorded data supports it; the feed includes player names. Innings with legacy deliveries missing player details show recorded figures with an incomplete-data notice. The simulator currently generates legal balls without extras.
- Sign-in and question requests have process-local per-IP and global limits, which reset on restart and are not shared between instances. Render and the supplied Compose setup trust one proxy hop; disable that setting for a directly exposed app and verify it for any other network topology. This is not a distributed abuse-prevention system.
- The scorecard shows recorded dismissal details for new simulated wickets, including caught, bowled and lbw. Older wickets without a recorded method are labelled "Out (details not recorded)". Player names omit their stored team prefix in the interface, and the live over view shows the current over and up to five previous overs.
- When an innings ends, an asynchronous AI job selects three highlights from server-calculated facts. It stores and broadcasts the selection; invalid or unavailable model responses leave the job pending for retry. A single live provider test passed; production reliability is not yet verified.
- The installable web app caches its shell and the last live scorecard for offline viewing after an initial online visit. Offline data is labelled with its saved time. Private API responses stay out of the cache. Offline reload and reconnection passed on the public site in Chrome.
- Where the browser supports the Web Speech API, fans can dictate a question, review the text, then submit it. The browser requests microphone access and may send audio to its speech provider; the app does not record audio. Voice recognition and microphone permissions have not yet been tested on the deployed site or across devices.
- The public demo passed a short 50-client delivery and replay check, and deployed signup, login, prediction, chat and question API checks. Complete device testing, prolonged uptime, full contract tests and larger-scale capacity testing remain outstanding.

## Admin setup

After the database tables have been created, set `ADMIN_EMAIL`, `ADMIN_NAME` and `ADMIN_PASSWORD` in the server process environment, then run `npm run create:admin`. The password must contain at least 12 characters and no more than 72 UTF-8 bytes. The command refuses to overwrite an existing account. Supply the password privately, remove it from the environment afterward, and never commit it. An admin bearer token can call `POST /api/matches/:id/simulate`; ordinary fans receive 403.

## Reviewer test access

Guests can view the match, switch scorecards and use Ask. For a fan test login, select **New here? Create an account** and enter a display name, a unique test email and a password of 8–72 UTF-8 bytes. The app signs you in immediately. Use the same email and password to sign back in. Try a prediction during the first few balls of an over, then open Chat. Admin access requires private provisioning as described above.

## AI usage log

OpenAI Codex assisted with planning, implementation, debugging, deployment, tests and documentation. Examples include the replay hub, prediction locking, scorecards, chat and match questions. Verification included competing PostgreSQL writes and a public 50-client feed test. A mobile test exposed a Groq rate limit. The dedicated moderation model passed safe and abusive samples and the repeated browser flow. Groq supplies runtime moderation, commentary, selected question classification and highlight selection. The app calculates scores and player figures from recorded balls.
