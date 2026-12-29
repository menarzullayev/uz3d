// The name of the street the car is on, told on a little plate by the small map when it changes.
import { inScript, type Lang } from '@uz3d/i18n';
import type { Street } from './roads.ts';

/** Metres past a road's edge that still count as on it. */
const MARGIN = 3;
/** Along a road is within 45° of it either way: the street one only crosses does not count. */
const ALONG = Math.SQRT1_2;
/** Seconds a new street has to hold before it is told: a crossing or a turn does not flash its name. */
const HOLD = 1;

/** The name of the nearest road the car at (x, z) is driving along; none where that road has none. */
export const streetAt = (streets: Iterable<Street>, x: number, z: number, yaw: number): string | undefined =>
  roadAt(streets, x, z, yaw)?.name;

/** The nearest road the car at (x, z) is driving along. */
export function roadAt(streets: Iterable<Street>, x: number, z: number, yaw: number): Street | undefined {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  let near = Infinity;
  let found: Street | undefined;
  for (const road of streets) {
    const { p } = road;
    const reach = road.width / 2 + MARGIN;
    for (let i = 2; i < p.length; i += 2) {
      const dx = p[i] - p[i - 2];
      const dz = p[i + 1] - p[i - 1];
      const long = Math.hypot(dx, dz);
      if (!long || Math.abs(dx * fx + dz * fz) < ALONG * long) continue;
      const t = Math.min(1, Math.max(0, ((x - p[i - 2]) * dx + (z - p[i - 1]) * dz) / (long * long)));
      const off = Math.hypot(x - p[i - 2] - t * dx, z - p[i - 1] - t * dz);
      if (off <= reach && off < near) {
        near = off;
        found = road;
      }
    }
  }
  return found;
}

/** Told every `dt` seconds what the car is on; gives a name back only when the street has changed. */
export function createStreet() {
  let told: string | undefined;
  let next: string | undefined;
  let held = 0;
  return (name: string | undefined, dt: number): string | undefined => {
    if (name !== next) {
      next = name;
      held = 0;
    }
    if (!name || name === told || (held += dt) < HOLD) return;
    told = name;
    return name;
  };
}

/** The streets' own names in Russian or English, from the city's list: the big map writes them so. */
export function ownNames(json: unknown, lang: Lang): Map<string, string> {
  const own = new Map<string, string>();
  const list = (json as { places?: Record<string, unknown>[] } | undefined)?.places;
  if ((lang !== 'ru' && lang !== 'en') || !Array.isArray(list)) return own;
  for (const p of list) {
    // the better known stand first
    if (p?.kind !== 'street' || typeof p.name !== 'string' || own.has(p.name)) continue;
    const name = p[lang];
    if (typeof name === 'string' && name) own.set(p.name, name);
  }
  return own;
}

export const spelt = (name: string, lang: Lang, own: ReadonlyMap<string, string>) =>
  own.get(name) ?? inScript(lang, name);
