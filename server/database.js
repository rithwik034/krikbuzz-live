import { readFileSync } from 'node:fs';

// The optional schema keeps application tables out of Supabase's exposed
// public schema. Only simple identifiers are accepted for the SQL below.
export function databaseOptions(env = process.env) {
  const options = env.DATABASE_URL ? { connectionString: env.DATABASE_URL } : {};
  let url;
  if (env.DATABASE_URL && (env.APP_DB_SCHEMA || env.APP_DATABASE_CA_FILE)) {
    try { url = new URL(env.DATABASE_URL); } catch { throw new Error('DATABASE_URL must be a valid PostgreSQL URL'); }
    if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('DATABASE_URL must use PostgreSQL');
  }
  if (env.APP_DB_SCHEMA) {
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(env.APP_DB_SCHEMA) || env.APP_DB_SCHEMA === 'public') {
      throw new Error('APP_DB_SCHEMA must be a lowercase private schema name');
    }
    if (url && [...url.searchParams.keys()].some(key => key.toLowerCase() === 'options')) {
      throw new Error('Remove options from DATABASE_URL when using APP_DB_SCHEMA');
    }
    options.options = `-c search_path=${env.APP_DB_SCHEMA}`;
  }
  if (env.APP_DATABASE_CA_FILE) {
    if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required with APP_DATABASE_CA_FILE');
    if ([...url.searchParams.keys()].some(key => key.toLowerCase().startsWith('ssl'))) {
      throw new Error('Remove ssl parameters from DATABASE_URL when using APP_DATABASE_CA_FILE');
    }
    options.ssl = { ca: readFileSync(env.APP_DATABASE_CA_FILE, 'utf8'), rejectUnauthorized: true };
  }
  return options;
}

export async function preparePrivateSchema(pool, env = process.env) {
  if (!env.APP_DB_SCHEMA) return;
  // Validate again even when this helper is called independently.
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(env.APP_DB_SCHEMA) || env.APP_DB_SCHEMA === 'public') {
    throw new Error('APP_DB_SCHEMA must be a lowercase private schema name');
  }
  await pool.query(`CREATE SCHEMA IF NOT EXISTS "${env.APP_DB_SCHEMA}"`);
  await pool.query(`REVOKE ALL ON SCHEMA "${env.APP_DB_SCHEMA}" FROM PUBLIC`);
}
