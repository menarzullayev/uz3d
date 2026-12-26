import assert from 'node:assert/strict';
import test from 'node:test';
import type { Road } from '../src/lift.ts';
import { pieces, shown, showsRoad } from '../src/tiles.ts';

test('a road is cut where it leaves a tile and both sides share a node', () => {
  const road = { id: '7:0', a: 'a', b: 'b', line: [240, 10, 250, 10, 264, 10, 270, 10, 264, 10] } as Road;
  assert.deepEqual(pieces(road), [
    { tile: '0/0_0', id: '7:0/0', nodes: ['a', '7:0@1'], from: 0, to: 1 },
    { tile: '0/1_0', id: '7:0/1', nodes: ['7:0@1', 'b'], from: 1, to: 4 },
  ]);
  assert.deepEqual(pieces({ ...road, line: [1, 1, 9, 1] }), [
    { tile: '0/0_0', id: '7:0', nodes: ['a', 'b'], from: 0, to: 1 },
  ]);
});

test('farther levels show less', () => {
  assert.ok(shown(0, 4, 2) && !shown(1, 20, 3) && shown(1, 40, 3));
  assert.ok(shown(4, 100, 30) && !shown(4, 1500, 12) && shown(4, 2500, 4));
  assert.ok(showsRoad(0, 'footway', false) && !showsRoad(1, 'footway', false) && showsRoad(1, 'residential', true));
  assert.ok(showsRoad(2, 'tertiary_link', true) && !showsRoad(3, 'tertiary', true) && showsRoad(3, 'secondary', true));
  assert.ok(showsRoad(4, 'primary', true) && !showsRoad(4, 'secondary', true));
});
