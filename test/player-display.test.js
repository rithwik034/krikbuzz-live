import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shortPlayerName, stripTeamPrefixes } from '../client/player-display.js';

test('player names render without their stored team prefixes', () => {
  assert.equal(shortPlayerName('Mumbai Meteors · Aarav Shah'), 'Aarav Shah');
  assert.equal(shortPlayerName('Aarav Shah'), 'Aarav Shah');
  assert.equal(shortPlayerName(null), '');
});

test('only team prefixes directly attached to player names are removed from generated text', () => {
  const text = 'Mumbai Meteors scored 100; top scorer: Mumbai Meteors · Aarav Shah.';
  assert.equal(stripTeamPrefixes(text, ['Mumbai Meteors', 'Bengaluru Blazers']), 'Mumbai Meteors scored 100; top scorer: Aarav Shah.');
  assert.equal(stripTeamPrefixes('Other Team · Player', ['Mumbai Meteors']), 'Other Team · Player');
});
