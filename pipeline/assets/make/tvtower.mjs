// Tashkent TV tower, 375 m: three inclined legs, the shaft with its two saucers and the ringed drum of the transmitters,
// and a striped mast.
const WHITE = '#dcdcd6';
const CONCRETE = '#c3c0b6';
const GLASS = '#3b6f9f';
const RED = '#c4433a';
const STEEL = '#c9ced4';
const DARK = '#5a5f66';

function tower(k, level, small) {
  const near = level === 0 && !small;
  const sides = near ? 32 : [16, 10, 6][level];
  const legs = [0, 1, 2].map((i) => (i / 3) * Math.PI * 2);
  for (const a of legs) {
    const out = (r, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
    // The leaning tube ends square to its own axis, so it starts under the ground for the whole foot to stand.
    k.tube(
      [out(49.5, -3), out(26, 44), out(12, 76), out(5, 98)],
      [4.6, 3.4, 2.8, 2],
      near ? 16 : [10, 6, 3][level],
      WHITE,
    );
    if (!near) continue;
    // A ring round each leg where it is jointed, and a foot of dark stone.
    k.cylinder(6.4, 7.4, 3.2, 16, DARK, out(48, -0.6));
    // Bars that hold the leg to the shaft, two floors of them.
    for (const [y, from] of [
      [44, 26],
      [70, 14.5],
    ])
      k.tube([out(5, y), out(from, y)], [0.9, 0.9], 8, CONCRETE);
  }
  k.cylinder(5, 7.2, 100, sides, WHITE);
  if (near) for (const y of [44, 70]) k.cylinder(7.4, 7.4, 1.6, sides, CONCRETE, [0, y - 0.8, 0]);
  /** A round gallery: a flared floor, a band of windows with its frames, a sloping roof and a rail. */
  const deck = (y, r, h) => {
    k.cylinder(r, r * 0.5, h * 0.42, sides, WHITE, [0, y, 0]);
    k.cylinder(r * 0.97, r * 0.97, h * 0.3, sides, GLASS, [0, y + h * 0.42, 0]);
    k.cylinder(r * 0.55, r * 1.03, h * 0.28, sides, WHITE, [0, y + h * 0.72, 0]);
    if (!near) return;
    k.cylinder(r * 1.035, r * 1.035, h * 0.05, sides, STEEL, [0, y + h * 0.39, 0]);
    k.cylinder(r * 1.045, r * 1.045, h * 0.05, sides, STEEL, [0, y + h * 0.71, 0]);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      k.box(0.35, h * 0.3, 0.35, WHITE, [Math.sin(a) * r * 0.985, y + h * 0.42, Math.cos(a) * r * 0.985], [0, a, 0]);
    }
  };
  deck(92, 19, 11);
  if (level < 2) {
    // Between the saucers the drum with the lifts' engines, in three steps.
    k.cylinder(9.5, 10.5, 10, sides, CONCRETE, [0, 103, 0]);
    if (near) for (const y of [104.5, 107.5, 110.5]) k.cylinder(11.4, 11.4, 0.8, sides, STEEL, [0, y, 0]);
    deck(112, 14, 8);
  }
  k.cylinder(4.2, 5.4, 106, sides, WHITE, [0, 100, 0]);
  // The transmitters' drum: open floors one above another, each with its ring.
  k.cylinder(10.8, 5.2, 6, sides, WHITE, [0, 200, 0]);
  // On the phone fewer and thicker, far away one body.
  const floors = level ? 0 : small ? 4 : 6;
  const step = 24 / (floors || 1);
  k.cylinder(floors ? 8.6 : 11, floors ? 8.6 : 11, 24, sides, floors ? DARK : CONCRETE, [0, 206, 0]);
  for (let i = 0; i < floors; i++)
    k.cylinder(11.6, 11.2, step * 0.56, sides, i ? WHITE : GLASS, [0, 206 + i * step, 0]);
  k.cylinder(4.6, 11, 5, sides, WHITE, [0, 230, 0]);
  if (near) {
    k.cylinder(4.8, 4.8, 2.4, 16, GLASS, [0, 235, 0]);
    // Dishes and rods that look to all sides from the drum's roof.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      k.cylinder(0.12, 0.2, 9, 5, STEEL, [Math.sin(a) * 7.4, 232, Math.cos(a) * 7.4]);
    }
  }
  const stripes = [10, 6, 2][level];
  const [foot, high] = [234, 141];
  const radius = (t) => 2.7 - 2.3 * t;
  for (let i = 0; i < stripes; i++) {
    const y = foot + (high * i) / stripes;
    k.cylinder(radius((i + 1) / stripes), radius(i / stripes), high / stripes, [12, 6, 4][level], i % 2 ? STEEL : RED, [
      0,
      y,
      0,
    ]);
    if (near && i > 0 && i < 8)
      k.cylinder(radius(i / stripes) + 0.9, radius(i / stripes) + 0.9, 0.5, 12, DARK, [0, y, 0]);
  }
}

export default (k, level) => tower(k, level, false);
/** The phone's own shape: the same tower without what it could not show. */
export const phone = (k, level) => tower(k, level, true);
