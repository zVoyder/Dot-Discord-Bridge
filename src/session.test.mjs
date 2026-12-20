import test from 'node:test';
import assert from 'node:assert/strict';
import { authorize, listenTo } from './session.mjs';
test('only the configured owner, server and channel can start or stop', () => {
  const config = { guildId: '1', channelId: '2', ownerId: '3' };
  const authorized = { guildId: '1', channelId: '2', userId: '3' };
  assert.equal(authorize(authorized, config), true);
  for (const key of Object.keys(authorized)) {
    assert.equal(authorize({ ...authorized, [key]: 'other' }, config), false);
  }
});
test('audio is closed to non-opted-in users and unapproved listeners', () => {
  const labels = new Map([['1', 'A'], ['2', 'B']]);
  assert.equal(listenTo('1', labels, new Set(['1']), ['1'], false), true);
  assert.equal(listenTo('1', labels, new Set(['1', '2']), ['1', '2'], false), false);
  assert.equal(listenTo('1', labels, new Set(['1', '2']), ['1', '2'], true), true);
  assert.equal(listenTo('1', labels, new Set(['1']), ['1', '2'], true), false);
  assert.equal(listenTo('3', labels, new Set(['1', '2', '3']), ['1', '2', '3'], true), false);
});
