// Places one walks into, below or inside the city, as assets/places/<code>.json describes them (team art draws them):
// their doors, floors and walls.
import { city, FOOT, type Solids } from './foot.ts';
import { under } from './ground.ts';

export interface Door {
  /** Out in the city: one stands on the ground there. */
  street: { x: number; z: number; yaw: number };
  inside: { x: number; y: number; z: number; yaw: number };
}
export interface Place {
  code: string;
  name: { uz: string; ru: string; en: string };
  doors: Door[];
  /** Floor and stair triangles, nine numbers each: x, y, z of the three corners, in city metres. */
  decks: number[];
  /** Closed outlines x, z, ... that are walls while one's feet are between the two heights. */
  walls: { y: number[]; outline: number[] }[];
}

/** Metres from a door within which it can be used. */
export const REACH = 1.5;

/** What one walks on and into inside a place. `y` is where the feet are when one comes in. */
export function solidsOf({ decks, walls }: Place, y: number): Solids {
  const triangles = Array.from({ length: decks.length / 9 }, (_, i) => decks.slice(9 * i, 9 * i + 9));
  const rings = walls.map((w) => ({ y: w.y, solids: city([w.outline], [], () => {}) }));
  /** The feet as last asked about: which walls stand is a matter of height. */
  let feet = y;
  return {
    /** Out of reach where the place has no floor, so that nobody walks off its edge. */
    floor(x, z, from = feet) {
      feet = from;
      let top = Number.NEGATIVE_INFINITY;
      for (const triangle of triangles) {
        const h = under(triangle, x, z);
        if (h !== undefined && h <= from + FOOT.step && h > top) top = h;
      }
      return top === Number.NEGATIVE_INFINITY ? Number.POSITIVE_INFINITY : top;
    },
    push(x, z, radius) {
      // Twice: pushed out of one wall of a corner, one may stand in the other.
      for (let pass = 0; pass < 2; pass++)
        for (const ring of rings) if (feet >= ring.y[0] && feet <= ring.y[1]) [x, z] = ring.solids.push(x, z, radius);
      return [x, z];
    },
  };
}

/** The place whose floor is under these feet. */
export const placeAt = (places: Place[], x: number, y: number, z: number) =>
  places.find((p) => Math.abs(solidsOf(p, y).floor(x, z) - y) < 0.5);

/** The door within reach: from the street any place's, from inside the doors of the place one is in. */
export function doorAt(places: Place[], inside: Place | undefined, x: number, y: number, z: number) {
  for (const place of inside ? [inside] : places)
    for (const door of place.doors) {
      const at = inside ? door.inside : door.street;
      if (Math.hypot(x - at.x, z - at.z) < REACH && (!inside || Math.abs(y - door.inside.y) < REACH))
        return { place, door };
    }
}
