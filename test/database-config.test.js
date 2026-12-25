import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { databaseOptions, preparePrivateSchema } from '../server/database.js';

test('private database configuration keeps schema and verified TLS in the driver', () => {
  const env = { DATABASE_URL:'postgresql://test:password@example.test:5432/postgres', APP_DB_SCHEMA:'krikbuzz', APP_DATABASE_CA_FILE:fileURLToPath(import.meta.url) };
  const options = databaseOptions(env);
  const connection = new pg.Client(options).connectionParameters;
  assert.equal(connection.options, '-c search_path=krikbuzz');
  assert.equal(connection.ssl.rejectUnauthorized, true);
  assert.ok(connection.ssl.ca.includes('private database configuration'));
  assert.throws(() => databaseOptions({ ...env, APP_DB_SCHEMA:'public' }), /private schema/);
  assert.throws(() => databaseOptions({ ...env, APP_DB_SCHEMA:'bad;drop' }), /private schema/);
  assert.throws(() => databaseOptions({ ...env, DATABASE_URL:env.DATABASE_URL + '?sslmode=disable' }), /Remove ssl parameters/);
  assert.throws(() => databaseOptions({ ...env, DATABASE_URL:env.DATABASE_URL + '?options=bad' }), /Remove options/);
  assert.deepEqual(databaseOptions({}), {});
});

test('schema setup creates a private schema and revokes public access', async () => {
  const calls = [];
  const pool = { query: async sql => calls.push(sql) };
  await preparePrivateSchema(pool, { APP_DB_SCHEMA:'krikbuzz' });
  assert.deepEqual(calls, ['CREATE SCHEMA IF NOT EXISTS "krikbuzz"', 'REVOKE ALL ON SCHEMA "krikbuzz" FROM PUBLIC']);
  await assert.rejects(preparePrivateSchema(pool, { APP_DB_SCHEMA:'public' }), /private schema/);
});

test('application schema initializes and stores the demo in a private namespace', { timeout: 30000 }, async t => {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await preparePrivateSchema(db, { APP_DB_SCHEMA:'krikbuzz' });
  await db.exec('SET search_path TO krikbuzz');
  await db.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  const result = await db.query("SELECT id FROM krikbuzz.matches WHERE id='demo'");
  assert.equal(result.rows.length, 1);
  const publicTable = await db.query("SELECT to_regclass('public.matches') AS name");
  assert.equal(publicTable.rows[0].name, null);
});
