import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assetEntry,
  cityIndex,
  cityManifest,
  LAYERS,
  type Layer,
  LEVELS,
  packIndex,
  parentTile,
  parseTileKey,
  TILE,
  tileAt,
  tileBounds,
  tileKey,
  tileLogic,
} from '../src/index.ts';

test('tiles cover negative coordinates without a gap', () => {
  assert.deepEqual(tileAt(-0.01, 0), { level: 0, ix: -1, iz: 0 });
  assert.deepEqual(tileAt(TILE, -TILE), { level: 0, ix: 1, iz: -1 });
  for (const [x, z] of [
    [-1234.5, 987.6],
    [15000, -19999],
    [0, 0],
  ]) {
    for (let level = 0; level < 5; level++) {
      const t = tileAt(x, z, level);
      const b = tileBounds(t);
      assert.ok(x >= b.x && x < b.x + b.size && z >= b.z && z < b.z + b.size);
      assert.deepEqual(parseTileKey(tileKey(t)), t);
      if (level < 4) assert.deepEqual(parentTile(t), tileAt(x, z, level + 1));
    }
  }
  for (const bad of ['5/0_0', '0/1', '../0_0', '0/1_2/x', '']) assert.throws(() => parseTileKey(bad));
});

test('a manifest with an unknown layer or a wrong version name is refused', () => {
  const good = {
    format: 1,
    version: 'toshkent-1',
    created: '2026-12-27T00:00:00Z',
    sources: [],
    layers: { buildings: { '0/1_2': [10, 2, 0, 9] } },
    logic: ['1_2'],
  };
  assert.ok(cityManifest.safeParse(good).success);
  assert.ok(!cityManifest.safeParse({ ...good, layers: { clouds: {} } }).success);
  assert.ok(!cityManifest.safeParse({ ...good, version: '../x' }).success);
});

test('the index of a city says what the packed counts said, and refuses a byte too few or too many', () => {
  const counts = {
    terrain: { '0/-3_-2': 640, '0/4_5': 512, '4/-1_-1': 10, '4/0_0': 7 },
    buildings: { '0/4_5': 395104, '1/2_2': 1 },
    trees: { '0/-3_-2': 740 },
  };
  const { grid, layers, bytes } = packIndex(counts);
  assert.deepEqual(layers, { terrain: 5, buildings: 2, trees: 1 });
  const manifest = cityManifest.parse({
    format: 2,
    version: 'toshkent-2',
    created: '2026-12-27T00:00:00Z',
    sources: [],
    grid,
    layers,
  });
  const index = cityIndex(manifest, bytes);
  for (const [layer, rows] of Object.entries(counts))
    for (const [key, triangles] of Object.entries(rows)) {
      const t = parseTileKey(key);
      assert.ok(index.has(layer as Layer, t), `${layer} ${key}`);
      const told = index.triangles(layer as Layer, t);
      assert.ok(Math.abs(told - triangles) <= triangles * 0.1, `${layer} ${key}: ${told} for ${triangles}`);
    }
  // Nothing else is there, also outside the grid and in layers and levels the city lacks.
  let listed = 0;
  for (const layer of LAYERS)
    for (let level = 0; level < LEVELS; level++)
      for (let ix = -40; ix < 40; ix++)
        for (let iz = -40; iz < 40; iz++) if (index.has(layer, { level, ix, iz })) listed++;
  assert.equal(listed, 7);
  assert.equal(index.triangles('water', { level: 0, ix: 4, iz: 5 }), 0);
  assert.ok(index.logic({ level: 0, ix: 4, iz: 5 }) && !index.logic({ level: 0, ix: 4, iz: 4 }));
  assert.deepEqual(index.logicTiles().map(tileKey), ['0/-3_-2', '0/4_5']);
  assert.throws(() => cityIndex(manifest, bytes.subarray(1)), /bytes/);
  assert.throws(() => cityIndex(manifest, new Uint8Array(bytes.length + 1)), /bytes/);
  assert.throws(() => cityIndex(manifest), /bytes/);
});

test('a city listed tile by tile is still read', () => {
  const index = cityIndex(
    cityManifest.parse({
      format: 1,
      version: 'toshkent-1',
      created: '2026-12-27T00:00:00Z',
      sources: [],
      layers: { buildings: { '0/1_2': [10, 2, 0, 9] } },
      logic: ['0/1_2'],
    }),
  );
  const t = { level: 0, ix: 1, iz: 2 };
  assert.ok(index.has('buildings', t) && !index.has('water', t) && index.logic(t));
  assert.equal(index.triangles('buildings', t), 2);
  assert.deepEqual(index.logicTiles(), [t]);
});

test('an asset needs all three quality tiers, a source and a path inside the asset folder', () => {
  const f = [{ path: 'cars/cobalt-0.glb', bytes: 5, sha256: 'a'.repeat(64) }];
  const good = {
    code: 'car-cobalt',
    kind: 'vehicle',
    name: { uz: 'Cobalt' },
    files: { low: f, mid: f, high: f },
    source: [{ title: 'x', author: 'y', date: '2026-12-27' }],
  };
  assert.ok(assetEntry.safeParse(good).success);
  assert.ok(!assetEntry.safeParse({ ...good, files: { low: f, high: f } }).success);
  assert.ok(!assetEntry.safeParse({ ...good, source: [] }).success);
  assert.ok(!assetEntry.safeParse({ ...good, files: { low: [{ ...f[0], path: '/etc/x' }], mid: f, high: f } }).success);
});

test('road points need heights, turning rules know only two words', () => {
  const road = {
    id: 'r1',
    nodes: ['a', 'b'],
    line: [0, 0, 10, 0],
    y: [0, 5.5],
    width: 7,
    lanes: [1, 1],
    kind: 'primary',
    speed: 60,
  };
  const good = {
    buildings: [],
    posts: [],
    roads: [road],
    turns: [['r1', 'b', 'r2', 'no']],
    signals: ['b'],
    heights: Array(289).fill(0),
  };
  assert.ok(tileLogic.safeParse(good).success);
  assert.ok(!tileLogic.safeParse({ ...good, roads: [{ ...road, y: [0] }] }).success);
  assert.ok(!tileLogic.safeParse({ ...good, turns: [['r1', 'b', 'r2', 'maybe']] }).success);
});
