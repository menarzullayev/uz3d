import assert from 'node:assert/strict';
import test from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { FACADES as CLIENT } from '../../../apps/web/src/world/atlas.ts';
import { glb } from '../src/glb.ts';
import type { Grid } from '../src/grid.ts';
import type { Building } from '../src/merge.ts';
import {
  addBuilding,
  addWall,
  blankSpots,
  columns,
  FACADES,
  Mesh,
  meshHeight,
  type Point,
  sides,
  terrainMesh,
} from '../src/mesh.ts';
import { area, minRect, simplify } from '../src/shapes.ts';

/** Every triangle of the mesh: its corners and which way its front faces. */
function triangles(mesh: Mesh) {
  const out: { corners: Point[]; middle: Point; front: Point }[] = [];
  const at = (i: number) => mesh.position.slice(i * 3, i * 3 + 3) as Point;
  for (let t = 0; t < mesh.index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at(mesh.index[t + k]));
    const [u, v] = [b.map((x, i) => x - a[i]), c.map((x, i) => x - a[i])];
    const front: Point = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    out.push({ corners: [a, b, c], middle: a.map((x, i) => (x + b[i] + c[i]) / 3) as Point, front });
  }
  return out;
}
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const hill: Grid = (() => {
  const data = new Float32Array(65 * 65);
  for (let j = 0; j < 65; j++) for (let i = 0; i < 65; i++) data[j * 65 + i] = Math.sin(i / 3) * 5 + j;
  return { x0: -256, z0: -256, step: 16, w: 65, h: 65, data };
})();

const block = (rings: number[][], extra: Partial<Building> = {}): Building => ({
  id: 'w1',
  kind: 'house',
  levels: 1,
  height: 4,
  base: 0,
  from: 0,
  roof: 'gabled',
  source: 'default',
  rings,
  ...extra,
});

test('buildings face outwards, roofs up, courtyards into the yard', () => {
  const square = [0, 0, 20, 0, 20, 10, 0, 10];
  for (const [roof, level] of [
    ['gabled', 0],
    ['hipped', 0],
    ['flat', 0],
    ['gabled', 1],
    ['gabled', 3],
  ] as const) {
    // Also given clockwise: the source does not promise an order.
    for (const ring of [square, [0, 10, 20, 10, 20, 0, 0, 0]]) {
      const mesh = new Mesh(level < 2);
      addBuilding(mesh, block([ring], { roof }), level, 0, 0, 0);
      for (const t of triangles(mesh))
        assert.ok(
          dot(t.front, [t.middle[0] - 10, t.middle[1] - 1, t.middle[2] - 5]) > 0,
          `${roof} at level ${level} shows its back`,
        );
      const top = Math.max(...mesh.position.filter((_, i) => i % 3 === 1));
      assert.equal(top, level || roof === 'flat' ? (roof === 'flat' ? 4 : 5) : 6);
      assert.equal(mesh.uv.length, level < 2 ? (mesh.position.length / 3) * 2 : 0);
    }
  }
  const yard = new Mesh();
  addBuilding(
    yard,
    block(
      [
        [0, 0, 30, 0, 30, 30, 0, 30],
        [10, 10, 20, 10, 20, 20, 10, 20],
      ],
      { roof: 'flat' },
    ),
    0,
    0,
    0,
    0,
  );
  for (const t of triangles(yard)) {
    if (Math.abs(t.front[1]) > 0) assert.ok(t.front[1] > 0);
    else if (t.middle[0] >= 10 && t.middle[0] <= 20 && t.middle[2] >= 10 && t.middle[2] <= 20)
      assert.ok(dot(t.front, [15 - t.middle[0], 0, 15 - t.middle[2]]) > 0);
  }
  assert.ok(
    Math.abs(
      triangles(yard)
        .filter((t) => t.front[1] > 0)
        .reduce((s, t) => s + t.front[1] / 2, 0) - 800,
    ) < 1e-6,
  );
});

