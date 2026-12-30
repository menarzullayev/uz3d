// Street flagpole with the flag of Uzbekistan.
const POLE = '#c9ced2';
const BASE = '#8e8a82';
const BLUE = '#0099b5';
const WHITE = '#f7f7f5';
const GREEN = '#1eb53a';
const RED = '#ce1126';

/** Flag cloth 3 x 1.5 m, both sides; near by in narrow strips, so that the wind can bend it (landmarks/flag.ts). */
export default function flagpole(k, level) {
  k.cylinder(0.05, 0.09, 9, level ? 5 : 10, POLE);
  if (level === 0) {
    // The rope and what it runs over.
    k.cylinder(0.008, 0.008, 7.6, 3, WHITE, [0.09, 1.4, 0.03]);
    k.cylinder(0.1, 0.1, 0.08, 10, BASE, [0, 0.95, 0]);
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
  const strips = level ? 5 : 14;
  const stripe = (y, h, colour) => {
    for (let i = 0; i < strips; i++) k.panel(3 / strips, h, colour, [x - 1.5 + ((i + 0.5) * 3) / strips, y, 0]);
  };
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
  const star = Array.from({ length: 10 }, (_, i) => {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 0.019 : 0.045;
    return [r * Math.cos(a), r * Math.sin(a)];
  });
  const rows = [3, 4, 5];
  for (const face of [1, -1]) {
    // Flat one-sided shapes: solid stars cost so much that the phone tier lost them when simplified.
    const z = face * 0.006;
    k.sheet(crescent, WHITE, [0.5, 8.72, z], face < 0);
    rows.forEach((count, row) => {
      for (let i = 0; i < count; i++)
        k.sheet(star, WHITE, [1.22 - count * 0.06 + i * 0.12, 8.84 - row * 0.12, z], face < 0);
    });
  }
}
