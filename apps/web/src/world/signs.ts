// Which shop signs are drawn. No three.js and no network here, so that it can be tested alone.

/** The middle of a sign, the way it looks (on the map), its width in metres, the name, and 1 if lit all night: `signs.json`. */
export type Sign = [
  x: number,
  y: number,
  z: number,
  nx: number,
  nz: number,
  width: number,
  name: string,
  night: number,
];

/** The nearest `most` signs within `range` metres of (x, z) that are seen from there: a sign has no back. */
export function choose(signs: readonly Sign[], x: number, z: number, range: number, most: number) {
  const near: [number, Sign][] = [];
  for (const sign of signs) {
    const [dx, dz] = [x - sign[0], z - sign[2]];
    const d = Math.hypot(dx, dz);
    if (d < range && dx * sign[3] + dz * sign[4] > 0) near.push([d, sign]);
  }
  return near
    .sort((a, b) => a[0] - b[0])
    .slice(0, most)
    .map(([, sign]) => sign);
}

/**
 * Keeps every chosen sign in the slot it already has, so that it is not lettered again, empties the slots of the others
 * and seats the new ones. Gives the slots that changed.
 */
export function seat(slots: (Sign | undefined)[], chosen: readonly Sign[]) {
  const wanted = new Set(chosen);
  const changed: number[] = [];
  for (const [i, sign] of slots.entries()) {
    if (sign && !wanted.delete(sign)) {
      slots[i] = undefined;
      changed.push(i);
    }
  }
  let i = 0;
  for (const sign of wanted) {
    while (slots[i]) i++;
    slots[i] = sign;
    if (!changed.includes(i)) changed.push(i);
  }
  return changed;
}
