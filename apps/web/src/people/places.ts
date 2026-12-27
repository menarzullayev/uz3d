// Places one walks into, below or inside the city, as assets/places/<code>.json describes them (team art draws them):
// their doors, floors and walls.
import { city, FOOT, type Solids } from './foot.ts';
import { under } from './ground.ts';

export interface Door {
  /** Out in the city: one stands on the ground there. */
  /** `walls` stand in the street round the entrance, such as the parapet of a metro stair. */
  street: { x: number; z: number; yaw: number; walls?: Place['walls'] };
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

/** Whether a point is on a porch: the ground between the walls round a door in the street, and a step around it. */
export function porchesOf(places: Place[]) {
  const boxes = places.flatMap((place) =>
    place.doors.flatMap(({ street: { walls } }) => {
      if (!walls?.length) return [];
      const at = walls.flatMap((w) => w.outline);
      const [xs, zs] = [at.filter((_, i) => i % 2 === 0), at.filter((_, i) => i % 2)];
      return [[Math.min(...xs) - 1.5, Math.max(...xs) + 1.5, Math.min(...zs) - 1.5, Math.max(...zs) + 1.5]];
    }),
  );
  return (x: number, z: number) => boxes.some(([x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1);
}

/** What one walks on and into inside a place. `y` is where the feet are when one comes in. */
export function solidsOf({ decks, walls }: Place, y: number) {
  const triangles = Array.from({ length: decks.length / 9 }, (_, i) => decks.slice(9 * i, 9 * i + 9));
  // The walls of one band of heights are looked up together: a hall has hundreds of them.
  // A loop: `Map.groupBy` is missing from Safari before 17.4.
  const bands = new Map<string, Place['walls']>();
  for (const w of walls) bands.set(`${w.y}`, [...(bands.get(`${w.y}`) ?? []), w]);
  const rings = [...bands.values()].map((band) => ({
    y: band[0].y,
    solids: city(
      band.map((w) => w.outline),
      [],
      () => {},
    ),
  }));
  /** The feet as last asked about: which walls stand is a matter of height. */
  let feet = y;
  /** The highest floor one can step onto from `from`; out of reach where there is none. */
  function highest(x: number, z: number, from: number) {
    let top = Number.NEGATIVE_INFINITY;
    for (const triangle of triangles) {
      const h = under(triangle, x, z);
      if (h !== undefined && h <= from + FOOT.step && h > top) top = h;
    }
    return top === Number.NEGATIVE_INFINITY ? Number.POSITIVE_INFINITY : top;
  }
  return {
    highest,
    /** Out of reach where the place has no floor, so that nobody walks off its edge. */
    floor(x: number, z: number, from = feet) {
      feet = from;
      return highest(x, z, from);
    },
    push(x: number, z: number, radius: number): [number, number] {
      // Twice: pushed out of one wall of a corner, one may stand in the other.
      for (let pass = 0; pass < 2; pass++)
        for (const ring of rings) if (feet >= ring.y[0] && feet <= ring.y[1]) [x, z] = ring.solids.push(x, z, radius);
      return [x, z];
    },
  } satisfies Solids & { highest: typeof highest };
}

/** The place whose floor is under these feet, or under one who is in the middle of a jump there. */
export const placeAt = (places: Place[], x: number, y: number, z: number) =>
  places.find((p) => {
    const above = y - solidsOf(p, y).highest(x, z, y);
    return above > -0.5 && above < 1.2;
  });

/** The door within reach: from the street any place's, from inside the doors of the place one is in. */
export function doorAt(places: Place[], inside: Place | undefined, x: number, y: number, z: number) {
  for (const place of inside ? [inside] : places)
    for (const door of place.doors) {
      const at = inside ? door.inside : door.street;
      if (Math.hypot(x - at.x, z - at.z) < REACH && (!inside || Math.abs(y - door.inside.y) < REACH))
        return { place, door };
    }
}
