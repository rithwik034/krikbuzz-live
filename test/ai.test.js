import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerFromScore, classifyQuestion, generateCommentary, requestCommentary } from '../server/ai.js';

const reply = value => async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(value) } }] }) });
test('questions produce only server-calculated stats or an explicit refusal', async () => {
  const score = { runs: 24, wickets: 2, overs: '3.4', runRate: 6.55 };
  const intent = await classifyQuestion('What is the score?', { apiKey: 'test', fetchFn: reply({ intent: 'score' }) });
  assert.equal(answerFromScore(intent, score), 'The current score is 24 runs for 2 wickets after 3.4 overs.');
  assert.match(answerFromScore('unsupported', score), /cannot answer/i);
  assert.equal(await classifyQuestion('Who is the top scorer?', { apiKey: 'test', fetchFn: reply({ intent: 'fabricated' }) }), 'unsupported');
});
test('commentary rejects unrelated numbers and invented wickets', async () => {
  const ball = { runs: 4, wicket: false, legal: true };
  assert.equal(await generateCommentary(ball, { apiKey: 'test', fetchFn: reply({ commentary: 'Four runs!' }) }), 'Four runs!');
  await assert.rejects(generateCommentary(ball, { apiKey: 'test', fetchFn: reply({ commentary: 'The score is 99!' }) }), /INVALID_COMMENTARY/);
  await assert.rejects(generateCommentary(ball, { apiKey: 'test', fetchFn: reply({ commentary: 'A wicket falls!' }) }), /INVALID_COMMENTARY/);
});
test('slow commentary generation does not block publishing the ball', async () => {
  let finish;
  const events = [];
  requestCommentary({ matchId: 'demo', seq: 1 }, { broadcast: event => events.push(event) }, () => new Promise(resolve => { finish = resolve; }));
  assert.deepEqual(events, []);
  finish('One run.');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(events[0].type, 'commentary');
  assert.equal(events[0].seq, 1);
});
