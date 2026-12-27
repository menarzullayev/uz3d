// Courtyard gate of a Tashkent neighbourhood: brick posts, two painted metal leaves and a small tin roof.
const BRICK = '#b98c62';
const CAP = '#8e8a82';
const PAINT = '#2f6f7a';
const TRIM = '#d8c48a';
const TIN = '#7c8a8f';

export default function gate(k, level) {
  for (const x of [-1.72, 1.72]) {
    k.box(0.42, 2.55, 0.42, BRICK, [x, 0, 0]);
    if (level === 0) {
      k.box(0.52, 0.1, 0.52, CAP, [x, 2.55, 0]);
      k.box(0.48, 0.3, 0.48, CAP, [x, 0, 0]);
    }
  }
  if (level > 0) {
    k.box(3.0, 2.55, 0.08, PAINT);
    k.box(3.95, 0.14, 0.7, TIN, [0, 2.55, 0]);
    return;
  }
  for (const side of [-1, 1]) {
    const x = side * 0.755;
    k.box(1.49, 2.2, 0.06, PAINT, [x, 0.06, 0]);
    // Raised frames, one tall panel and one low one.
    for (const [y, h] of [
      [0.22, 0.5],
      [0.86, 1.22],
    ]) {
      for (const dx of [-0.52, 0.52]) k.box(0.07, h, 0.03, TRIM, [x + dx, y, 0.045]);
      for (const dy of [0, h - 0.07]) k.box(0.97, 0.07, 0.03, TRIM, [x, y + dy, 0.045]);
    }
    k.slab(
      [
        [0, 1.2],
        [0.22, 1.47],
        [0, 1.74],
        [-0.22, 1.47],
      ],
      0.03,
      TRIM,
      [x, 0, 0.03],
    );
    k.box(0.06, 0.16, 0.06, CAP, [side * 0.1, 1.02, 0.07]);
  }
  // Roof: two slopes over the leaves.
  k.box(3.95, 0.09, 0.42, TIN, [0, 2.68, 0.17], [0.38, 0, 0]);
  k.box(3.95, 0.09, 0.42, TIN, [0, 2.68, -0.17], [-0.38, 0, 0]);
  k.box(3.02, 0.45, 0.16, PAINT, [0, 2.28, 0]);
}
