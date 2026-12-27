// International Forums Palace (2009): a white hall on the real footprint, a tall colonnade with dark glass between,
// a deep cornice and a low ribbed dome with a stork on top.
import { beside, offset, sides } from '../plan.mjs';

const WHITE = '#f1efe9';
const SHADE = '#d8d4c9';
const GLASS = '#2c3d4e';
const DOME = '#e4e8ea';
const GOLD = '#d2a842';

export default function forums(k, level, { outline }) {
  k.prism(offset(outline, 3), 0, 1.6, SHADE);
  k.prism(offset(outline, -3), 1.6, 23.4, GLASS);
  k.prism(offset(outline, 1.2), 25, 3.2, WHITE);
  k.prism(offset(outline, 2.6), 28.2, 1.4, SHADE);
  k.prism(offset(outline, 1.6), 29.6, 1.8, WHITE);
  const faces = sides(outline);
  const step = [6.4, 13, 26][level];
  for (const side of faces) {
    const count = Math.max(1, Math.round(side.length / step));
    for (let i = 0; i <= count; i++) {
      const [x, z] = beside(side, (side.length * i) / count, -0.6);
      k.box(level > 1 ? 4 : 1.5, 23.4, 1.6, WHITE, [x, 1.6, z], [0, side.angle, 0]);
    }
  }
  // Solid white corners.
  for (const side of faces) {
    const [x, z] = beside(side, 0, -2);
    k.box(6, 23.4, 6, WHITE, [x, 1.6, z], [0, side.angle, 0]);
  }
  const profile = [
    [26, 0],
    [24, 3],
    [19, 5.6],
    [11, 7.2],
    [2, 7.9],
    [0, 8],
  ];
  const round = [48, 24, 10][level];
  k.cylinder(27, 27, 1.8, round, SHADE, [0, 31.4, 0]);
  k.turned(profile, round, DOME, [0, 33.2, 0]);
  if (level > 1) return;
  for (let i = 0; i < (level ? 12 : 32); i++) {
    const a = (i / (level ? 12 : 32)) * Math.PI * 2;
    k.tube(
      profile.slice(0, -1).map(([r, y]) => [Math.cos(a) * r, 33.3 + y, Math.sin(a) * r]),
      profile.slice(0, -1).map(() => 0.22),
      level ? 3 : 4,
      SHADE,
    );
  }
  // The stork: body, raised wings, neck.
  k.cylinder(0.4, 0.8, 2, 8, GOLD, [0, 41.1, 0]);
  k.tube(
    [
      [-0.8, 43.2, 0],
      [0.6, 43.4, 0],
      [1.4, 44.4, 0],
      [2.1, 44.3, 0],
    ],
    [0.15, 0.55, 0.2, 0.05],
    6,
    WHITE,
  );
  for (const s of [-1, 1])
    k.tube(
      [
        [0, 43.4, 0],
        [-0.3, 44.2, s * 1.8],
        [-0.8, 45.1, s * 3],
      ],
      [
        [0.5, 0.1],
        [0.4, 0.08],
        [0.05, 0.03],
      ],
      5,
      WHITE,
    );
  if (level > 0) return;
  // Pointed arch heads between the columns, and the carved band of the cornice.
  for (const side of faces) {
    const count = Math.max(1, Math.round(side.length / step));
    const bay = side.length / count;
    const turn = [0, Math.atan2(side.out[0], side.out[1]), 0];
    for (let i = 0; i < count; i++) {
      const [x, z] = beside(side, bay * (i + 0.5), -1.2);
      const w = bay / 2 - 0.7;
      for (const dir of [-1, 1])
        k.slab(
          [
            [dir * w, 0],
            [dir * w, 3],
            [0, 3],
          ],
          0.2,
          WHITE,
          [x, 22, z],
          turn,
        );
      const [fx, fz] = beside(side, bay * (i + 0.5), 1.3);
      for (const dx of [-bay / 4, bay / 4])
        k.box(1.6, 1.6, 0.15, SHADE, [fx + side.along[0] * dx, 25.8, fz + side.along[1] * dx], [0, side.angle, 0]);
    }
  }
  k.cylinder(27.4, 27.4, 0.5, round, GOLD, [0, 32.7, 0]);
}
