import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { databaseOptions, preparePrivateSchema } from '../server/database.js';

test('real PostgreSQL keeps the app in an isolated private schema', { skip: process.env.RUN_POSTGRES_TESTS !== '1', timeout: 30000 }, async t => {
  const schema = `krikbuzz_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Pool(databaseOptions({ ...process.env, APP_DB_SCHEMA:'' }));
  const app = new pg.Pool(databaseOptions({ ...process.env, APP_DB_SCHEMA:schema }));
  let created = false;
  t.after(async () => {
    await app.end();
    if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  });
  const prior = await admin.query('SELECT to_regnamespace($1) AS name', [schema]);
  assert.equal(prior.rows[0].name, null);
  await preparePrivateSchema(admin, { APP_DB_SCHEMA:schema });
  created = true;
  await app.query(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  const result = await app.query("SELECT current_schema() AS schema_name,id FROM matches WHERE id='demo'");
  assert.equal(result.rows[0].schema_name, schema);
  assert.equal(result.rows[0].id, 'demo');
  const privilege = await app.query("SELECT EXISTS (SELECT 1 FROM pg_namespace n, LATERAL aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) a WHERE n.nspname=$1 AND a.grantee=0 AND a.privilege_type='USAGE') AS allowed", [schema]);
  assert.equal(privilege.rows[0].allowed, false);
});