test('ground faces up, skirts outwards, neighbours share their edge and roads know the mesh height', () => {
  const a = terrainMesh(hill, { level: 0, ix: 0, iz: 0 });
  const all = triangles(a);
  assert.equal(all.length, 16 * 16 * 2 + 4 * 16 * 2);
  for (const t of all.slice(0, 512)) assert.ok(t.front[1] > 0);
  for (const t of all.slice(512)) assert.ok(dot(t.front, [t.middle[0] - 128, 0, t.middle[2] - 128]) > 0);
  const b = terrainMesh(hill, { level: 0, ix: 1, iz: 0 });
  const edge = (m: Mesh, x: number) => Array.from({ length: 17 }, (_, j) => m.position[(j * 17 + x) * 3 + 1]);
  assert.deepEqual(edge(a, 16), edge(b, 0));
  // A point inside a triangle of the level 1 mesh (32 m cells) lies on that triangle.
  const coarse = terrainMesh(hill, { level: 1, ix: 0, iz: 0 });
  for (const t of triangles(coarse).slice(0, 512)) {
    const [p, q, r] = t.corners;
    const y = 0.2 * p[1] + 0.3 * q[1] + 0.5 * r[1];
    const x = 0.2 * p[0] + 0.3 * q[0] + 0.5 * r[0];
    const z = 0.2 * p[2] + 0.3 * q[2] + 0.5 * r[2];
    assert.ok(Math.abs(meshHeight(hill, 1, x, z) - y) < 1e-4);
  }
});

test('outlines get simpler and boxier', () => {
  const bumpy = [0, 0, 10, 0.3, 20, 0, 20, 20, 0, 20];
  assert.deepEqual(simplify(bumpy, 1), [0, 0, 20, 0, 20, 20, 0, 20]);
  assert.ok(Math.abs(Math.abs(area(minRect([0, 0, 10, 10, 8, 12, -2, 2]))) - 40) < 1e-9);
});

test('a file holds what was drawn', async () => {
  const mesh = new Mesh(true);
  addBuilding(mesh, block([[0, 0, 20, 0, 20, 10, 0, 10]]), 0, 0, 0, 0);
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.readBinary(await glb(mesh));
  const [primitive] = doc.getRoot().listMeshes()[0].listPrimitives();
  assert.equal(primitive.getIndices()?.getCount(), mesh.index.length);
  assert.ok(primitive.getAttribute('COLOR_0') && primitive.getAttribute('TEXCOORD_0'));
  assert.equal(primitive.getAttribute('_CODE')?.getCount(), mesh.code.length);
});

test('a road keeps its width at a bend', () => {
  const edge = sides(
    [
      [0, 0, 0],
      [8, 0, 0],
      [8, 0, 8],
    ],
    10,
  );
  const [left, right] = edge[1];
  // Half the width away from both straights.
  assert.deepEqual(
    [left, right].map((p) => [Math.round(p[0] * 1e6) / 1e6, Math.round(p[2] * 1e6) / 1e6]),
    [
      [13, -5],
      [3, 5],
    ],
  );
});

test('a roof with a ridge is only put on a convex outline', () => {
  const mesh = new Mesh();
  const dart = [0, 0, 10, 0, 3, 3, 0, 10];
  addBuilding(mesh, block([dart]), 0, 0, 0, 0);
  // Nothing rises over ground outside the outline, as the ridge of a gable across the notch would.
  for (const t of triangles(mesh)) if (t.front[1] > 0) assert.ok(t.middle[0] + t.middle[2] <= 13);
});

test('a file keeps heights to a few centimetres on the largest tile', async () => {
  const mesh = new Mesh();
  mesh.face(
    [
      [0, 0.2, 0],
      [4096, 100, 0],
      [4096, 37.3, 4096],
    ],
    [0, 1, 0],
    [1, 1, 1],
  );
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.readBinary(await glb(mesh));
  const node = doc.getRoot().listNodes()[0];
  const position = node.getMesh()?.listPrimitives()[0].getAttribute('POSITION');
  const [scale, move] = [node.getScale(), node.getTranslation()];
  for (let i = 0; i < 3; i++) {
    const at = position?.getElement(i, []).map((v, k) => v * scale[k] + move[k]) ?? [];
    const exact = [0, 1, 2].map((k) => mesh.position[i * 3 + k]);
    // The order of the corners may change in the file.
    const nearest = [0, 1, 2].map((c) => Math.hypot(...at.map((v, k) => v - mesh.position[c * 3 + k])));
    assert.ok(Math.min(...nearest) < 0.1, `corner ${exact} moved by ${Math.min(...nearest)}`);
  }
});

