import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectWait } from '../../src/play/estate.ts';

const house = { id: 'a', x: 0, z: 0, rentPerDay: 100, due: 4, wait: 3600 };

test('the wait runs out between the server’s words, and the soonest house sets it', () => {
  assert.equal(collectWait([house], 0), 3600);
  assert.equal(collectWait([house], 1800.5), 1800);
  assert.equal(collectWait([house], 4000), 0);
  assert.equal(collectWait([house, { ...house, id: 'b', wait: 60 }], 0), 60);
});
