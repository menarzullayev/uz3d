// The streets the two maps are drawn from. The prototype hands all of its own to the world; the tile city comes as
// logic tiles near the player (the small map) and one overview file of its main roads (the big one).
import type { TileLogic } from '@uz3d/core';

export type Street = { p: number[]; width: number; name?: string; speed?: number };
export interface Bounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export function boundsOf(streets: readonly Street[]): Bounds {
  const box = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  for (const { p } of streets)
    for (let i = 0; i < p.length; i += 2) {
      box.minX = Math.min(box.minX, p[i]);
      box.maxX = Math.max(box.maxX, p[i]);
      box.minZ = Math.min(box.minZ, p[i + 1]);
      box.maxZ = Math.max(box.maxZ, p[i + 1]);
    }
  return box;
}

/** The roads with traffic of one logic tile whose corner is at (x, z), in city metres. */
export const tileStreets = (x: number, z: number, tile: TileLogic): Street[] =>
  tile.roads
    .filter((r) => r.lanes[0] > 0 || r.lanes[1] > 0)
    // `name` is in the tiles of newer cities only
    .map((r: TileLogic['roads'][number] & { name?: string }) => ({
      width: r.width,
      p: r.line.map((v, i) => v + (i % 2 ? z : x)),
      ...(r.name && { name: r.name }),
      ...(r.speed && { speed: r.speed }),
    }));

/**
 * `city/overview.json`, asked of the map team. A road is [class, x, z, dx, dz, ...]: class 0 main, 1 secondary, 2
 * tertiary; the first point, then steps; all in whole `unit`s of metres. Roads that meet share that end point.
 */
export interface Overview {
  format: 1;
  unit: number;
  roads: number[][];
}
/** Metres each class is drawn wide. */
const WIDTH = [30, 22, 16];

export const fromOverview = ({ unit, roads }: Overview): Street[] =>
  roads.map(([kind, x, z, ...steps]) => {
    const p = [x * unit, z * unit];
    for (let i = 0; i < steps.length; i += 2) p.push((x += steps[i]) * unit, (z += steps[i + 1]) * unit);
    return { p, width: WIDTH[kind] ?? WIDTH[2] };
  });

/** Undefined while the city has no such file: the maps then know only the streets around the start. */
export async function overview(): Promise<Street[] | undefined> {
  const response = await fetch('assets/city/overview.json');
  if (!response.ok) return undefined;
  const file = (await response.json()) as Overview;
  return file.format === 1 ? fromOverview(file) : undefined;
}
