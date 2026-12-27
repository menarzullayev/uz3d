import assert from 'node:assert/strict';
import test from 'node:test';
import type { Grid } from '../src/grid.ts';
import type { Road } from '../src/lift.ts';
import { logicTiles, pieces, roadMeshes, shown, showsRoad } from '../src/tiles.ts';

test('a road is cut where it leaves a tile and both sides share a node', () => {
  const road = { id: '7:0', a: 'a', b: 'b', line: [240, 10, 250, 10, 264, 10, 270, 10, 264, 10] } as Road;
  assert.deepEqual(pieces(road), [
    { tile: '0/0_0', nodes: ['a', 'c7.0.1'], from: 0, to: 1 },
    { tile: '0/1_0', nodes: ['c7.0.1', 'b'], from: 1, to: 4 },
  ]);
  assert.deepEqual(pieces({ ...road, line: [1, 1, 9, 1] }), [{ tile: '0/0_0', nodes: ['a', 'b'], from: 0, to: 1 }]);
});

test('farther levels show less', () => {
  assert.ok(shown(0, 4, 2) && !shown(1, 20, 3) && shown(1, 40, 3));
  assert.ok(shown(4, 100, 30) && !shown(4, 1500, 12) && shown(4, 2500, 4));
  assert.ok(showsRoad(0, 'footway', false) && !showsRoad(1, 'footway', false) && showsRoad(1, 'residential', true));
  assert.ok(showsRoad(2, 'tertiary_link', true) && !showsRoad(3, 'tertiary', true) && showsRoad(3, 'secondary', true));
  assert.ok(showsRoad(4, 'primary', true) && !showsRoad(4, 'secondary', true));
});

test('a road across a slope follows it on both sides, without a hole at a sharp turn', () => {
  // Rising 4 cm a metre to the south.
  const data = new Float32Array(17 * 17).map((_, k) => Math.floor(k / 17) * 0.64);
  const slope: Grid = { x0: 0, z0: 0, step: 16, w: 17, h: 17, data };
  const road = (line: number[]) => {
    const y = line.filter((_, i) => i % 2).map((z) => z * 0.04);
    return { kind: 'primary', drive: true, width: 20, line, y, bridge: false, tunnel: false } as unknown as Road;
  };
  const mesh = roadMeshes(slope, [road([20, 100, 60, 100])], 0).get('roads 0/0_0');
  assert.ok(mesh);
  for (let i = 0; i < mesh.position.length; i += 3)
    assert.ok(Math.abs(mesh.position[i + 1] - (mesh.position[i + 2] * 0.04 + 0.2)) < 1e-4);
  const bend = roadMeshes(slope, [road([20, 100, 22, 100, 22, 102])], 0).get('roads 0/0_0');
  assert.equal(bend?.triangles, 4);
  assert.ok(bend.normal.filter((_, i) => i % 3 === 1).every((v) => v > 0));
});

test('road logic carries heights, and rules of a node stand beside its roads under the same names', () => {
  const road = (id: string, a: string, b: string, line: number[], y: number[]) =>
    ({ id, a, b, line, y, width: 6, lanes: [1, 1], kind: 'residential', speed: 30 }) as unknown as Road;
  const roads = [
    road('7:0', '1', '2', [240, 10, 250, 10, 264, 10, 270, 10], [1, 2, 3, 4]),
    road('8:0', '2', '3', [270, 10, 270, 30], [4, 5]),
  ];
  const tiles = logicTiles(roads, [], { turns: [['7:0', '2', '8:0', 'no']], signals: ['2'] });
  const [west, east] = [tiles.get('0/0_0'), tiles.get('0/1_0')];
  assert.ok(west && east);
  assert.deepEqual(west.roads[0].y, [1, 2]);
  assert.equal(west.roads[0].id, '7:1:c7.0.1');
  assert.deepEqual([west.turns, west.signals], [[], []]);
  assert.deepEqual(east.turns, [['7:c7.0.1:2', '2', '8:2:3', 'no']]);
  assert.deepEqual(east.signals, ['2']);
});

test('a rule names the piece that touches its node, and on a ring the one a car arrives by', () => {
  const road = (id: string, a: string, b: string, line: number[], lanes = [1, 1]) => {
    const y = line.filter((_, i) => i % 2).map(() => 0);
    return { id, a, b, line, y, width: 6, lanes, kind: 'residential', speed: 30 } as unknown as Road;
  };
  // All three cross the border of two tiles, so each is cut into pieces.
  const ring = (z: number) => [250, z, 264, z, 264, z + 20, 250, z + 20, 250, z];
  const roads = [
    road('7:0', '1', '2', [240, 10, 250, 10, 264, 10]),
    road('8:0', '5', '2', [250, 40, 240, 40]),
    road('9:0', '5', '5', ring(40), [1, 0]),
    road('6:0', '4', '4', ring(80), [0, 1]),
  ];
  const turns: Parameters<typeof logicTiles>[2]['turns'] = [
    ['7:0', '1', '7:0', 'no'],
    ['9:0', '5', '8:0', 'no'],
    ['8:0', '5', '9:0', 'only'],
    ['6:0', '4', '6:0', 'only'],
  ];
  const tile = logicTiles(roads, [], { turns, signals: [] }).get('0/0_0');
  assert.ok(tile);
  assert.deepEqual(tile.turns.map((t) => t.join(' ')).sort(), [
    '6:4:c6.0.3 4 6:c6.0.3:4 only',
    '7:1:c7.0.1 1 7:1:c7.0.1 no',
    '8:5:2 5 9:5:c9.0.3 only',
    '9:c9.0.3:5 5 8:5:2 no',
  ]);
});
