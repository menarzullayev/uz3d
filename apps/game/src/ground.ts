// The height of the ground under a place, from the city's logic tiles: claimed heights are held against it.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { bilinear } from '@uz3d/core/physics/terrain';
import { cityIndex, cityManifest, indexPath, logicPath, tileAt, tileBounds, tileKey } from '@uz3d/core/tile';

/** Undefined where it is not known: outside the city, or a tile that cannot be read. */
export type Ground = (x: number, z: number) => number | undefined;

export function cityGround(assets: string): Ground {
  const read = (file: string) => readFileSync(path.join(assets, file));
  const manifest = cityManifest.parse(JSON.parse(read('city/manifest.json').toString()));
  const listed = cityIndex(manifest, manifest.format === 2 ? read(indexPath(manifest.version)) : undefined);
  // A tile is read when somebody first stands in it (1 ms at the most) and stays: the whole city is 50 MB of heights.
  const held = new Map<string, number[] | undefined>();
  return (x, z) => {
    const t = tileAt(x, z);
    const key = tileKey(t);
    if (!held.has(key)) {
      let heights: number[] | undefined;
      try {
        if (listed.logic(t)) heights = JSON.parse(read(logicPath(t, manifest.version)).toString()).heights;
      } catch (e) {
        console.error(`ground: tile ${key} is not readable,`, (e as Error).message);
      }
      held.set(key, heights);
    }
    const heights = held.get(key);
    const corner = tileBounds(t);
    return heights && bilinear(heights, x - corner.x, z - corner.z);
  };
}
