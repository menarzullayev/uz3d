// The list of all tiles of the city. It is long, so everybody shares one: one download, one reading.
import { type CityManifest, cityManifest } from '@uz3d/core';

declare module './feature.ts' {
  interface Services {
    /** The tile city's manifest, from the world once it has read it. */
    cityManifest: CityManifest;
  }
}

let reading: Promise<CityManifest> | undefined;
export function readManifest(): Promise<CityManifest> {
  reading ??= fetch('assets/city/manifest.json')
    .then(async (r) => {
      if (!r.ok) throw new Error('no city tiles: pnpm --filter @uz3d/pipeline-city tiles');
      return cityManifest.parse(await r.json());
    })
    .catch((e) => {
      reading = undefined; // whoever asks next tries again
      throw e;
    });
  return reading;
}
