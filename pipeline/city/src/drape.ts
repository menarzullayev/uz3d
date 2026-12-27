/** Flat areas (water, lawns, parking) laid exactly on the terrain mesh of a level, so that nothing pokes through. */
import { TILE, tileAt, tileBounds, tileKey } from '@uz3d/core';
import earcut from 'earcut';
import type { Area, AreaKind } from './areas.ts';
import type { Grid } from './grid.ts';
import { type Color, halfKey, Mesh, meshHeight, type Point, rgb } from './mesh.ts';
import { area } from './shapes.ts';

type Flat = [x: number, z: number];

/** The part of a convex polygon inside a triangle. */
function clip(polygon: Flat[], triangle: Flat[]): Flat[] {
  const [a, b, c] = triangle;
  const turn = Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  let out = polygon;
  for (let i = 0; i < 3 && out.length; i++) {
    const [p, q] = [triangle[i], triangle[(i + 1) % 3]];
    const side = ([x, z]: Flat) => turn * ((q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]));
    const next: Flat[] = [];
    out.forEach((point, k) => {
      const before = out[(k + out.length - 1) % out.length];
      const [s, t] = [side(before), side(point)];
      if (s >= 0 !== t >= 0)
        next.push([
          before[0] + ((point[0] - before[0]) * s) / (s - t),
          before[1] + ((point[1] - before[1]) * s) / (s - t),
        ]);
      if (t >= 0) next.push(point);
    });
    out = next;
  }
  return out;
}

/** Whether all of `points` lie beyond one side of the triangle. */
function apart(points: Flat[], [a, b, c]: Flat[]) {
  const turn = Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  return [
    [a, b],
    [b, c],
    [c, a],
  ].some(([p, q]) => points.every(([x, z]) => turn * ((q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0])) <= 0));
}

/**
 * Triangles covering the rings (the outline first, then its holes, each [x, z, ...]), cut along the cells of the
 * terrain of `level` and raised `above` it. `height` is that terrain's height.
 */
export function drape(rings: number[][], level: number, height: (x: number, z: number) => number, above: number) {
  const step = (TILE * 2 ** level) / 16;
  const flat = rings.flat();
  const holes: number[] = [];
  for (let at = 0, i = 0; i + 1 < rings.length; i++) {
    at += rings[i].length;
    holes.push(at / 2);
  }
  const index = earcut(flat, holes);
  const out: Point[][] = [];
  for (let t = 0; t < index.length; t += 3) {
    const triangle = [0, 1, 2].map((k): Flat => [flat[index[t + k] * 2], flat[index[t + k] * 2 + 1]]);
    const xs = triangle.map((p) => p[0]);
    const zs = triangle.map((p) => p[1]);
    for (let j = Math.floor(Math.min(...zs) / step); j * step < Math.max(...zs); j++)
      for (let i = Math.floor(Math.min(...xs) / step); i * step < Math.max(...xs); i++) {
        const [x0, z0, x1, z1] = [i * step, j * step, (i + 1) * step, (j + 1) * step];
        // A long thin triangle has a wide box: skip the cells it does not reach.
        const cell: Flat[] = [
          [x0, z0],
          [x1, z0],
          [x1, z1],
          [x0, z1],
        ];
        if (apart(cell, triangle)) continue;
        // The two halves of a cell, split the way the terrain mesh splits it.
        for (const half of [
          [
            [x0, z0],
            [x0, z1],
            [x1, z1],
          ],
          [
            [x0, z0],
            [x1, z0],
            [x1, z1],
          ],
        ] as Flat[][]) {
          const piece = clip(triangle, half);
          for (let k = 2; k < piece.length; k++) {
            const three = [piece[0], piece[k - 1], piece[k]];
            const [a, b, c] = three;
            if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < 0.02) continue;
            out.push(three.map(([x, z]): Point => [x, height(x, z) + above, z]));
          }
        }
      }
  }
  return out;
}

