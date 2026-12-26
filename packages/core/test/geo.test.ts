import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ORIGIN, toLonLat, toWorld } from '../src/index.ts';

// Reference values: gdaltransform (PROJ) with PROJ4 from geo.ts; northing = -z.
const PROJ = [
  [69.2797, 41.3113, 0, 0],
  [69.2401, 41.2995, -3316.62613852772, -1309.74937534978],
  [69.05, 41.15, -19281.9792121901, -17888.2812612563],
  [69.48, 41.46, 16734.5736888428, 16534.1928007841],
  [69.33, 41.2, 4219.18160018393, -12359.6304055676],
];

test('the city frame agrees with PROJ to a millimetre, in both directions', () => {
  for (const [lon, lat, east, north] of PROJ) {
    const w = toWorld(lon, lat);
    assert.ok(Math.hypot(w.x - east, w.z + north) < 0.001, `${lon} ${lat}: ${w.x} ${w.z}`);
    const g = toLonLat(w.x, w.z);
    assert.ok(Math.abs(g.lon - lon) < 1e-8 && Math.abs(g.lat - lat) < 1e-8, `${g.lon} ${g.lat}`);
  }
});

test('north is minus z, east is plus x', () => {
  assert.ok(toWorld(ORIGIN.lon, ORIGIN.lat + 0.01).z < -1000);
  assert.ok(toWorld(ORIGIN.lon + 0.01, ORIGIN.lat).x > 800);
});
