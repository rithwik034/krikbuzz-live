# Deployment preparation

This is a proposed single-server deployment, not a deployed or verified service. It requires an existing Linux server, a public DNS name pointing to that server, ports 80 and 443 reachable for Caddy HTTPS, Docker and Docker Compose. Oracle Always Free eligibility and capacity must be confirmed for the account; the account owner must complete registration.

1. Place this repository on the server. Create a private deployment environment file outside the repository, for example `/etc/krikbuzz-live.env`, based on `compose.env.example`. Replace all values privately: the public domain, a unique PostgreSQL password, a JWT secret of at least 32 characters, and the Groq API key. Do not paste real values into chat or commit them. Restrict the file to the server administrator.
2. From the repository root, run `docker compose --env-file /etc/krikbuzz-live.env -f deploy/compose.yml up -d --build`. Caddy handles HTTPS and WebSocket proxying; only ports 80 and 443 are published. Keep the database volume and Caddy volumes when updating the application.
3. Confirm the HTTPS site and `/api/health` work from an incognito window, then test signup, predictions, moderated chat, AI features and replay. Run the required 50-client latency test against the public link. Set up monitoring and backups, and verify the service remains available through 31 January.

The Compose configuration runs one application instance, because the simulator and workers are not coordinated across instances. Increasing the replica count would duplicate match events. This configuration has not yet been built or tested on an actual server. Always Free accounts may face capacity limits or resource reclamation; a free-tier label alone does not guarantee uptime.