test('walls carry the facade of their kind, in whole bays, with floor lines from the ground', () => {
  assert.deepEqual([...FACADES], [...CLIENT]);
  const mesh = new Mesh(true);
  addBuilding(
    mesh,
    block([[0, 0, 20, 0, 20, 10, 0, 10]], { kind: 'panel', roof: 'flat', levels: 4, height: 12 }),
    0,
    0,
    0,
    0,
  );
  const walls = mesh.code.flatMap((layer, i) => (layer ? [i] : []));
  assert.equal(walls.length, 16);
  assert.ok(walls.every((i) => mesh.code[i] % 16 === FACADES.indexOf('panel')));
  assert.equal(new Set(walls.map((i) => mesh.code[i])).size, 1);
  const u = walls.map((i) => mesh.uv[i * 2]);
  assert.deepEqual([...new Set(u)].sort(), [0, 3, 7]);
  // A metre of wall goes into the ground: a third of a floor below the first floor line.
  assert.ok(Math.abs(Math.min(...walls.map((i) => mesh.uv[i * 2 + 1])) + 1 / 3) < 1e-9);
});

test('a mahalla house has one gate, in its longest wall', () => {
  const house = (levels: number) => {
    const mesh = new Mesh(true);
    const outline = [[0, 0, 15, 0, 15, 6, 0, 6]];
    addBuilding(mesh, block(outline, { kind: 'house', roof: 'flat', levels, height: 3 * levels }), 0, 0, 0, 0);
    const xs = mesh.position.filter((_, i) => i % 3 === 0);
    assert.ok(Math.min(...xs) >= 0 && Math.max(...xs) <= 15, 'every part of the wall stays on it');
    return mesh.code.flatMap((layer, i) => (layer % 16 === FACADES.indexOf('gate') ? [mesh.uv[i * 2]] : []));
  };
  const gate = house(1);
  assert.equal(gate.length, 4);
  assert.ok(gate.every((u) => u >= 0 && u <= 5));
  assert.deepEqual(house(2), []);
});

test('a yard wall is two faces and no top, with a picture that packs well', () => {
  const mesh = new Mesh(true);
  addWall(mesh, { line: [0, 0, 7, 0], height: 2.2, tone: 0 }, 0, 0, () => 5);
  assert.equal(mesh.triangles, 4);
  assert.ok(
    mesh.normal.every((v, i) => i % 3 !== 1 || v === 0),
    'no face looks up',
  );
  assert.ok(mesh.position.every((v, i) => i % 3 !== 2 || Math.abs(v) === 0.02));
  assert.deepEqual([...new Set(mesh.uv)].sort(), [-0.125, 0, 1, 2.25]);
});

test('a canopy is a roof on posts, open underneath, and nothing hangs on its walls', () => {
  const shed: Building = {
    id: 'w1',
    kind: 'canopy',
    levels: 1,
    height: 4,
    base: 10,
    from: 0,
    roof: 'flat',
    source: 'default',
    rings: [[0, 0, 20, 0, 20, 8, 0, 8]],
  };
  const posts = columns(shed);
  assert.equal(posts.length, 4 + 2 + 4 + 2);
  assert.deepEqual(blankSpots(shed, 0.5), []);
  const mesh = new Mesh(true);
  addBuilding(mesh, shed, 0, 0, 0, 0);
  const heights = new Set(mesh.position.filter((_, i) => i % 3 === 1));
  // The foot of the posts, the underside of the roof and its top: no wall in between.
  assert.deepEqual(
    [...heights].sort((a, b) => a - b),
    [9, 13.55, 14],
  );
  const far = new Mesh(true);
  addBuilding(far, shed, 2, 0, 0, 0);
  assert.ok(far.triangles < 20, `${far.triangles}`);
});
