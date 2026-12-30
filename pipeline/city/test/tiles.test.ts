import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { Grid } from '../src/grid.ts';
import { densify, type Road } from '../src/lift.ts';
import {
  clear,
  extent,
  floating,
  logicTiles,
  pieces,
  piers,
  replaced,
  roadMeshes,
  shown,
  showsRoad,
  straightened,
  unknown,
} from '../src/tiles.ts';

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
    // A service road has neither kerbs nor paint.
    return { kind: 'service', drive: true, width: 20, line, y, bridge: false, tunnel: false } as unknown as Road;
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
  // A road with no name carries no field at all.
  assert.ok(!('name' in west.roads[0]));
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
  const tile = logicTiles([{ ...roads[0], name: 'uz:улица Мирзо' }, ...roads.slice(1)], [], {
    turns,
    signals: [],
  }).get('0/0_0');
  assert.ok(tile);
  // The name is written as places.json writes it, on every piece.
  assert.equal(tile.roads.find((r) => r.id.startsWith('7:'))?.name, 'Mirzo köçasi');
  assert.deepEqual(tile.turns.map((t) => t.join(' ')).sort(), [
    '6:4:c6.0.3 4 6:c6.0.3:4 only',
    '7:1:c7.0.1 1 7:1:c7.0.1 no',
    '8:5:2 5 9:5:c9.0.3 only',
    '9:c9.0.3:5 5 8:5:2 no',
  ]);
});

test('a painted street carries its lanes, has kerbs that stop at junctions, and its crossing has bars', () => {
  const flat: Grid = { x0: 0, z0: 0, step: 16, w: 17, h: 17, data: new Float32Array(17 * 17) };
  const road = (a: string, b: string, line: number[], more: Partial<Road> = {}) =>
    ({ a, b, line, y: [0, 0], kind: 'primary', drive: true, width: 14, lanes: [2, 2], ...more }) as unknown as Road;
  const roads = [
    road('1', '2', [20, 100, 80, 100]),
    road('2', '3', [80, 100, 140, 100]),
    road('2', '4', [80, 100, 80, 160]),
  ];
  const mesh = roadMeshes(flat, roads, 0, [[50, 100, 1, 0, 14]]).get('roads 0/0_0');
  assert.ok(mesh);
  assert.equal(mesh.code.filter((c) => c === 34).length, 18, 'three roads of two painted triangles');
  // The east to west road's northern kerb, 7 m off its middle line, stops 8 m short of the junction on both sides.
  const kerb: number[] = [];
  for (let i = 0; i < mesh.position.length; i += 3) {
    const [x, y, z] = mesh.position.slice(i, i + 3);
    if (Math.abs(y - 0.35) < 1e-9 && Math.abs(z - 93) < 0.3) kerb.push(x);
  }
  assert.ok(kerb.length > 0 && kerb.every((x) => x <= 72 || x >= 88));
  const paint = mesh.position.filter((_, i) => i % 3 === 1 && Math.abs(mesh.position[i] - 0.22) < 1e-9);
  assert.equal(paint.length, 13 * 4);
  const bridge = roadMeshes(flat, [road('5', '6', [20, 100, 80, 100], { bridge: true, y: [8, 8] })], 0);
  const lows = bridge.get('roads 0/0_0')?.position.filter((_, i) => i % 3 === 1) ?? [];
  assert.ok(Math.min(...lows) < 0, 'pillars reach the ground');
  // Colours are bytes: a fraction would be cut to black. Asphalt, the darkest, is 10.
  assert.ok(Math.min(...mesh.color) >= 10 && Math.max(...mesh.color) > 150);
  assert.ok(Math.min(...(bridge.get('roads 0/0_0')?.color ?? [0])) >= 10);
});

