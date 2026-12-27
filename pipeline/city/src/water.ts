/** The drawn water of each level 0 tile, for its logic file: who places things has to know where the ponds are. */
import { TILE, tileKey } from '@uz3d/core';
import type { Area } from './areas.ts';
import { area, bounds, simplify } from './shapes.ts';

/** Which side of a line across the tile stays: axis (0 is x), where the line is, and the side. */
const EDGES = [
  [0, 0, 1],
  [0, TILE, -1],
  [1, 0, 1],
  [1, TILE, -1],
];

/** The part of a ring [x, z, ...] that lies in the square from 0 to TILE (Sutherland-Hodgman). */
export function clipped(ring: number[]): number[] {
  let out = ring;
  for (const [axis, at, side] of EDGES) {
    const next: number[] = [];
    for (let i = 0, j = out.length - 2; i < out.length; j = i, i += 2) {
      const [was, is] = [(out[j + axis] - at) * side >= 0, (out[i + axis] - at) * side >= 0];
      if (was !== is) {
        const t = (at - out[j + axis]) / (out[i + axis] - out[j + axis]);
        next.push(out[j] + (out[i] - out[j]) * t, out[j + 1] + (out[i + 1] - out[j + 1]) * t);
      }
      if (is) next.push(out[i], out[i + 1]);
    }
    out = next;
  }
  return out;
}

/**
 * By tile key, the outlines of the water in that tile, metres from its corner, to half a metre: a river is cut at the
 * edges. An island counts as water.
 */
export function waterOutlines(areas: Area[]): Map<string, number[][]> {
  const out = new Map<string, number[][]>();
  for (const { kind, rings } of areas) {
    if (kind !== 'water') continue;
    const ring = simplify(rings[0], 0.5);
    const [x0, z0, x1, z1] = bounds(ring);
    for (let ix = Math.floor(x0 / TILE); ix <= Math.floor(x1 / TILE); ix++)
      for (let iz = Math.floor(z0 / TILE); iz <= Math.floor(z1 / TILE); iz++) {
        const piece = clipped(ring.map((v, i) => v - (i % 2 ? iz : ix) * TILE));
        // What only touches the edge of the tile has no ground in it.
        if (piece.length < 6 || Math.abs(area(piece)) < 0.5) continue;
        const key = tileKey({ level: 0, ix, iz });
        const list = out.get(key) ?? [];
        out.set(key, list);
        list.push(piece.map((v) => Math.round(v * 10) / 10 || 0));
      }
  }
  return out;
}
