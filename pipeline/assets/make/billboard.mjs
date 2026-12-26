// Street billboard 6 x 3 m on one pole, the same advert on both faces.
const STEEL = '#8b9095';
const FRAME = '#3b3d40';
const SKY_BLUE = '#1d6fa5';
const WHITE = '#f7f4ea';
const GOLD = '#f2c14e';

export default function billboard(k, level) {
  if (level > 1) {
    k.panel(6, 3, SKY_BLUE, [0, 3, 0]);
    k.panel(0.36, 3, STEEL);
    return;
  }
  k.cylinder(0.16, 0.2, 3, level ? 5 : 10, STEEL);
  k.box(6, 3, 0.18, SKY_BLUE, [0, 3, 0]);
  for (const y of [2.92, 6]) k.box(6.16, 0.08, 0.24, FRAME, [0, y, 0]);
  if (level > 0) {
    for (const face of [1, -1]) k.box(4, 0.7, 0.02, WHITE, [0, 4.4, face * 0.1]);
    return;
  }
  for (const x of [-3.04, 3.04]) k.box(0.08, 3, 0.24, FRAME, [x, 3, 0]);
  for (const face of [1, -1]) {
    const turn = face > 0 ? undefined : [0, Math.PI, 0];
    k.text('TOŞKENT', 0.95, WHITE, [0, 4.85, face * 0.095], turn);
    k.text('ŞAHRIM MENING', 0.36, GOLD, [0, 3.85, face * 0.095], turn);
  }
}
