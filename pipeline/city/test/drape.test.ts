import assert from 'node:assert/strict';
import test from 'node:test';
import { areaMeshes, drape, ROAD_LIFT, showsArea } from '../src/drape.ts';
import type { Grid } from '../src/grid.ts';
import { joined, Mesh, meshHeight, type Point, rgb, terrainMesh } from '../src/mesh.ts';

// Bumpy ground: a different height at every grid point.
const data = new Float32Array(17 * 17).map((_, i) => ((i * 7919) % 13) * 0.5);
const grid: Grid = { x0: 0, z0: 0, step: 16, w: 17, h: 17, data };
const ground = (x: number, z: number) => meshHeight(grid, 0, x, z);
const area = (triangles: Point[][]) =>
  triangles.reduce(
    (sum, [a, b, c]) => sum + Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2,
    0,
  );

test('a laid area covers its outline less its holes and follows the ground everywhere', () => {
  const lawn = [
    [10, 10, 90, 20, 80, 90, 20, 70],
    [40, 40, 60, 40, 60, 60, 40, 60],
  ];
  const triangles = drape(lawn, 0, ground, 0.05);
  const ring = (r: number[]) => {
    let twice = 0;
    for (let i = 0; i < r.length; i += 2) {
      const j = (i + 2) % r.length;
      twice += r[i] * r[j + 1] - r[j] * r[i + 1];
    }
    return Math.abs(twice) / 2;
  };
  assert.ok(Math.abs(area(triangles) - (ring(lawn[0]) - ring(lawn[1]))) < 1);
  // Not only at the corners: inside every triangle it lies the same height above the ground.
  for (const [a, b, c] of triangles) {
    const middle = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3);
    assert.ok(Math.abs(middle[1] - ground(middle[0], middle[2]) - 0.05) < 1e-6);
  }
});

test('far levels drop small areas and parking, and keep wide water', () => {
  const square = (s: number) => [[0, 0, s, 0, s, s, 0, s]];
  assert.ok(showsArea(0, { kind: 'parking', rings: square(5) }));
  assert.ok(!showsArea(2, { kind: 'parking', rings: square(500) }));
  assert.ok(
    !showsArea(3, { kind: 'grass', rings: square(100) }) && showsArea(3, { kind: 'grass', rings: square(200) }),
  );
  assert.ok(showsArea(4, { kind: 'water', rings: square(5), width: 25 }));
  assert.ok(!showsArea(3, { kind: 'water', rings: square(5), width: 10 }));
  const tiles = areaMeshes(grid, [{ kind: 'water', rings: [[200, 10, 300, 10, 300, 40, 200, 40]] }], 0);
  assert.deepEqual([...tiles.keys()].sort(), ['0/0_0', '0/1_0']);
  const east = tiles.get('0/1_0');
  assert.ok(east?.position.every((v, i) => i % 3 !== 0 || (v >= 0 && v <= 256)));
});

test('a triangle of the ground covered whole takes the colour of the highest such area, and nothing is drawn under it', () => {
  // Two cells of 16 m: a square covers both, grass covers the first only, water a corner of the second.
  const rect = (x0: number, z0: number, x1: number, z1: number) => [[x0, z0, x1, z0, x1, z1, x0, z1]];
  const floor = new Map<string, [number, number, number]>();
  const mesh = areaMeshes(
    grid,
    [
      { kind: 'paved', rings: rect(0, 0, 32, 16) },
      { kind: 'grass', rings: rect(0, 0, 16, 16) },
      { kind: 'water', rings: rect(20, 4, 24, 8) },
    ],
    0,
    floor,
  ).get('0/0_0');
  assert.deepEqual(
    [...floor].sort().map(([half, c]) => [half, c.join()]),
    [
      ['0 0 0', rgb('6f8a4a').join()],
      ['0 0 1', rgb('6f8a4a').join()],
      ['1 0 0', rgb('b0ab9e').join()],
      ['1 0 1', rgb('b0ab9e').join()],
    ],
  );
  // Only the water is left to draw over the ground.
  assert.ok(mesh);
  assert.deepEqual(
    [...new Set(mesh.index.map((i) => mesh.color.slice(i * 3, i * 3 + 3).join()))],
    [rgb('4a7086').join()],
  );
  const ground = terrainMesh(grid, { level: 0, ix: 0, iz: 0 }, floor);
  const colours = (k: number) => ground.color.slice(ground.index[k] * 3, ground.index[k] * 3 + 3).join();
  assert.equal(ground.color.length, ground.position.length);
  assert.deepEqual(
    [0, 3, 6, 9, 12].map((k) => colours(k)),
    ['6f8a4a', '6f8a4a', 'b0ab9e', 'b0ab9e', '8f8a74'].map((c) => rgb(c).join()),
  );
});

test('flat areas are written lowest first, so that painting them in file order gets the overlaps right', () => {
  const square = [10, 10, 60, 10, 60, 60, 10, 60];
  const mesh = areaMeshes(
    grid,
    [
      { kind: 'water', rings: [square] },
      { kind: 'paved', rings: [square] },
      { kind: 'grass', rings: [square] },
    ],
    0,
  ).get('0/0_0');
  assert.ok(mesh);
  const colours = [...new Set(mesh.index.map((i) => mesh.color.slice(i * 3, i * 3 + 3).join()))];
  assert.deepEqual(
    colours,
    ['b0ab9e', '6f8a4a', '4a7086'].map((c) => rgb(c).join()),
  );
});

test('the ground of a tile is one mesh: every vertex says what it lies on, and what is higher says so', () => {
  const square = [10, 10, 60, 10, 60, 60, 10, 60];
  const flats = areaMeshes(
    grid,
    [
      { kind: 'paved', rings: [square] },
      { kind: 'water', rings: [square] },
    ],
    0,
  ).get('0/0_0');
  const roads = new Mesh(true);
  roads.lift = ROAD_LIFT;
  roads.face(
    [
      [0, 9, 0],
      [0, 9, 7],
      [30, 9, 7],
    ],
    [0, 1, 0],
    rgb('333333'),
    [
      [0, 1],
      [2, 1],
      [2, 5],
    ],
    1,
  );
  const terrain = terrainMesh(grid, { level: 0, ix: 0, iz: 0 });
  assert.ok(flats);
  const one = joined([terrain, flats, undefined, roads]);
  const vertices = one.position.length / 3;
  assert.equal(one.triangles, terrain.triangles + flats.triangles + roads.triangles);
  assert.deepEqual(
    [one.normal.length, one.color.length, one.uv.length, one.code.length, one.lifts.length],
    [3 * vertices, 3 * vertices, 2 * vertices, vertices, vertices],
  );
  // The ground, the square, the water over it, the road over everything.
  assert.deepEqual([...new Set(one.lifts)], [0, 1, 5, ROAD_LIFT]);
  // The road's triangle still points at the road's corners, with what the client draws there.
  const corners = one.index.slice(-3);
  assert.deepEqual(
    corners.map((i) => [one.position[3 * i + 1], one.code[i], one.lifts[i]]),
    [
      [9, 1, ROAD_LIFT],
      [9, 1, ROAD_LIFT],
      [9, 1, ROAD_LIFT],
    ],
  );
  assert.ok(one.uv.slice(0, 2 * (vertices - 3)).every((v) => v === 0));
});
