# Supabase database setup

This branch prepares the existing Node/PostgreSQL app to use Supabase Postgres. It does not deploy the app, create a Supabase project, or migrate local data. A separate continuously running Node server is still required for the simulator and WebSockets. Use one app instance unless simulator and live event coordination are redesigned.

1. Create a Supabase project on the Free plan. Set and privately save a database password. Do not paste passwords, connection strings or keys into chat or commit them.
2. In the project dashboard, open **Connect** and select **Session pooler**. This is suitable for a persistent backend on an IPv4-only network. Copy the database connection string privately. Encode special characters in its password as URL components; do not put a literal `@`, `#`, or other reserved URL characters in the password portion.
3. Download the database CA certificate from the project's Database Settings / SSL Configuration and store it outside this repository. Set the following in a private server-side environment file or hosting dashboard. Use the actual connection string without `sslmode`, `sslrootcert`, `sslcert`, `sslkey` or `options` query parameters; the app configures certificate verification itself.

   ```dotenv
   DATABASE_URL=postgresql://postgres.PROJECT_REF:ENCODED_PASSWORD@POOLER_HOST:5432/postgres
   APP_DB_SCHEMA=krikbuzz
   APP_DATABASE_CA_FILE=/absolute/path/to/supabase-ca.crt
   JWT_SECRET=replace-with-a-long-random-secret
   GROQ_API_KEY=replace-with-your-private-key
   ```

   On Windows, use a real absolute path for `APP_DATABASE_CA_FILE`. Keep this file and the environment values private and out of Git. Never put database credentials in frontend variables. Do not disable TLS certificate verification.
4. Run `npm install`, `npm run build`, and `npm start`. At startup the app creates its own `krikbuzz` schema, revokes default PUBLIC schema access, and initializes its tables there. The app uses the connecting role for migrations and queries; do not configure the private schema as an exposed Supabase Data API schema. Consider a separately provisioned least-privilege app role for a production deployment.
5. In another terminal using the same private environment, run `npm run check:database`. It checks connectivity, the active schema and whether the client connection negotiated TLS without displaying credentials. Check the app's health and run signup, live feed, replay, predictions and chat tests against the actual hosted setup.

The new Supabase database starts with a new demo match; it does not automatically contain accounts or match history from the local PostgreSQL database. Keep the local database intact. Export and import of existing data must be planned separately if needed.

Supabase's free database has storage and other usage limits, and low-activity projects may pause. The three-second simulator continually writes data; monitor database size and test whether the free allowance lasts for the required period. Free-tier availability and a public 50-client test have not yet been verified. See [Supabase connection methods](https://supabase.com/docs/guides/database/connecting-to-postgres), [SSL enforcement](https://supabase.com/docs/guides/platform/ssl-enforcement), and [free database limits](https://supabase.com/pricing).
