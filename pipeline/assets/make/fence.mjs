// Park fence, one 2 m panel along x with a post at its left end: panels join into a line.
const IRON = '#274239';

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
    else k.box(0.025, 1.02, 0.025, IRON, [x, 0.04, 0]);
  }
  if (level) k.panel(0.09, 1.15, IRON, [-1, 0, 0]);
  else k.box(0.08, 1.15, 0.08, IRON, [-1, 0, 0]);
}
