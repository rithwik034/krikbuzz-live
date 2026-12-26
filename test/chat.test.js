import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moderateChat } from '../server/chat.js';

test('moderation uses the configured provider and rejects malformed responses', async () => {
  const allow = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{"allowed":true}' } }] }) });
  assert.equal(await moderateChat('hello', { apiKey: 'test-only', fetchFn: allow }), true);
  const invalid = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{}' } }] }) });
  await assert.rejects(moderateChat('hello', { apiKey: 'test-only', fetchFn: invalid }), /MODERATION_UNAVAILABLE/);
  await assert.rejects(moderateChat('hello', { apiKey: '' }), /MODERATION_UNAVAILABLE/);
});

test('a rate-limited moderation model can fall back, but a rejection remains final', async () => {
  const calls = [];
  const fetchFn = async (_, { body }) => {
    calls.push(JSON.parse(body).model);
    if (calls.length === 1) return { ok:false, status:429 };
    return { ok:true, json:async () => ({ choices:[{ message:{ content:'{"allowed":false}' } }] }) };
  };
  assert.equal(await moderateChat('sample', { apiKey:'test', model:'', fetchFn }), false);
  assert.deepEqual(calls, ['openai/gpt-oss-safeguard-20b', 'openai/gpt-oss-20b']);
  const limited = async () => ({ ok:false, status:429 });
  await assert.rejects(moderateChat('sample', { apiKey:'test', model:'', fetchFn:limited }), /MODERATION_UNAVAILABLE/);
});
