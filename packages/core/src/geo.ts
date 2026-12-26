/**
 * One flat metric frame for the whole city: transverse Mercator on WGS84, centred on Amir Temur square, scale 1.
 * x = east, z = south, y = up (metres above the origin's ground level). 20 km from the centre the scale error is 5 ppm.
 * The database keeps WGS84; this frame is only for drawing, physics and the game.
 */
export const ORIGIN = { lon: 69.2797, lat: 41.3113 } as const;
/** The same projection for GDAL, PostGIS and pyproj. Its northing is minus our z. */
export const PROJ4 = `+proj=tmerc +lat_0=${ORIGIN.lat} +lon_0=${ORIGIN.lon} +k=1 +x_0=0 +y_0=0 +ellps=WGS84 +units=m +no_defs`;

const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const RAD = Math.PI / 180;

/** Length of the meridian from the equator. */
function meridian(lat: number): number {
  const e4 = E2 * E2;
  const e6 = e4 * E2;
  return (
    A *
    ((1 - E2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * lat -
      ((3 * E2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * lat) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * lat) -
      ((35 * e6) / 3072) * Math.sin(6 * lat))
  );
}
const M0 = meridian(ORIGIN.lat * RAD);

export function toWorld(lon: number, lat: number): { x: number; z: number } {
  const p = lat * RAD;
  const cos = Math.cos(p);
  const t = Math.tan(p) ** 2;
  const c = EP2 * cos * cos;
  const a = (lon - ORIGIN.lon) * RAD * cos;
  const n = A / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
  const x = n * (a + ((1 - t + c) * a ** 3) / 6 + ((5 - 18 * t + t * t + 72 * c - 58 * EP2) * a ** 5) / 120);
  const north =
    meridian(p) -
    M0 +
    n *
      Math.tan(p) *
      (a ** 2 / 2 +
        ((5 - t + 9 * c + 4 * c * c) * a ** 4) / 24 +
        ((61 - 58 * t + t * t + 600 * c - 330 * EP2) * a ** 6) / 720);
  return { x, z: 0 - north };
}

export function toLonLat(x: number, z: number): { lon: number; lat: number } {
  const mu = (M0 - z) / (A * (1 - E2 / 4 - (3 * E2 * E2) / 64 - (5 * E2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const p =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu);
  const c = EP2 * Math.cos(p) ** 2;
  const t = Math.tan(p) ** 2;
  const s = 1 - E2 * Math.sin(p) ** 2;
  const n = A / Math.sqrt(s);
  const r = (A * (1 - E2)) / s ** 1.5;
  const d = x / n;
  const lat =
    p -
    ((n * Math.tan(p)) / r) *
      (d ** 2 / 2 -
        ((5 + 3 * t + 10 * c - 4 * c * c - 9 * EP2) * d ** 4) / 24 +
        ((61 + 90 * t + 298 * c + 45 * t * t - 252 * EP2 - 3 * c * c) * d ** 6) / 720);
  const lon =
    (d - ((1 + 2 * t + c) * d ** 3) / 6 + ((5 - 2 * c + 28 * t - 3 * c * c + 8 * EP2 + 24 * t * t) * d ** 5) / 120) /
    Math.cos(p);
  return { lon: ORIGIN.lon + lon / RAD, lat: lat / RAD };
}
