# Deployment preparation

This is a proposed single-server deployment, not a deployed or verified service. It requires an existing Linux server, a public DNS name pointing to that server, ports 80 and 443 reachable for Caddy HTTPS, Docker and Docker Compose. Oracle Always Free eligibility and capacity must be confirmed for the account; the account owner must complete registration.

1. Place this repository on the server. Create a private deployment environment file outside the repository, for example `/etc/krikbuzz-live.env`, based on `compose.env.example`. Replace all values privately: the public domain, a unique PostgreSQL password, a JWT secret of at least 32 characters, and the Groq API key. Do not paste real values into chat or commit them. Restrict the file to the server administrator.
2. From the repository root, run `docker compose --env-file /etc/krikbuzz-live.env -f deploy/compose.yml up -d --build`. Caddy handles HTTPS and WebSocket proxying; only ports 80 and 443 are published. Keep the database volume and Caddy volumes when updating the application.
3. Confirm the HTTPS site and `/api/health` work from an incognito window, then test signup, predictions, moderated chat, AI features and replay. Run the required 50-client latency test against the public link. Set up monitoring and backups, and verify the service remains available through 31 January.

The Compose configuration runs one application instance, because the simulator and workers are not coordinated across instances. Increasing the replica count would duplicate match events. This configuration has not yet been built or tested on an actual server. Always Free accounts may face capacity limits or resource reclamation; a free-tier label alone does not guarantee uptime.

## Free hosting and domain considerations

- [Oracle's FAQ](https://www.oracle.com/cloud/free/faq/) says registration requires a credit or debit card for identity verification and may place a temporary authorization hold. [Oracle's Always Free documentation](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) also notes capacity limits and possible reclamation of idle compute instances. Do not select paid resources or upgrade without the account owner's approval.
- If no domain is available, an IP-based hostname from [nip.io/sslip.io](https://nip.io/) is a possible no-purchase option to evaluate. Its DNS and certificate service are external dependencies, and certificate issuance must be verified on the actual host; it is not an uptime guarantee. Caddy requires a publicly reachable hostname and ports 80/443 for automatic HTTPS.
- [Render's free service](https://render.com/docs/free) sleeps after inactivity and its free Postgres database expires after 30 days. Those limits conflict with an always-live demo and may not cover the required period through 31 January; do not assume it meets the brief.
