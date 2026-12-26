// Bread and samsa kiosk: painted metal booth, serving window with a counter, striped awning and a signboard.
const BODY = '#e9e2d0';
const BASE = '#6c6a66';
const FRAME = '#2f6f7a';
const GLASS = '#22343c';
const ROOF = '#7c8a8f';
const RED = '#b8432f';
const WHITE = '#f4f1e8';
const BREAD = '#c98a3b';

export default function kiosk(k, level) {
  const w = 3;
  const d = 2.2;
  // Far away there is no plinth, so the booth itself reaches the ground.
  const floor = level > 1 ? 0 : 0.15;
  k.box(w, 2.6 - floor, d, BODY, [0, floor, 0]);
  k.box(w + 0.3, 0.16, d + 0.5, ROOF, [0, 2.6, 0.1]);
  if (level > 1) {
    k.box(2.6, 1, 0.04, GLASS, [0, 1.15, d / 2]);
    return;
  }
  k.box(w + 0.1, 0.15, d + 0.1, BASE);
  k.box(w + 0.02, 0.45, 0.08, FRAME, [0, 2.12, d / 2]);
  k.text('NON · SOMSA', 0.24, WHITE, [0, 2.345, d / 2 + 0.05]);
  k.box(1.9, 0.95, 0.04, GLASS, [-0.4, 1.08, d / 2]);
  k.box(0.72, 1.85, 0.04, FRAME, [1.05, 0.15, d / 2]);
  k.box(2.1, 0.07, 0.35, FRAME, [-0.4, 1.01, d / 2 + 0.14]);
  const stripes = level ? 1 : 7;
  for (let i = 0; i < stripes; i++) {
    const width = 2.1 / stripes;
    k.box(width, 0.04, 0.62, i % 2 ? WHITE : RED, [-1.45 + width * (i + 0.5), 2.0, d / 2 + 0.3], [0.32, 0, 0]);
  }
  if (level > 0) return;
  for (const x of [-1.33, -0.4, 0.53]) k.box(0.06, 0.95, 0.06, FRAME, [x, 1.08, d / 2 + 0.01]);
  for (const x of [-1.05, -0.65, -0.2, 0.2]) k.cylinder(0.16, 0.18, 0.07, 9, BREAD, [x, 1.08, d / 2 + 0.16]);
  for (const x of [-w / 2 - 0.02, w / 2 + 0.02]) k.box(0.04, 0.9, 1.2, GLASS, [x, 1.15, 0]);
}
