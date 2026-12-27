// Which detail of its model every tree around the camera gets. No three.js and no network here, so that it can be tested alone.

/** The trees of one tile: for each kind of plant, x, y, z of every tree in city metres. */
export type Grove = Map<string, Float32Array>;

/** A number of a place, the same every time: turns and sizes the tree that stands there. */
export const spot = (x: number, z: number) => {
  const h = Math.imul(Math.round(x * 10), 0x27d4eb2d) ^ Math.imul(Math.round(z * 10), 0x165667b1);
  return ((Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0) % 4096) / 4096;
};

/** A tree this near may reach into the picture from behind or beside the camera, metres. */
const CLOSE = 15;

/**
 * Whether a tree at (px, pz), `d` metres away, can be in the picture of a camera at (x, z) that looks along (fx, fz)
 * and sees `half` radians to either side; π or more is all around.
 */
export function cone(x: number, z: number, fx: number, fz: number, half: number) {
  const least = half < Math.PI ? Math.cos(half) : -1;
  return (px: number, pz: number, d: number) => d < CLOSE || (px - x) * fx + (pz - z) * fz >= d * least;
}

/**
 * Gives every tree closer than the last of `ranges` to (x, z) a detail level: 0 within `ranges[0]` metres, 1 within
 * `ranges[1]`, 2 beyond. Trees that `seen` says are not in the picture are left out. One kind takes at most `caps[level]` trees of a level; the rest drop to the next one, and past
 * the last they are not drawn. Groves must come nearest first, so that the near trees get the detail.
 */
export function arrange(
  groves: Iterable<Grove>,
  x: number,
  z: number,
  ranges: readonly [number, number, number],
  caps: readonly [number, number, number],
  put: (kind: string, level: number, index: number, px: number, py: number, pz: number) => void,
  seen: (px: number, pz: number, d: number) => boolean = () => true,
): Map<string, [number, number, number]> {
  const counts = new Map<string, [number, number, number]>();
  for (const grove of groves)
    for (const [kind, places] of grove) {
      let used = counts.get(kind);
      if (!used) counts.set(kind, (used = [0, 0, 0]));
      for (let i = 0; i < places.length; i += 3) {
        const d = Math.hypot(places[i] - x, places[i + 2] - z);
        let level = d < ranges[0] ? 0 : d < ranges[1] ? 1 : d < ranges[2] ? 2 : 3;
        if (level < 3 && !seen(places[i], places[i + 2], d)) continue;
        while (level < 3 && used[level] >= caps[level]) level++;
        if (level < 3) put(kind, level, used[level]++, places[i], places[i + 1], places[i + 2]);
      }
    }
  return counts;
}