/**
 * Colour and height above the ground of each kind. All stay under the roads. A higher one covers a lower one: the client
 * paints them in the order they have in the file, because from afar the depth buffer cannot tell these heights apart.
 * Where one covers a whole triangle of the ground, that triangle takes its colour instead (see `areaMeshes`).
 */
const LOOK: Record<AreaKind, [Color, number]> = {
  // The lowest of all: a lawn or a pool inside a square lies over its stones.
  paved: [rgb('b0ab9e'), 0.015],
  grass: [rgb('6f8a4a'), 0.03],
  wood: [rgb('4f6b38'), 0.05],
  pitch: [rgb('8c5f4a'), 0.07],
  parking: [rgb('5c5d60'), 0.09],
  water: [rgb('4a7086'), 0.11],
};

/** What covers what, from the ground up: the `lift` of each kind. The roads go over all of them (`ROAD_LIFT`). */
const LIFT: Record<AreaKind, number> = { paved: 1, grass: 2, wood: 3, pitch: 4, parking: 4, water: 5 };
export const ROAD_LIFT = 6;

/** Farther levels keep water and green ground only, and only what is large enough to be seen. */
export function showsArea(level: number, { kind, rings, width }: Area) {
  if (level < 2) return true;
  if (kind === 'parking' || kind === 'pitch') return false;
  // A water course comes in short pieces: its width says how far it is seen, not the size of a piece.
  if (width !== undefined) return width >= (level === 2 ? 8 : 20);
  return Math.abs(area(rings[0])) >= [1000, 1000, 3000, 20_000, 100_000][level];
}

/**
 * The areas of one level as meshes by tile. With `floor`, a triangle of the ground that one area covers whole is put there
 * in its colour (for `terrainMesh`), and neither that area nor those under it are drawn over it: the phone paints the
 * ground once, and large areas cost no triangles of their own.
 */
export function areaMeshes(grid: Grid, areas: Area[], level: number, floor?: Map<string, Color>) {
  const step = (TILE * 2 ** level) / 16;
  const height = (x: number, z: number) => meshHeight(grid, level, x, z);
  const pieces: { triangle: Point[]; color: Color; lift: number; rank: number; half: string }[] = [];
  /** How high up in the order the area is that covers a triangle of the ground whole. */
  const covered = new Map<string, number>();
  for (const [rank, one] of areas.toSorted((a, b) => LOOK[a.kind][1] - LOOK[b.kind][1]).entries()) {
    if (!showsArea(level, one)) continue;
    const [color, above] = LOOK[one.kind];
    const taken = new Map<string, number>();
    // Seen from farther off the depth is coarser, so the gaps widen with the level.
    for (const triangle of drape(one.rings, level, height, Math.min(above * (1 + level / 3), 0.19))) {
      const [a, b, c] = triangle;
      const [x, z] = [(a[0] + b[0] + c[0]) / 3 / step, (a[2] + b[2] + c[2]) / 3 / step];
      const [i, j] = [Math.floor(x), Math.floor(z)];
      const half = halfKey(i, j, z - j >= x - i ? 0 : 1);
      pieces.push({ triangle, color, lift: LIFT[one.kind], rank, half });
      const size = Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2;
      taken.set(half, (taken.get(half) ?? 0) + size);
    }
    if (floor)
      for (const [half, size] of taken)
        if (size > (0.999 * step * step) / 2) {
          floor.set(half, color);
          covered.set(half, rank);
        }
  }
  const meshes = new Map<string, Mesh>();
  for (const { triangle, color, lift, rank, half } of pieces) {
    if (rank <= (covered.get(half) ?? -1)) continue;
    const [a, b, c] = triangle;
    const t = tileAt((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3, level);
    let mesh = meshes.get(tileKey(t));
    if (!mesh) meshes.set(tileKey(t), (mesh = new Mesh()));
    const { x, z } = tileBounds(t);
    mesh.lift = lift;
    mesh.face(
      triangle.map(([px, py, pz]): Point => [px - x, py, pz - z]),
      [0, 1, 0],
      color,
    );
  }
  return meshes;
}
