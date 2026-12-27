/** Body colours seen in the streets of Tashkent, white first; the number is how many cars in a hundred. */
const SEEN: [paint: number, share: number][] = [
  [0xf3f3f0, 46],
  [0xb9bec3, 15],
  [0x17191c, 11],
  [0x5d6267, 10],
  [0xd8cfb8, 6],
  [0x1f3f6e, 5],
  [0x7b1c22, 4],
  [0x2f5a45, 3],
];
export const STREET_PAINTS = SEEN.flatMap(([paint, share]) => Array<number>(share).fill(paint));
/** A body colour for vehicle number `n`: the same number, the same colour. */
export const paintFor = (n: number) => STREET_PAINTS[(Math.imul(n + 1, 0x9e3779b1) >>> 0) % STREET_PAINTS.length];
