import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strayed } from '../../src/play/way.ts';

const line = [0, 0, 100, 0, 100, 100];

test('the way is asked anew only off the line, or when what it leads to has moved far', () => {
  const at = (x: number, z: number, target = [100, 100]) => strayed(line, [100, 100], target, { x, z });
  assert.equal(at(50, 0), false);
  assert.equal(at(20, 59), false);
  assert.equal(at(20, 61), true);
  assert.equal(at(160, 50), false);
  assert.equal(at(50, 0, [100, 249]), false);
  assert.equal(at(50, 0, [100, 251]), true);
  assert.equal(strayed([], [0, 0], [0, 0], { x: 500, z: 500 }), false, 'no line, nothing to leave');
});
