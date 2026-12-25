import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { scoreCompletedOver } from '../server/predictions.js';
import { completedOver } from '../server/cricket.js';

test('a completed over or an all-out innings settles its predictions', () => {
  assert.equal(completedOver(4, 3, { legal:true, wicket:false }), null);
  assert.equal(completedOver(5, 3, { legal:true, wicket:false }), 1);
  assert.equal(completedOver(14, 9, { legal:true, wicket:true }), 3);
  assert.equal(completedOver(6, 9, { legal:false, wicket:true }), 2);
});

test('over scoring assigns correct points to many predictions in one update', { timeout:30000 }, async t => {
  const db = new PGlite(); await db.waitReady; t.after(() => db.close());
  await db.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  for (let i=0; i<3; i++) {
    const result = await db.query('INSERT INTO users(email,password_hash,name) VALUES ($1,$2,$3) RETURNING id', [`score-${i}@example.invalid`,'unused',`Fan ${i}`]);
    await db.query('INSERT INTO predictions(match_id,user_id,innings,over_number,bucket) VALUES ($1,$2,1,1,$3)', ['demo',result.rows[0].id,['0-5','6-10','11+'][i]]);
  }
  await scoreCompletedOver(db,'demo',1,1,'0-5');
  const { rows } = await db.query('SELECT bucket,points FROM predictions ORDER BY id');
  assert.deepEqual(rows.map(row => row.points),[10,3,0]);
  await scoreCompletedOver(db,'demo',1,1,'11+');
  const after = await db.query('SELECT points FROM predictions ORDER BY id');
  assert.deepEqual(after.rows.map(row => row.points),[10,3,0]);
});
