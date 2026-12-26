import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assetEntry,
  cityManifest,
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
