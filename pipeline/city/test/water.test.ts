import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waterOutlines } from '../src/water.ts';

test('a pond across a tile edge is cut in two, each part told from its tile’s corner', () => {
  const pond = { kind: 'water' as const, rings: [[250, 10, 266, 10, 266, 20, 250, 20]] };
  const water = waterOutlines([pond, { kind: 'grass', rings: [[0, 0, 50, 0, 50, 50]] }]);
  assert.deepEqual([...water.keys()].sort(), ['0/0_0', '0/1_0']);
  assert.deepEqual(water.get('0/0_0'), [[250, 10, 256, 10, 256, 20, 250, 20]]);
  assert.deepEqual(water.get('0/1_0'), [[0, 10, 10, 10, 10, 20, 0, 20]]);
});

test('water that only touches a tile is not in it', () => {
  const pond = { kind: 'water' as const, rings: [[240, 10, 256, 10, 256, 20, 240, 20]] };
  assert.deepEqual([...waterOutlines([pond]).keys()], ['0/0_0']);
});
