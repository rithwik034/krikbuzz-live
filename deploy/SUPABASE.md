# Supabase database setup

This branch uses Supabase Postgres and runs the Node application at https://krikbuzz-live-604n.onrender.com/. Use one app instance unless simulator and live event coordination are redesigned. Render's free web service sleeps after inactivity, which pauses the simulator until the service wakes.

1. Create a Supabase project on the Free plan. Set and privately save a database password. Do not paste passwords, connection strings or keys into chat or commit them.
2. In the project dashboard, open **Connect** and select **Session pooler**. This is suitable for a persistent backend on an IPv4-only network. Copy the database connection string privately. Encode special characters in its password as URL components; do not put a literal `@`, `#`, or other reserved URL characters in the password portion.
3. The public Supabase CA certificate used by the hosted service is included at `deploy/supabase-ca.crt`. Set the following in a private server-side environment file or hosting dashboard. Use the actual connection string without `sslmode`, `sslrootcert`, `sslcert`, `sslkey` or `options` query parameters; the app configures certificate verification itself.

   ```dotenv
   DATABASE_URL=postgresql://postgres.PROJECT_REF:ENCODED_PASSWORD@POOLER_HOST:5432/postgres
   APP_DB_SCHEMA=krikbuzz
   APP_DATABASE_CA_FILE=deploy/supabase-ca.crt
   JWT_SECRET=replace-with-a-long-random-secret
   GROQ_API_KEY=replace-with-your-private-key
   ```

   Use a path relative to the project root or an absolute path for `APP_DATABASE_CA_FILE`. Keep environment values private and out of Git. Never put database credentials in frontend variables. Do not disable TLS certificate verification.
4. Run `npm install`, `npm run build`, and `npm start`. At startup the app creates its own `krikbuzz` schema, revokes default PUBLIC schema access, and initializes its tables there. The app uses the connecting role for migrations and queries; do not configure the private schema as an exposed Supabase Data API schema. Consider a separately provisioned least-privilege app role for a production deployment.
5. In another terminal using the same private environment, run `npm run check:database`. It checks connectivity, the active schema and whether the client connection negotiated TLS without displaying credentials. Check the app's health and run signup, live feed, replay, predictions and chat tests against the actual hosted setup.

The new Supabase database starts with a new demo match; it does not automatically contain accounts or match history from the local PostgreSQL database. Keep the local database intact. Export and import of existing data must be planned separately if needed.

Supabase's free database has storage and other usage limits, and low-activity projects may pause. The simulator continually writes data while the service is running; monitor database size and the free allowance. A short public 50-client delivery and replay test passed, but sustained free-tier availability has not been verified. See [Supabase connection methods](https://supabase.com/docs/guides/database/connecting-to-postgres), [SSL enforcement](https://supabase.com/docs/guides/platform/ssl-enforcement), and [free database limits](https://supabase.com/pricing).
