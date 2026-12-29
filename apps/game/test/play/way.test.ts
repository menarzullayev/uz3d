import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lightsOf, roadsOn } from '../../src/play/index.ts';

const road = (id: string, a: string, b: string, line: number[]) => ({ id, a, b, line });
// West to east in two pieces, a street across the middle of the first, and one far away.
const roads = [
  road('A', 'n1', 'n2', [0, 0, 100, 0]),
  road('B', 'n2', 'n3', [100, 0, 200, 0]),
  road('C', 'n4', 'n5', [50, -80, 50, 80]),
  road('D', 'n6', 'n7', [0, 900, 100, 900]),
];

test('the roads of a way are those it runs along, not those it crosses', () => {
  assert.deepEqual(roadsOn(roads, [10, 0, 190, 0]), ['A', 'B']);
  assert.deepEqual(roadsOn(roads, [50, -70, 50, 70]), ['C']);
});

test('traffic lights stand at the ends of roads with signalled nodes, each once', () => {
  assert.deepEqual(lightsOf(roads, ['n2', 'n5']), [
    [100, 0],
    [50, 80],
  ]);
});

test('a long straight road is found though both its ends lie far off', () => {
  assert.deepEqual(roadsOn([{ id: 'D', line: [-1000, 300, 1000, 300] }], [10, 300, 190, 300]), ['D']);
});
