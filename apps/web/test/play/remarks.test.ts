import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRemarks } from '../../src/play/remarks.ts';

test('a customer speaks at the start, halfway and near the door, each once', () => {
  const say = createRemarks();
  const parcel = { condition: 100 };
  const heard = [1000, 900, 499, 450, 199, 50].map((m, i) => say(parcel, m, i));
  assert.deepEqual(heard, ['start', undefined, 'half', undefined, 'near', undefined]);
  say(undefined, 0, 10);
  assert.equal(say({ fragile: true }, 300, 11), 'fragile', 'the next delivery starts over');
});

test('a short way has no halfway after the door, and bumps are not nagged about', () => {
  const say = createRemarks();
  assert.equal(say({ condition: 100 }, 300, 0), 'start');
  assert.equal(say({ condition: 95 }, 299, 1000), 'bump');
  assert.equal(say({ condition: 90 }, 298, 2000), undefined);
  assert.equal(say({ condition: 85 }, 297, 30_000), 'bump');
  assert.equal(say({ condition: 85 }, 150, 31_000), 'near');
  assert.equal(say({ condition: 85 }, 100, 32_000), undefined);
});
