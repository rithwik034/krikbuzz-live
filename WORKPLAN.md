# Remaining work

Goal: meet the India AI Open mandatory requirements first, then add useful extras without compromising the live demo. Keep the project free to run and retain actual dated commits.

1. Verify authentication, prediction locking and scoring, chat moderation, API responses and reconnect replay against PostgreSQL. Fix observed failures.
2. Add an AI innings summary with three highlights, grounded in stored deliveries, generated asynchronously and persisted. Test provider failures and incomplete player data.
3. Improve the match interface and check mobile, keyboard, loading and error states. Retain the always-live demo required by the brief.
4. Run local tests, a production build, local PostgreSQL integration and a local 50-client WebSocket test. Record results and limitations.
5. Prepare free deployment: assess Oracle signup and capacity, document configuration and keep secrets private. Account creation may require the participant and cannot be completed while they are away.
6. When a public service is available, verify all required endpoints, 50-client delivery under one second, reconnect replay, and uptime through 31 January. Update README, architecture and AI usage log; prepare a walkthrough.

The portal previously showed 27 December 11:59 PM IST and linked rules appeared to show 26 December; verify and target the earlier date until clarified. A local test or code review does not establish public deployment reliability.

## Progress checkpoint

- AI-selected innings highlights are stored, broadcast and shown in the match centre; the model chooses only from computed facts. Local unit, database and one real-provider selection test passed.
- Predictions can be submitted during the previous over and lock when the selected over starts; local SQL tests cover this window.
- The production build, automated tests, and an opt-in real PostgreSQL integration test passed locally. The PostgreSQL-backed app also delivered a simulated ball to 50 local WebSocket clients within one second. Full browser journeys and public-site concurrency tests remain.
- Oracle says Free Tier signup requires credit/debit card verification and Always Free capacity may be unavailable. An account is not yet available; no deployment has been performed. See [Oracle FAQ](https://www.oracle.com/cloud/free/faq/) and [Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm).
- A single-instance Docker Compose and HTTPS proxy deployment is prepared in `deploy/`. A new-volume initialization script creates a separate non-superuser application role. Its SQL and privileges were tested with PGlite and Compose syntax was checked locally; the Docker daemon was unavailable, so complete container initialization and deployment have not been tested.
- At a 390 px viewport, corrected page-wide horizontal overflow and verified the live scorecard loads; full mobile and accessibility coverage remains.
- Added an offline scorecard and web app manifest. A local browser reloaded successfully while the server was stopped and identified the saved score as offline; cross-device install testing remains.
- Added optional browser speech recognition for match questions. Browser support, microphone permission and the deployed voice flow still need a hands-on check.
- A real-provider HTTP integration test accepted a synthetic benign chat message and rejected a synthetic abusive one; it removed its temporary records. Broader moderation and sustained quota behavior remain to be checked.
- Added `scripts/check-live.js` for 50 connected fans, delivery timing and reconnect replay. Local runs do not establish public-site performance, and the age measurement requires synchronized clocks.
- Browser testing covered temporary account signup, a next-over prediction and a moderated chat message; the temporary records were deleted. A separate real PostgreSQL concurrency test verified the five-messages-per-ten-seconds limit with eight simultaneous messages.
- History review found only `.env.example` among tracked `.env`-named files, no matches for a common Groq key prefix, and no exact matches for the three configured PostgreSQL password, JWT secret and Groq key values. This narrow search is not a complete secret audit.
- Reviewer fan accounts can be created using sign-up; admin access needs a dedicated account and a private credential-sharing route before submission.
- `WALKTHROUGH.md` explains the implementation, replay, AI grounding, testing and scale limitations for interview preparation. It is a study aid and needs the participant's review.
- Added explicit match, leaderboard and chat loading or unavailable messages so a missing response is not shown as a genuine zero score or empty leaderboard. Production build and local browser loading passed.
- The PostgreSQL integration test now also checks match listing, sequence-filtered ball history, invalid sequence handling, locking a started over and accepting the next-over prediction. The deployed contract still needs verification.
- A deployment-readiness review corrected reconnect replay, the first-over prediction window for a new innings, scoring when an innings ends all out during an over, and stale answers after editing a question. Prediction scoring now uses one database update instead of one update per fan. Focused replay and prediction tests and real PostgreSQL integration passed locally. An isolated browser test replayed 61 missed and buffered deliveries and restored the score and scorecard; deployed browser behavior still needs verification.
- Chat now reserves each valid attempt before moderation so rejected messages and provider failures count toward the five-per-ten-second limit. PGlite and real PostgreSQL integration passed; the updated limiter still needs deployment testing. Large reconnect histories, the sustained simulator interval under load, and the commentary worker's retry behavior remain performance and availability risks.
- On 25 December, `npm audit` reported zero known vulnerabilities for the installed dependency tree. This result can change and is not a full security review.
- The local Git branch may have commits not yet pushed. Do not alter commit dates or publish secrets.

- The judge-readiness changes present continuous innings as two-innings matches with chase targets, results and an early finish for a successful chase; recorded historical innings and sequence numbers are retained. Scorecards and the ball feed surface player details when available, and signed-in fans can view recent prediction outcomes. Prediction history and chase scoring have local tests, but the updated interface still needs a full browser walkthrough. The first-over prediction window remains short at a three-second cadence.
- Named-batter questions now support selected current-innings figures from recorded deliveries, with safeguards for missing and ambiguous data; broad natural-language and historical questions remain limited. Authentication and question endpoints have process-local per-IP and global limits, which reset on restart and are not distributed.
- WebSocket replay now reads history in pages, and health checks the database and freshness of the simulated delivery. Long reconnects, slow clients, sustained simulator cadence and public hosting still need load and reliability checks. Commentary retries can delay queued lines after an unavailable or invalid provider response.
- The latest local run passed the production build, 43 automated tests (three opt-in tests skipped), two separate real PostgreSQL tests, and one real-provider moderation test. Three shared balls reached 50 local clients, with a maximum arrival spread of 66 ms and measured delivery ages of 12–78 ms; replay returned two missed balls in order. Public-network performance, Docker container startup and actual-device behavior remain untested.

- A final Brave check showed the updated match numbering, previous result, player names and prediction panel. A real PostgreSQL simulator regression passed for a chase won on its first ball; a short live 50-client check observed 66 ms maximum arrival spread and replayed both missed balls. Full public and device journeys remain untested.