test('two pieces of a street meet at a bend without a wedge of earth between them', () => {
  const flat: Grid = { x0: 0, z0: 0, step: 16, w: 17, h: 17, data: new Float32Array(17 * 17) };
  const road = (a: string, b: string, line: number[], width = 20) =>
    ({ a, b, line, y: [0, 0], drive: true, kind: 'primary', width, lanes: [6, 0] }) as unknown as Road;
  /** The corners the pieces have within `r` of the node at 100, 100, at a height: each of them once. */
  const corners = (roads: Road[], height: number, from: number, r: number) => {
    const mesh = roadMeshes(flat, roads, 0).get('roads 0/0_0');
    assert.ok(mesh);
    const out = new Set<string>();
    for (let i = 0; i < mesh.position.length; i += 3) {
      const [x, y, z] = mesh.position.slice(i, i + 3);
      const away = Math.hypot(x - 100, z - 100);
      if (Math.abs(y - height) < 1e-9 && away > from && away < r) out.add(`${x.toFixed(3)} ${z.toFixed(3)}`);
    }
    return out;
  };
  // Left and right of the node, and the same place for both pieces, whichever way each of them runs.
  const on = [road('1', '2', [20, 100, 100, 100]), road('2', '3', [100, 100, 180, 120])];
  assert.equal(corners(on, 0.2, 5, 10.6).size, 2);
  assert.equal(corners([on[0], road('3', '2', [180, 120, 100, 100])], 0.2, 5, 10.6).size, 2);
  // Inner and outer edge of the kerb's top, on both sides.
  assert.equal(corners(on, 0.35, 5, 10.6).size, 4);
  // Also where a side street leaves; it goes on by itself.
  assert.equal(corners([...on, road('2', '4', [100, 100, 100, 20], 6)], 0.2, 5, 10.6).size, 2);
  // A crossing street does not go on from the one it ends at.
  assert.ok(corners([on[0], road('2', '3', [100, 100, 100, 180])], 0.2, 5, 10.6).size > 2);
});

test('a slip road inside the carriageway it leaves is drawn from where it comes out; a median keeps its kerbs', () => {
  const flat: Grid = { x0: 0, z0: 0, step: 16, w: 17, h: 17, data: new Float32Array(17 * 17) };
  const road = (a: string, b: string, line: number[], more: Partial<Road> = {}) =>
    ({ a, b, line, y: line.filter((_, i) => i % 2).fill(0), drive: true, ...more }) as unknown as Road;
  const wide = { kind: 'primary', width: 20, lanes: [6, 0] as [number, number] };
  const slip = { kind: 'tertiary', width: 4, lanes: [1, 0] as [number, number] };
  // Off the avenue's middle line, 80 m beside it on its own asphalt, and out over its edge at z 110.
  const line = densify([40, 100, 60, 104, 140, 104, 160, 130, 180, 150]);
  const avenue = [road('0', '1', [0, 100, 40, 100], wide), road('1', '2', [40, 100, 250, 100], wide)];
  const faces = (roads: Road[]) => {
    const mesh = roadMeshes(flat, roads, 0).get('roads 0/0_0');
    assert.ok(mesh);
    return Array.from({ length: mesh.position.length / 3 }, (_, i) => {
      const [x, y, z] = mesh.position.slice(i * 3, i * 3 + 3);
      return { x, y, z, ditch: mesh.uv[i * 2] <= -1, paint: mesh.code[i] };
    });
  };
  const both = faces([...avenue, road('1', '3', line, slip)]);
  const inside = (v: { x: number; z: number }) => v.x > 52 && v.x < 139 && Math.abs(v.z - 100) < 9.5;
  assert.deepEqual(
    both.filter((v) => v.ditch && inside(v)),
    [],
    'no ditch in the middle of the avenue',
  );
  assert.deepEqual(
    both.filter((v) => v.y > 0.3 && inside(v)),
    [],
    'and no kerb',
  );
  assert.ok(both.some((v) => v.ditch && v.z > 125) && both.some((v) => v.y > 0.3 && v.z > 125), 'outside it has both');
  assert.ok(!both.some((v) => v.paint === 1 && inside(v)), 'nor its asphalt over the wider one');
  assert.ok(both.some((v) => v.paint === 1 && v.z > 125));

  // A short lane between two arms of a wider road: its corners lie on them, its middle on neither.
  const arms = [road('1', '2', [0, 80, 250, 80], wide), road('3', '4', [0, 106, 250, 106], wide)];
  const lane = faces([...arms, road('5', '6', [100, 89, 100, 97], slip)]);
  assert.ok(
    lane.some((v) => v.paint === 1),
    'it stays, or there would be a hole',
  );

  // Two halves of one avenue whose drawn widths run into each other: what stands between them is the median.
  const halves = faces([road('1', '2', [0, 100, 250, 100], wide), road('3', '4', [250, 118, 0, 118], wide)]);
  assert.ok(
    halves.some((v) => v.y > 0.3 && Math.abs(v.z - 110) < 0.01) &&
      halves.some((v) => v.y > 0.3 && Math.abs(v.z - 108) < 0.01),
  );
  // A street that goes on narrower keeps its kerbs right up to the change.
  const narrower = faces([
    road('1', '2', [0, 100, 100, 100], wide),
    road('2', '3', [100, 100, 104, 100, 200, 100], { ...wide, width: 10 }),
  ]);
  assert.ok(narrower.some((v) => v.y > 0.3 && v.x > 99 && v.x < 103 && Math.abs(v.z - 95) < 0.3));
});

