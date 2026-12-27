// Tashkent TV tower, 375 m: three inclined legs, the shaft with its observation decks and a striped mast.
const WHITE = '#dcdcd6';
const GLASS = '#3b6f9f';
const RED = '#c4433a';
const STEEL = '#c9ced4';

export default function tvtower(k, level) {
  const sides = [16, 8, 6][level];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const out = (r, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
    // The leaning tube ends square to its own axis, so it starts under the ground for the whole foot to stand.
    k.tube([out(49.5, -3), out(26, 44), out(12, 76), out(5, 98)], [4.6, 3.4, 2.8, 2], [10, 6, 3][level], WHITE);
  }
  k.cylinder(4.6, 7, 100, sides, WHITE);
  /** A round gallery: a flared floor, a band of windows and a sloping roof. */
  const deck = (y, r, h) => {
    k.cylinder(r, r * 0.55, h * 0.4, sides, WHITE, [0, y, 0]);
    k.cylinder(r, r, h * 0.35, sides, GLASS, [0, y + h * 0.4, 0]);
    k.cylinder(r * 0.6, r, h * 0.25, sides, WHITE, [0, y + h * 0.75, 0]);
  };
  deck(94, 19, 11);
  if (level < 2) deck(114, 14, 8);
  k.cylinder(3, 4.6, 100, sides, WHITE, [0, 100, 0]);
  deck(196, 9, 7);
  if (level === 0) deck(222, 6, 5);
  const stripes = [10, 6, 2][level];
  const radius = (t) => 2.6 - 2.2 * t;
  for (let i = 0; i < stripes; i++)
    k.cylinder(radius((i + 1) / stripes), radius(i / stripes), 175 / stripes, [8, 6, 4][level], i % 2 ? STEEL : RED, [
      0,
      200 + (175 * i) / stripes,
      0,
    ]);
}
