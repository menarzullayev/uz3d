// Metro entrance: granite parapet around the stairs, a flat canopy on columns and the M sign on a post.
// The ground is not cut, so the stairs are drawn as steps that get darker towards the back.
const GRANITE = '#9c8f86';
const GRANITE_DARK = '#6f655f';
const COLUMN = '#d9d3c7';
const ROOF = '#e8e3d8';
const EDGE = '#1f6fb2';
const WHITE = '#f4f4f0';
const STEPS = ['#8a817a', '#77706a', '#655f5a', '#534e4a', '#423e3b', '#32302e', '#242221', '#171615'];

const M = [
  [-0.3, -0.3],
  [-0.17, -0.3],
  [-0.17, 0.08],
  [0, -0.14],
  [0.17, 0.08],
  [0.17, -0.3],
  [0.3, -0.3],
  [0.3, 0.3],
  [0.18, 0.3],
  [0, 0.05],
  [-0.18, 0.3],
  [-0.3, 0.3],
];

export default function metro(k, level) {
  const wide = 4.4;
  const deep = 6.4;
  // Parapet: left, right and back; the front is open.
  for (const x of [-wide / 2, wide / 2]) k.box(0.35, 1.05, deep, GRANITE, [x, 0, 0]);
  k.box(wide + 0.35, 1.05, 0.35, GRANITE, [0, 0, -deep / 2]);
  k.box(wide + 1.2, 0.22, deep + 0.8, ROOF, [0, 3.1, 0]);
  // Sign post in front, to the right.
  k.cylinder(0.07, 0.07, 3.4, level ? 4 : 10, GRANITE_DARK, [wide / 2 + 0.55, 0, deep / 2]);
  k.box(0.9, 0.9, 0.16, EDGE, [wide / 2 + 0.55, 3.4, deep / 2]);
  if (level > 1) {
    k.box(wide - 0.35, 0.04, deep - 0.35, STEPS[4], [0, 0, 0]);
    for (const x of [-wide / 2, wide / 2])
      for (const z of [-deep / 2 + 0.2, deep / 2 - 0.2]) k.panel(0.22, 2.05, COLUMN, [x, 1.05, z]);
    return;
  }
  for (const face of [1, -1])
    k.slab(M, 0.03, WHITE, [wide / 2 + 0.55, 3.85, deep / 2 + face * 0.08], face > 0 ? undefined : [0, Math.PI, 0]);
  const step = (deep - 0.35) / STEPS.length;
  STEPS.forEach((colour, i) => k.box(wide - 0.35, 0.04, step, colour, [0, 0, (deep - 0.35) / 2 - step * (i + 0.5)]));
  for (const x of [-wide / 2, wide / 2])
    for (const z of [-deep / 2 + 0.2, 0, deep / 2 - 0.2])
      k.cylinder(0.11, 0.11, 2.05, level ? 6 : 12, COLUMN, [x, 1.05, z]);
  k.box(wide + 1.28, 0.1, deep + 0.88, EDGE, [0, 3.02, 0]);
  if (level > 0) return;
  for (const x of [-wide / 2, wide / 2]) k.box(0.45, 0.09, deep + 0.1, GRANITE_DARK, [x, 1.05, 0]);
  k.box(wide + 0.45, 0.09, 0.45, GRANITE_DARK, [0, 1.05, -deep / 2]);
  // Handrails along the stairs, sloping down towards the back.
  for (const x of [-wide / 2 + 0.45, wide / 2 - 0.45]) {
    k.box(0.06, 0.06, deep - 0.6, GRANITE_DARK, [x, 0.62, 0], [-0.08, 0, 0]);
    for (const z of [-2.4, -1.2, 0, 1.2, 2.4]) k.box(0.05, 0.62 + z * 0.08, 0.05, GRANITE_DARK, [x, 0, z]);
  }
  for (const x of [-1.5, -0.5, 0.5, 1.5]) k.box(0.5, 0.03, 4.6, WHITE, [x, 2.99, 0]);
}
