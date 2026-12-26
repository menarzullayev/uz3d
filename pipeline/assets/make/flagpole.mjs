// Street flagpole with the flag of Uzbekistan.
const POLE = '#c9ced2';
const BASE = '#8e8a82';
const BLUE = '#0099b5';
const WHITE = '#f7f7f5';
const GREEN = '#1eb53a';
const RED = '#ce1126';

/** Flag cloth 3 x 1.5 m, flat, both sides. */
export default function flagpole(k, level) {
  k.cylinder(0.05, 0.09, 9, level ? 5 : 10, POLE);
  if (level === 0) {
    k.cylinder(0.28, 0.34, 0.25, 10, BASE);
    k.turned(
      [
        [0, -0.11],
        [0.09, -0.06],
        [0.11, 0],
        [0.09, 0.06],
        [0, 0.11],
      ],
      8,
      '#d8b13c',
      [0, 9.1, 0],
    );
  }
  const x = 1.56;
  const stripe = (y, h, colour) => k.box(3, h, 0.02, colour, [x, y, 0]);
  if (level > 1) {
    stripe(7.9, 0.5, GREEN);
    stripe(8.4, 0.5, WHITE);
    stripe(8.9, 0.5, BLUE);
    return;
  }
  stripe(7.45, 0.48, GREEN);
  stripe(7.93, 0.03, RED);
  stripe(7.96, 0.48, WHITE);
  stripe(8.44, 0.03, RED);
  stripe(8.47, 0.48, BLUE);
  if (level > 0) return;
  // Crescent and twelve stars in the blue band, on both faces.
  const arc = (cx, cy, r, from, to) =>
    Array.from({ length: 9 }, (_, i) => {
      const a = from + ((to - from) * i) / 8;
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    });
  const crescent = [
    ...arc(0, 0, 0.16, Math.PI * 0.3, Math.PI * 1.7),
    ...arc(0.06, 0, 0.14, Math.PI * 1.62, Math.PI * 0.38),
  ];
  const rows = [3, 4, 5];
  for (const face of [1, -1]) {
    const z = face > 0 ? 0.012 : -0.022;
    k.slab(crescent, 0.01, WHITE, [0.5, 8.72, z]);
    rows.forEach((count, row) => {
      for (let i = 0; i < count; i++)
        k.slab(arc(0, 0, 0.035, 0, Math.PI * 2).slice(0, 8), 0.01, WHITE, [
          1.22 - count * 0.06 + i * 0.12,
          8.84 - row * 0.12,
          z,
        ]);
    });
  }
}
