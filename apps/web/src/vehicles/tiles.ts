// The logic tiles around the car, for its physics: ground, decks, walls and trunks of the streamed city.
import { cityManifest, logicPath, TILE, type TileId, type TileLogic, tileKey } from '@uz3d/core';
import type { Physics } from '@uz3d/core/physics';

const ASSETS = 'assets/';
/** A tile that did not arrive is asked for again after this long, ms. */
const RETRY = 5000;
const TIMEOUT = 20_000;

export async function followTiles(
  physics: Pick<Physics, 'add' | 'remove'>,
  /** Told of every tile that comes (with its data) and goes. */
  changed?: (key: string, x: number, z: number, tile?: TileLogic) => void,
) {
  const response = await fetch(`${ASSETS}city/manifest.json`);
  if (!response.ok) throw new Error('no city tiles: pnpm --filter @uz3d/pipeline-city tiles');
  const manifest = cityManifest.parse(await response.json());
  const exist = new Set(manifest.logic);
  const held = new Map<string, TileId>(),
    coming = new Set<string>(),
    failed = new Map<string, number>();

  const load = async (key: string, t: TileId) => {
    coming.add(key);
    try {
      const file = await fetch(ASSETS + logicPath(t, manifest.version), { signal: AbortSignal.timeout(TIMEOUT) });
      if (!file.ok) throw new Error(`${file.status}`);
      const tile = (await file.json()) as TileLogic;
      physics.add(key, t.ix * TILE, t.iz * TILE, tile);
      held.set(key, t);
      changed?.(key, t.ix * TILE, t.iz * TILE, tile);
    } catch (e) {
      failed.set(key, performance.now() + RETRY);
      console.error(`logic tile ${key}`, e);
    } finally {
      coming.delete(key);
    }
  };

  /** Loads the 3 x 3 tiles around a place and lets go of the far ones. Resolves when the new ones are in, or failed. */
  return (x: number, z: number) => {
    const ix = Math.floor(x / TILE),
      iz = Math.floor(z / TILE);
    const waits: Promise<void>[] = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const t = { level: 0, ix: ix + dx, iz: iz + dz },
          key = tileKey(t);
        if (!exist.has(key) || held.has(key) || coming.has(key) || (failed.get(key) ?? 0) > performance.now()) continue;
        waits.push(load(key, t));
      }
    // One ring further is kept, so that driving along a border does not load the same tiles again and again.
    for (const [key, t] of held)
      if (Math.max(Math.abs(t.ix - ix), Math.abs(t.iz - iz)) > 2) {
        physics.remove(key);
        held.delete(key);
        changed?.(key, t.ix * TILE, t.iz * TILE);
      }
    return Promise.all(waits);
  };
}
