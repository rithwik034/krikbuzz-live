import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerFromScore, answerNamedBatter, classifyQuestion, generateCommentary } from '../server/ai.js';

const reply = value => async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(value) } }] }) });
test('named batter answers are computed from recorded deliveries and reject ambiguity', () => {
  const rows = [
    { batter_name:'Mumbai · Aarav Shah', batter_runs:4, legal:true },
    { batter_name:'Mumbai · Aarav Shah', batter_runs:6, legal:true },
    { batter_name:'Mumbai · Dev Kapoor', batter_runs:1, legal:true },
  ];
  assert.match(answerNamedBatter('How many runs did Aarav score?', rows), /Aarav Shah has 10 runs from 2 balls, with 1 four and 1 six/);
  assert.match(answerNamedBatter("What is Aarav Shah's strike rate?", rows), /strike rate 500\.00/);
  assert.match(answerNamedBatter('Show me the score of Dev', rows), /Dev Kapoor has 1 run from 1 ball/);
  assert.match(answerNamedBatter('How many runs did Unknown score?', rows), /cannot find/i);
  assert.match(answerNamedBatter('How many runs did Aarav score?', [...rows, { batter_name:null, batter_runs:null }]), /lack batter data/);
  assert.match(answerNamedBatter('How many runs did Aarav score?', [...rows, { batter_name:'Mumbai · Aarav Rao', batter_runs:0, legal:true }]), /more than one/i);
  assert.equal(answerNamedBatter('How many runs did Aarav score in the last match?', rows), null);
  assert.equal(answerNamedBatter('How many wickets did Kabir take?', rows), null);
});
test('questions produce only server-calculated stats or an explicit refusal', async () => {
  const score = { runs: 24, wickets: 2, overs: '3.4', runRate: 6.55 };
  const intent = await classifyQuestion('What is the score?', { apiKey: 'test', fetchFn: reply({ intent: 'score' }) });
  assert.equal(answerFromScore(intent, score), 'The current score is 24 runs for 2 wickets after 3.4 overs.');
  assert.match(answerFromScore('unsupported', score), /cannot answer/i);
  assert.equal(await classifyQuestion('Who is the top scorer?', { apiKey: 'test', fetchFn: reply({ intent: 'fabricated' }) }), 'top_scorer');
});
test('named-player questions cannot be reclassified as a team statistic', async () => {
  for (const question of ['How many runs did Aarav score?', 'How many runs did Mumbai score?', 'What is Aarav’s score?', 'How many wickets did Kabir take?']) {
    assert.equal(await classifyQuestion(question, { apiKey: 'test', fetchFn: reply({ intent: 'runs' }) }), 'unsupported', question);
  }
  for (const [question, intent] of [['What is the score?', 'score'], ['How many runs have been scored?', 'runs'], ['How many wickets have fallen?', 'wickets'], ['How many overs have been bowled?', 'overs'], ['What is the run rate?', 'run_rate']]) {
    assert.equal(await classifyQuestion(question, { apiKey: 'test', fetchFn: reply({ intent }) }), intent, question);
  }
  assert.equal(await classifyQuestion('How many runs have been scored?', { apiKey: 'test', fetchFn: reply({ intent: 'wickets' }) }), 'unsupported');
});
test('recognizes current top scorer questions without answering other matches or named players', async () => {
  const options = { apiKey: 'test', fetchFn: reply({ intent: 'top_scorer' }) };
  for (const question of ['what is the highest score of a batsmen', 'Who is the top scorer?', 'Which batter scored the most runs in this innings?', 'Who has the most runs?', 'What is the highest score by a batter?']) {
    assert.equal(await classifyQuestion(question, options), 'top_scorer', question);
  }
  for (const question of ['Who was the top scorer in the last match?', 'Who is the top scorer of all time?', 'What is Aarav’s highest score?', 'What is the highest score of a batsman in the previous innings?', 'Who is the top scorer for Mumbai?', 'How many runs did batter Aarav score?']) {
    assert.equal(await classifyQuestion(question, options), 'unsupported', question);
  }
});
test('commentary rejects unrelated numbers and invented wickets', async () => {
  const ball = { runs: 4, wicket: false, legal: true };
  assert.equal(await generateCommentary(ball, { apiKey: 'test', fetchFn: reply({ commentary: 'Four runs!' }) }), 'Four runs!');
  await assert.rejects(generateCommentary(ball, { apiKey: 'test', fetchFn: reply({ commentary: 'The score is 99!' }) }), /INVALID_COMMENTARY/);
  await assert.rejects(generateCommentary(ball, { apiKey: 'test', fetchFn: reply({ commentary: 'A wicket falls!' }) }), /INVALID_COMMENTARY/);
});
