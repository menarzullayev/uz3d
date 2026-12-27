// What the server tells the rules of somebody who joins: friendships go by what the account service says of them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { joining } from '../../src/play/index.ts';

const saved = { balance: 5000 } as Parameters<typeof joining>[1];

test('a guest with a ticket has a saved state and is a visitor all the same', () => {
  assert.deepEqual(joining({ guest: true, adult: false }, saved), {
    balance: 5000,
    guest: false,
    visitor: true,
    adult: false,
  });
  assert.deepEqual(joining({ guest: false, adult: true }, saved), {
    balance: 5000,
    guest: false,
    visitor: false,
    adult: true,
  });
  assert.equal(joining({ guest: true, adult: false }, undefined).guest, true, 'nothing loaded, nothing kept');
});
