// Which tiles the city has. Everybody shares one: one download, one reading.
import { type CityIndex, cityIndex, cityManifest, indexPath } from '@uz3d/core';

declare module './feature.ts' {
  interface Services {
    /** The tile city's list of tiles, from the world once it has read it. */
    cityIndex: CityIndex;
  }
}

let reading: Promise<CityIndex> | undefined;
export function readCity(): Promise<CityIndex> {
  reading ??= read().catch((e) => {
    reading = undefined; // whoever asks next tries again
    throw e;
  });
  return reading;
}

async function get(path: string, cache: RequestCache) {
  const response = await fetch(`assets/${path}`, { cache });
  if (!response.ok)
    throw new Error(`no city tiles (${response.status} ${path}): pnpm --filter @uz3d/pipeline-city tiles`);
  return response;
}

async function read() {
  // The manifest changes with every build, so the server is asked each time; what lies under its version never does.
  const manifest = cityManifest.parse(await (await get('city/manifest.json', 'no-cache')).json());
  if (manifest.format === 1) return cityIndex(manifest);
  const index = async (cache: RequestCache) =>
    cityIndex(manifest, new Uint8Array(await (await get(indexPath(manifest.version), cache)).arrayBuffer()));
  // A copy that broke off is asked for once more, past the cache.
  return index('default').catch(() => index('reload'));
}
