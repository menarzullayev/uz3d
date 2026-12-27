/**
 * The bare ground of the whole city on the grid of the tile heights.
 *   pnpm --filter @uz3d/pipeline-city terrain
 * Reads the frozen sources, writes <assets>/build/city/terrain.{json,bin}. Needs Docker.
 */
import fs from 'node:fs';
import path from 'node:path';
import { LEVELS, PROJ4, TILE, toWorld } from '@uz3d/core';
import { assets, docker, sourceFile } from './env.ts';
import { sample, saveGrid } from './grid.ts';
import { ground } from './ground.ts';
import { BBOX } from './sources.ts';

/** Spacing of the heights a level 0 tile carries. */
export const STEP = TILE / 16;

/** The grid covers whole blocks of the coarsest level, so that every tile has ground. */
export function extent(bbox: readonly [number, number, number, number]) {
  const block = TILE * 2 ** (LEVELS - 1);
  const [west, south, east, north] = bbox;
  const corners = [toWorld(west, south), toWorld(east, south), toWorld(west, north), toWorld(east, north)];
  const down = (v: number) => Math.floor(v / block) * block;
  const up = (v: number) => Math.ceil(v / block) * block;
  const x0 = down(Math.min(...corners.map((c) => c.x)));
  const z0 = down(Math.min(...corners.map((c) => c.z)));
  const x1 = up(Math.max(...corners.map((c) => c.x)));
  const z1 = up(Math.max(...corners.map((c) => c.z)));
  return { x0, z0, x1, z1, w: (x1 - x0) / STEP + 1, h: (z1 - z0) / STEP + 1 };
}

if (import.meta.main) {
  const start = performance.now();
  const stage = (n: number, name: string) =>
    console.log(`Progress: ${n}/3 ${name}, elapsed ${((performance.now() - start) / 1000).toFixed(0)} s`);
  const { x0, z0, x1, z1, w, h } = extent(BBOX);
  const out = path.join(assets, 'build', 'city');
  const work = path.join(out, 'terrain-work');
  fs.mkdirSync(work, { recursive: true });

  stage(1, `elevation, land cover and buildings on a ${w} x ${h} grid`);
  const files = ['copernicus-glo30', 'worldcover', 'osm-city'].map(sourceFile);
  // Pixel centres sit on the grid nodes; GDAL's northing is minus our z.
  const half = STEP / 2;
  docker(
    work,
    ['sh', '/gdal/terrain.sh', PROJ4, x0 - half, -z1 - half, x1 + half, -z0 + half, STEP, ...files].map(String),
  );

  stage(2, 'ground without roofs and trees');
  const read = (name: string, bytes: number) => {
    const b = fs.readFileSync(path.join(work, name));
    if (b.length !== w * h * bytes) throw new Error(`${name}: ${b.length} bytes, expected ${w * h * bytes}`);
    return b;
  };
  const dsm = new Float32Array(new Uint8Array(read('dsm.raw', 4)).buffer);
  const cover = read('cover.raw', 1);
  // Known limit: roofs are only known inside BBOX; the margin of the grid relies on the opening alone.
  const built = read('built.raw', 1);
  // A cell a quarter under roofs, or under tree crowns (WorldCover class 10), does not show the ground.
  const covered = new Uint8Array(w * h);
  for (let i = 0; i < covered.length; i++) covered[i] = built[i] >= 25 || cover[i] === 10 ? 1 : 0;
  const data = ground(dsm, covered, w, h, { radius: 4, tolerance: 2, smooth: 3 });

  stage(3, 'writing');
  const grid = { x0, z0, step: STEP, w, h, data };
  const originHeight = sample(grid, 0, 0);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < data.length; i++) {
    data[i] -= originHeight;
    min = Math.min(min, data[i]);
    max = Math.max(max, data[i]);
  }
  saveGrid(out, 'terrain', grid, { originHeight });
  fs.rmSync(work, { recursive: true, force: true });
  const share = covered.reduce((a, b) => a + b, 0) / covered.length;
  console.log(
    `${w} x ${h} nodes, ${(100 * share).toFixed(1)}% covered, origin ${originHeight.toFixed(2)} m above sea level, ` +
      `y from ${min.toFixed(1)} to ${max.toFixed(1)} m, ${((performance.now() - start) / 1000).toFixed(0)} s`,
  );
}