test('a place is clear when no carriageway runs there, over bridges aside', () => {
  const road = (line: number[], bridge: boolean) =>
    ({ line, y: [3, 3], bridge, drive: true, width: 6 }) as unknown as Road;
  const free = clear([road([0, 0, 8, 0], false), road([100, 100, 108, 100], true)]);
  assert.ok(!free(4, 3) && free(4, 5) && free(104, 100));
  // A bridge is in the way of what reaches higher than it, and of nothing that ends below.
  assert.ok(!free(104, 100, 5) && free(104, 100, 2));
});

test('a line spans from its westmost to its eastmost point', () => {
  assert.deepEqual(extent([5, 100, -3, 200, 9, -50]), [-3, 9]);
});

test('buildings that a landmark stands in for are read from its registry entry', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-lm-'));
  fs.writeFileSync(path.join(folder, 'lm-a.json'), JSON.stringify({ place: { replaces: ['w1', 'r2'] } }));
  fs.writeFileSync(path.join(folder, 'lm-b.json'), JSON.stringify({ code: 'lm-b' }));
  fs.writeFileSync(path.join(folder, 'car-c.json'), JSON.stringify({ place: { replaces: ['w3'] } }));
  assert.deepEqual([...replaced(folder)], ['w1', 'r2']);
  assert.equal(replaced(path.join(folder, 'none')).size, 0);
  fs.rmSync(folder, { recursive: true });
});

test('a part floating over a replaced building goes with it, one on the ground or elsewhere stays', () => {
  const at = (x: number) => [[x, 0, x + 10, 0, x + 10, 10, x, 10]];
  const buildings = [
    { id: 'w1', from: 0, rings: at(0) },
    { id: 'w2', from: 12, rings: at(0) },
    { id: 'w3', from: 0, rings: at(0) },
    { id: 'w4', from: 12, rings: at(100) },
    // Of a building in pieces only the piece that is over the replaced one goes.
    { id: 'r5.0', from: 0, rings: at(100) },
    { id: 'r5.1', from: 12, rings: at(0) },
  ] as Parameters<typeof floating>[1];
  assert.deepEqual(floating(new Set(['w1']), buildings), ['w2', 'r5.1']);
});

test('an id that no building of the city has is named', () => {
  const buildings = [{ id: 'w1' }, { id: 'r5.0' }, { id: 'o77-a' }];
  assert.deepEqual(unknown(new Set(['w1', 'r5', 'o77-a', 'w2']), buildings), ['w2']);
});

test('a painted crossing stands in the one tile that holds its middle, relative to its corner', () => {
  const tiles = logicTiles([], [], { turns: [], signals: [], zebras: [[300.004, 20, 0.6, 0.8, 7]] });
  assert.deepEqual(tiles.get('0/1_0')?.zebras, [[44, 20, 0.6, 0.8, 7]]);
  assert.equal(tiles.size, 1);
});

test('far off a road loses the points it does not need and keeps its bends and humps', () => {
  const line: [number, number, number][] = [
    [0, 0, 0],
    [10, 0, 0.2],
    [20, 0, 0],
    [30, 0.03, 0],
    [40, 0, 0],
  ];
  assert.deepEqual(straightened(line, 0.5, 0.05), [line[0], line[4]]);
  // A hump higher than the road lies above its ground stays, and so does a corner.
  const hump: [number, number, number][] = [
    [0, 0, 0],
    [10, 0.3, 0],
    [20, 0, 0],
  ];
  assert.deepEqual(straightened(hump, 0.5, 0.05), hump);
  const corner: [number, number, number][] = [
    [0, 0, 0],
    [10, 0, 0],
    [10, 0, 10],
  ];
  assert.deepEqual(straightened(corner, 0.5, 0.05), corner);
  assert.deepEqual(straightened(line.slice(0, 2), 0.5, 0.05), line.slice(0, 2));
});

test('the pillars of a high bridge stand in the logic of their tile, and a low one has none', () => {
  const flat: Grid = { x0: 0, z0: 0, step: 16, w: 17, h: 17, data: new Float32Array(17 * 17) };
  const bridge = (y: number) =>
    ({ line: [20, 100, 80, 100], y: [y, y], bridge: true, drive: true, width: 7, kind: 'primary' }) as unknown as Road;
  assert.deepEqual(
    piers(flat, [bridge(8)])
      .get('0/0_0')
      ?.map((p) => [p.x, p.z]),
    [
      [32, 100],
      [56, 100],
    ],
  );
  assert.equal(piers(flat, [bridge(2)]).size, 0);
  // Another bridge a storey lower runs where one of the two would stand.
  const lower = { line: [56, 90, 56, 110], y: [3, 3], bridge: true, drive: true, width: 7 } as unknown as Road;
  assert.deepEqual(
    piers(flat, [bridge(8), lower])
      .get('0/0_0')
      ?.map((p) => p.x),
    [32],
  );
});
