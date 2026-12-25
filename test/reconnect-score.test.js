import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { LiveHub } from '../server/live-hub.js';
import { applyBall } from '../client/score.js';
import { applyScorecard, emptyScorecard } from '../client/scorecard.js';

test('replay restores all missed deliveries to the score while bounding the visible feed', async () => {
  const socket = new EventEmitter();
  let match = { id:'demo', innings:1, lastSeq:100, score:{ runs:7, wickets:0, legalBalls:6, overs:'1.0', runRate:7 } };
  let card = emptyScorecard(1,100), feed = [];
  const received = [];
  const ball = seq => ({ type:'ball', matchId:'demo', seq, innings:1, runs:1, wicket:false, legal:true, batter:'Test batter', batterRuns:1, bowler:'Test bowler' });
  let release;
  const read = new Promise(resolve => { release = resolve; });
  const hub = new LiveHub({ readHistory:async (_id, since) => { assert.equal(since,100); return read; }, send:(_socket, delivery) => {
    received.push(delivery.seq); match = applyBall(match,delivery); card = applyScorecard(card,delivery); feed = [...feed,delivery].slice(-50);
  } });
  const replay = hub.subscribe(socket,'demo',match.lastSeq);
  hub.publish(ball(161));
  release(Array.from({ length:60 }, (_, index) => ball(index + 101)));
  await replay;
  hub.publish(ball(162)); hub.publish(ball(162));
  assert.deepEqual(received, Array.from({ length:62 }, (_, index) => index + 101));
  assert.equal(match.lastSeq,162);
  assert.equal(match.score.runs,69);
  assert.equal(card.batters[0].runs,62);
  assert.equal(feed.length,50);
  assert.equal(feed[0].seq,113);
  socket.emit('close');
});
