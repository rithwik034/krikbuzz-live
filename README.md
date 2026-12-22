# Krikbuzz Live

Work in progress for the India AI Open Full Stack Developer build. This initial milestone provides a PostgreSQL-backed demo match, score calculation, a React match centre, and WebSocket catch-up after reconnecting. It is not yet a complete competition submission.

## Setup

1. Install Node.js 20+ and PostgreSQL, then create a database named `krikbuzz`.
2. Copy `.env.example` to `.env`, set `DATABASE_URL` and replace the JWT secret. Do not publish `.env`.
3. Run `npm install`, then `npm run dev`. Open the Vite address printed in the terminal. The database tables and demo match are created on server startup. In the current Codex sandbox, the Vite development server reported a filesystem access error during dependency optimization; a production build succeeded. The local database connection and full live flow still need verification.
4. Run `npm test` for the current score calculation checks. Run `npm run build` to build the frontend; `npm start` serves that build with the API.

## Feature status

- Implemented, pending full database integration testing: health endpoint, demo simulator, sequenced ball history, live WebSocket feed with replay, basic responsive scorecard. Replay is covered by unit tests, and a local test sends 20 events to 50 actual WebSocket clients. This does not establish live-host performance or database correctness.
- Not implemented yet: sign up/login, roles, predictions, leaderboard, chat, moderation, AI commentary and questions, production deployment, full contract tests, and 50-client load test. Test logins do not exist yet.

## AI usage log

OpenAI Codex assisted with the initial planning and scaffolding, the live replay hub, and the automated tests. The participant should review each change, record additional AI usage as work progresses, and understand the code before submitting.
