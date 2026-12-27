/** Flat areas (water, lawns, parking) laid exactly on the terrain mesh of a level, so that nothing pokes through. */
import { TILE } from '@uz3d/core';
import earcut from 'earcut';
import type { Point } from './mesh.ts';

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
