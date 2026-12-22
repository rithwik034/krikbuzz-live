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
