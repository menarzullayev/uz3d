// Humo Arena: a white oval hall wrapped in slanting fins over a band of glass, under a low stepped roof.
import { beside, offset, sides } from '../plan.mjs';

const WHITE = '#e8eaec';
const GLASS = '#33597d';
const BLUE = '#2f7fc1';
const ROOF = '#b9c2c9';
const STONE = '#aaa59b';

export default function humo(k, level, { outline }) {
  const smaller = (by) => outline.map(([x, z]) => [x * by, z * by]);
  k.prism(offset(outline, 3), 0, 1, STONE);
  k.prism(outline, 1, 8, GLASS);
  k.prism(offset(outline, 0.8), 9, 13, WHITE);
  k.prism(offset(outline, 1.6), 22, 1.6, BLUE);
  k.prism(smaller(0.9), 23.6, 4, ROOF);
  k.prism(smaller(0.68), 27.6, 3, WHITE);
  if (level < 2)
    for (const side of sides(offset(outline, 1.2)).filter((s) => s.length > 3)) {
      const count = Math.max(1, Math.floor(side.length / [6, 16][level]));
      for (let i = 0; i < count; i++) {
        const t = ((i + 0.5) * side.length) / count;
        const [x0, z0] = beside(side, t - 2.5, 0.3);
        const [x1, z1] = beside(side, t + 2.5, 0.3);
        k.tube(
          [
            [x0, 1, z0],
            [x1, 22.5, z1],
          ],
          [0.55, 0.55],
          [4, 3][level],
          WHITE,
        );
      }
    }
}
