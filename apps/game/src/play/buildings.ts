// The whole city's buildings for buying and owning, read from the logic tiles around whoever asks: all 600 000 at once
// would be too much of the server's memory.
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { type Building, type BuildingIndex, distanceTo, leastOf, PROPERTY } from '@uz3d/core/rules/index';
import {
  cityIndex,
  cityManifest,
  indexPath,
  logicPath,
  type TileId,
  type TileLogic,
  tileAt,
  tileBounds,
  tileKey,
} from '@uz3d/core/tile';

/**
 * A building stands in one tile, that of its centre, though the comment in core/tile says in every one it touches; it
 * reaches this far out of it at most, metres.
 */
const OVERHANG = 250;
/** Tiles held, the least lately used leaving first. */
const HELD = 2000;

export function cityBuildings(assets: string): BuildingIndex & { find(ids: readonly string[]): Promise<void> } {
  const manifest = cityManifest.parse(JSON.parse(readFileSync(path.join(assets, 'city', 'manifest.json'), 'utf8')));
  const listed = cityIndex(
    manifest,
    manifest.format === 2 ? readFileSync(path.join(assets, indexPath(manifest.version))) : undefined,
  );
  const held = new Map<string, Building[]>();
  /** Every building somebody has stood by or owns: what `get` knows. */
  const kept = new Map<string, Building>();

  const file = (t: TileId) => path.join(assets, logicPath(t, manifest.version));
  /** In world metres. */
  const parse = (raw: string, t: TileId): Building[] => {
    const { x, z } = tileBounds(t);
    return (JSON.parse(raw) as TileLogic).buildings.map(({ id, outline, height }) => ({
      id,
      outline: outline.map((v, i) => v + (i % 2 ? z : x)),
      height,
    }));
  };
  const load = (t: TileId): Building[] => {
    const key = tileKey(t);
    const found = held.get(key);
    if (found) held.delete(key);
    const buildings = found ?? (listed.logic(t) ? parse(readFileSync(file(t), 'utf8'), t) : []);
    held.set(key, buildings);
    if (held.size > HELD) held.delete(held.keys().next().value!);
    return buildings;
  };

  return {
    get: (id) => kept.get(id),
    nearest(x, z) {
      const far = PROPERTY.reach + OVERHANG;
      const [from, to] = [tileAt(x - far, z - far), tileAt(x + far, z + far)];
      let best: Building | undefined;
      let near: number = PROPERTY.reach;
      for (let ix = from.ix; ix <= to.ix; ix++) {
        for (let iz = from.iz; iz <= to.iz; iz++) {
          for (const b of load({ level: 0, ix, iz })) {
            const d = distanceTo(b.outline, x, z);
            if (d <= near) {
              best = b;
              near = d;
            }
          }
        }
      }
      if (best) kept.set(best.id, best);
      return best;
    },
    least(x, z, rank) {
      // By the tile of its centre: one whose centre is farther than this is not looked at.
      const [from, to] = [
        tileAt(x - PROPERTY.around, z - PROPERTY.around),
        tileAt(x + PROPERTY.around, z + PROPERTY.around),
      ];
      const lot: Building[] = [];
      for (let ix = from.ix; ix <= to.ix; ix++) {
        for (let iz = from.iz; iz <= to.iz; iz++) lot.push(...load({ level: 0, ix, iz }));
      }
      const best = leastOf(lot, rank);
      if (best) kept.set(best.id, best);
      return best;
    },
    /** Looks through the whole city for buildings owned when the server started, so that they are shown in their place. */
    async find(ids) {
      const wanted = new Set(ids.filter((id) => !kept.has(id)));
      for (const t of listed.logicTiles()) {
        if (!wanted.size) return;
        try {
          for (const b of parse(await readFile(file(t), 'utf8'), t)) if (wanted.delete(b.id)) kept.set(b.id, b);
        } catch (e) {
          // One broken tile does not hide the buildings in all the others.
          console.error(`play: tile ${tileKey(t)} could not be read,`, (e as Error).message);
        }
      }
    },
  };
}
