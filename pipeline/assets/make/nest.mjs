// Nest One, 266 m: an oval glass tower between two white blades, on the podium of its real footprint.
import { offset } from '../plan.mjs';
import { glassTower } from './skyline.mjs';

const WHITE = '#e6e8ea';
const GLASS = '#4f7f9c';
const STONE = '#b7b3aa';

export default function nest(k, level, { outline }) {
  k.prism(outline, 0, 11, STONE);
  k.prism(offset(outline, 0.3), 4, 5, GLASS);
  const points = [32, 16, 10][level];
  // The tower follows its podium: the long side of the footprint runs this much off east.
  const lean = 0.079;
  const [c, s] = [Math.cos(lean), Math.sin(lean)];
  const oval = (a, b) =>
    Array.from({ length: points }, (_, i) => {
      const t = (i / points) * Math.PI * 2;
      const [x, z] = [Math.cos(t) * a, Math.sin(t) * b];
      return [x * c - z * s, x * s + z * c];
    });
  glassTower(k, oval(25, 17), 246, { glass: GLASS, every: [8, 24, 0][level], rib: level ? 0 : 4 });
  k.prism(oval(20, 13), 247.4, 9, GLASS);
  k.prism(oval(13, 8), 256.4, 6, WHITE);
  for (const x of [-25.6, 25.6]) k.box(2.4, 262, 7, WHITE, [x * c, 0, x * s], [0, -lean, 0]);
  if (level === 0) k.cylinder(0.3, 0.6, 7, 6, WHITE, [0, 262.4, 0]);
}
