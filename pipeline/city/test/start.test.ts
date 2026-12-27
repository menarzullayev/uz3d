import assert from 'node:assert/strict';
import test from 'node:test';
import type { TileId, TileLogic } from '@uz3d/core';
import { startArea } from '../src/tiles.ts';

test('the start file holds what is near the start once, in city metres', () => {
  const tile = (id: string) => ({
    buildings: [{ id, outline: [1, 2], height: 3, base: 0 }],
    posts: [5, 6, 0.2],
    roads: [{ id: 'r', line: [0, 0, 8, 0], width: 7 }],
  });
  const at = (ix: number, id: string) => [{ level: 0, ix, iz: -1 }, tile(id)] as unknown as [TileId, TileLogic];
  const area = startArea([at(0, 'w1'), at(1, 'w1'), at(4, 'w1'), at(40, 'w2')]);
  assert.deepEqual(area.outlines, [[1, -254]]);
  assert.deepEqual(area.streets, [{ p: [0, -256, 8, -256], width: 7 }]);
  assert.deepEqual(area.trunks, [5, -250, 261, -250]);
});
