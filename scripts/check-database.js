import 'dotenv/config';
import pg from 'pg';
import { databaseOptions } from '../server/database.js';

const pool = new pg.Pool(databaseOptions());
let client;
try {
  client = await pool.connect();
  const { rows } = await client.query('SELECT current_schema() AS schema_name');
  const encrypted = !!client.connection.stream.encrypted;
  if (process.env.APP_DATABASE_CA_FILE && !encrypted) throw new Error('TLS was not negotiated');
  if (process.env.APP_DB_SCHEMA && rows[0].schema_name !== process.env.APP_DB_SCHEMA) {
    throw new Error('Private schema is not available; start the app once to create it');
  }
  console.log(`Database connected. Schema: ${rows[0].schema_name || '(none)'}. TLS: ${encrypted ? 'enabled' : 'not enabled'}.`);
} catch (error) {
  console.error(`Database check failed: ${error.code || error.message}`);
  process.exitCode = 1;
} finally {
  client?.release();
  await pool.end();
}
