import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('deployment initialization creates a restricted role that can run the app schema', { timeout:30000 }, async t => {
  const db = new PGlite(); await db.waitReady; t.after(() => db.close());
  const database = (await db.query('SELECT current_database() AS name')).rows[0].name;
  const quoted = `"${database.replaceAll('"','""')}"`;
  const input = await readFile(new URL('../deploy/init-app.sql', import.meta.url), 'utf8');
  const sql = input.replace(/^\\getenv[^\n]*\n/, '').replace(":'app_password'", "'test-only-password'").replace('DATABASE krikbuzz TO', `DATABASE ${quoted} TO`);
  await db.exec(sql);
  const roles = await db.query("SELECT rolsuper,rolcreaterole FROM pg_roles WHERE rolname='krikbuzz_app'");
  assert.deepEqual(roles.rows[0], { rolsuper:false, rolcreaterole:false });
  await db.exec('SET ROLE krikbuzz_app');
  await db.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  const match = await db.query("SELECT id FROM matches WHERE id='demo'");
  assert.equal(match.rows[0].id, 'demo');
});
