// Lowered boom barrier: cabinet on the left, a red and white arm across 4 m and a rest post.
const CABINET = '#d9791f';
const DARK = '#3b3d40';
const RED = '#c62f2a';
const WHITE = '#f2f2ee';

export default function boom(k, level) {
  k.box(0.36, 1.05, 0.34, CABINET, [-2.2, 0, 0]);
  k.box(0.1, 0.9, 0.1, DARK, [2.1, 0, 0.21]);
  const parts = level ? 4 : 10;
  for (let i = 0; i < parts; i++)
    k.box(4.2 / parts, 0.11, 0.07, i % 2 ? WHITE : RED, [-2.02 + (4.2 / parts) * (i + 0.5), 0.9, 0.21]);
  if (level > 0) return;
  k.box(0.42, 0.07, 0.4, DARK, [-2.2, 1.05, 0]);
  k.box(0.46, 0.08, 0.44, DARK, [-2.2, 0, 0]);
  k.box(0.34, 0.24, 0.07, DARK, [-2.19, 0.84, 0.21]);
  k.cylinder(0.05, 0.05, 0.1, 8, DARK, [-2.2, 1.12, 0]);
}
