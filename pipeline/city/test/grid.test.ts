import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parentTile, type TileId } from '@uz3d/core';
import { type Grid, loadGrid, sample, saveGrid, tileHeights } from '../src/grid.ts';
import { BBOX } from '../src/sources.ts';
import { extent, STEP } from '../src/terrain.ts';

// Rough ground over 8 x 8 level 0 tiles around the origin, so that a wrong offset shows up.
const N = 8 * 16 + 1;
const grid: Grid = {
  x0: -1024,
  z0: -1024,
  step: 16,
  w: N,
  h: N,
  data: Float32Array.from({ length: N * N }, (_, i) => ((i * 7919) % 997) / 100),
};
const edge = (v: number[], f: (i: number) => number) => Array.from({ length: 17 }, (_, i) => v[f(i)]);
const [north, south, west, east] = [
  (i: number) => i,
  (i: number) => 16 * 17 + i,
  (i: number) => i * 17,
  (i: number) => i * 17 + 16,
];

test('neighbouring tiles of every level share their edge heights', () => {
  for (let level = 0; level < 3; level++) {
    const n = 8 / 2 ** level;
    for (let ix = -n / 2; ix < n / 2 - 1; ix++)
      for (let iz = -n / 2; iz < n / 2 - 1; iz++) {
        const a = tileHeights(grid, { level, ix, iz });
        assert.deepEqual(edge(a, east), edge(tileHeights(grid, { level, ix: ix + 1, iz }), west));
        assert.deepEqual(edge(a, south), edge(tileHeights(grid, { level, ix, iz: iz + 1 }), north));
      }
  }
});

test('a coarser tile passes through every second point of its children', () => {
  const child: TileId = { level: 0, ix: -2, iz: 3 };
  const c = tileHeights(grid, child);
  const p = tileHeights(grid, parentTile(child));
  // The child is the western, southern quarter of its parent: parent row 8..16, column 0..8.
  for (let i = 0; i <= 8; i++) assert.equal(c[i * 2], p[8 * 17 + i]);
});

test('heights are read between the nodes and held beyond the edge', () => {
  const [a, b] = [grid.data[0], grid.data[1]];
  assert.equal(sample(grid, -1024, -1024), a);
  assert.ok(Math.abs(sample(grid, -1016, -1024) - (a + b) / 2) < 1e-6);
  assert.equal(sample(grid, -9999, -9999), a);
  assert.equal(sample(grid, 9999, 9999), grid.data[grid.data.length - 1]);
});

test('a saved grid reads back the same', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-grid-'));
  saveGrid(dir, 'g', grid, { originHeight: 450 });
  assert.deepEqual(loadGrid(dir, 'g'), grid);
});

test('the terrain covers the whole area in whole 4 km blocks', () => {
  const e = extent(BBOX);
  for (const v of [e.x0, e.z0, e.x1, e.z1]) assert.ok(v % 4096 === 0);
  assert.ok(e.x0 < -19282 && e.x1 > 18493 && e.z0 < -15430 && e.z1 > 17890);
  assert.equal((e.w - 1) * STEP, e.x1 - e.x0);
  assert.equal((e.h - 1) * STEP, e.z1 - e.z0);
});
