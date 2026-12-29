import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectable } from '../../src/play/estate.ts';

const house = { id: 'a', x: 0, z: 0, rentPerDay: 86_400, due: 100, wait: 3600 };

test('the sum on the button grows and the wait runs out without the server', () => {
  const estate = { owned: [house], businesses: 0 };
  assert.deepEqual(collectable(estate, 0), { due: 100, wait: 3600 });
  assert.deepEqual(collectable(estate, 1800), { due: 1900, wait: 1800 });
  assert.deepEqual(collectable(estate, 3600.5), { due: 3700, wait: 0 });
});

test('the soonest house sets the wait, a till is not waited for, and rent stops at its most', () => {
  const two = { owned: [house, { ...house, id: 'b', wait: 60 }], businesses: 0 };
  assert.equal(collectable(two, 0).wait, 60);
  assert.equal(collectable({ ...two, businesses: 1 }, 0).wait, 0);
  assert.equal(collectable({ owned: [house], businesses: 0 }, 1e9).due, 86_400 * 7);
});
