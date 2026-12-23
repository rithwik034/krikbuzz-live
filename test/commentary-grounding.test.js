import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCommentary, isGroundedCommentary } from '../server/ai.js';

const reply = commentary => async () => ({ ok:true, json:async () => ({ choices:[{ message:{ content:JSON.stringify({ commentary }) } }] }) });

test('commentary is limited to facts on the delivery', async () => {
  const ball = { runs:1, wicket:false, legal:true };
  assert.equal(await generateCommentary(ball, { apiKey:'test', fetchFn:reply('The delivery brings one run!') }), 'The delivery brings one run!');
  for (const line of ['One run to the leg side', 'Two runs', 'A wicket falls', 'One run for Mumbai', 'One run after a dropped catch', 'No runs', 'One run. A wicket falls']) {
    assert.equal(isGroundedCommentary(ball, line), false, line);
    await assert.rejects(generateCommentary(ball, { apiKey:'test', fetchFn:reply(line) }), /INVALID_COMMENTARY/);
  }
  assert.equal(isGroundedCommentary({ runs:0, wicket:true, legal:true }, 'A wicket falls!'), true);
  assert.equal(isGroundedCommentary({ runs:0, wicket:true, legal:true }, 'Caught at slip'), false);
  assert.equal(isGroundedCommentary({ runs:0, wicket:false, legal:false }, 'A dot ball'), false);
  assert.equal(isGroundedCommentary({ runs:4, wicket:false, legal:true }, 'Four runs!'), true);
});
