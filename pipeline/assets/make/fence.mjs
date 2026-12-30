// Avenue fence, one 2 m panel along x with a post at its left end: panels join into a line. Near by it is forged: bars
// with points, and between the two upper rails a frieze of eight-pointed stars.
const IRON = '#274239';
const GOLD = '#a88a4c';

export default function fence(k, level) {
  const rails = [0.18, 0.92];
  if (level > 1) {
    // 8 triangles: the top rail and the post that holds it.
    k.panel(2, 0.07, IRON, [0, rails[1], 0]);
    k.panel(0.09, 1.15, IRON, [-1, 0, 0]);
    return;
  }
  for (const y of rails) k.box(2, 0.05, 0.035, IRON, [0, y, 0]);
  const bars = level ? 3 : 12;
  for (let i = 0; i < bars; i++) {
    const x = -1 + (2 / bars) * (i + 0.5);
    if (level) k.panel(0.04, 1.02, IRON, [x, 0.04, 0]);
    else {
      k.box(0.022, 0.98, 0.022, IRON, [x, 0.04, 0]);
      k.cylinder(0, 0.026, 0.09, 4, GOLD, [x, 1.02, 0]);
    }
  }
  if (level) {
    k.panel(0.09, 1.15, IRON, [-1, 0, 0]);
    return;
  }
  k.box(2, 0.03, 0.03, IRON, [0, 0.72, 0]);
  // The star of two squares, solid and thin, seen from both sides.
  const inner = Math.cos(Math.PI / 4) / Math.cos(Math.PI / 8);
  const star = Array.from({ length: 16 }, (_, i) => {
    const [a, r] = [(i * Math.PI) / 8, i % 2 ? 0.078 * inner : 0.078];
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  for (let i = 0; i < 6; i++)
    for (const face of [1, -1]) k.sheet(star, GOLD, [-1 + (i + 0.5) / 3, 0.832, face * 0.004], face < 0);
  k.box(0.13, 0.1, 0.13, IRON, [-1, 0, 0]);
  k.box(0.08, 1.12, 0.08, IRON, [-1, 0, 0]);
  k.box(0.12, 0.03, 0.12, IRON, [-1, 1.12, 0]);
  k.cylinder(0, 0.055, 0.11, 6, GOLD, [-1, 1.15, 0]);
}
