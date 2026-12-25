import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

test('offline worker serves cached shell without intercepting private APIs', async () => {
  const handlers = {};
  const self = { location:{ origin:'https://example.test' }, addEventListener:(name, callback) => { handlers[name] = callback; } };
  const caches = { match:async key => key === '/' ? 'cached shell' : undefined };
  const fetch = async () => { throw new Error('offline'); };
  runInNewContext(await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, caches, fetch, URL });
  let response;
  handlers.fetch({ request:{ url:'https://example.test/', method:'GET', mode:'navigate' }, respondWith:value => { response = value; } });
  assert.equal(await response, 'cached shell');
  response = undefined;
  handlers.fetch({ request:{ url:'https://example.test/api/auth/login', method:'POST', mode:'cors' }, respondWith:value => { response = value; } });
  assert.equal(response, undefined);
  handlers.fetch({ request:{ url:'https://example.test/api/matches/demo/snapshot', method:'GET', mode:'cors' }, respondWith:value => { response = value; } });
  assert.equal(response, undefined);
});
