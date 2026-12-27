// Memory Square: the Mourning Mother, the eternal flame in a dark round pool before her, and the two long wooden
// galleries with carved columns. `galleries` in the spec are their [x, z] outlines; she faces +x of `turn`.
import { seated } from '../figures.mjs';
import { beside, offset, sides as sidesOf } from '../plan.mjs';

const BRONZE = '#5f5a4c';
const SHADE = '#4b473c';
const GRANITE = '#8a4a41';
const DARK = '#2b2a2d';
const WOOD = '#8a5a33';
const CARVED = '#a9764a';
const ROOF = '#6d7f78';
const STONE = '#c9c1b2';
const FLAME = '#ff9b2f';

export default function motam(k, level, { galleries }) {
  const round = [32, 16, 8][level];
  // The statue looks south (+z) over the flame.
  k.box(5, 0.5, 4, STONE, [0, 0, 0]);
  k.box(3, 1.7, 2.4, GRANITE, [0, 0.5, 0]);
  seated(k, [0, 2.2, -0.2], { scale: 1.6, sides: level ? 5 : 12, colour: BRONZE, shade: SHADE });
  k.cylinder(4.6, 4.8, 0.5, round, GRANITE, [0, 0, 7.5]);
  k.cylinder(4, 4, 0.04, round, DARK, [0, 0.5, 7.5]);
  k.cylinder(0.55, 0.75, 0.3, round, BRONZE, [0, 0.54, 7.5]);
  for (const [dx, dz, h, r] of [
    [0, 0, 1.2, 0.28],
    [0.22, 0.1, 0.75, 0.18],
    [-0.2, -0.12, 0.85, 0.16],
  ].slice(0, level ? 1 : 3))
    k.cylinder(0.01, r, h, level ? 5 : 8, FLAME, [dx, 0.82, 7.5 + dz]);
  for (const outline of galleries) {
    k.prism(outline, 0, 0.5, STONE);
    k.prism(offset(outline, 0.8), 4.4, 0.5, WOOD);
    k.prism(offset(outline, 0.2), 4.9, 0.6, ROOF);
    const long = sidesOf(outline).filter((s) => s.length > 30);
    // The wall is on the side away from the statue, the columns on the side that looks at it.
    const [wall, front] = [...long].sort((a, b) => Math.abs(b.mid[1]) - Math.abs(a.mid[1]));
    const [wx, wz] = beside(wall, wall.length / 2, -0.4);
    k.box(wall.length, 3.9, 0.5, STONE, [wx, 0.5, wz], [0, wall.angle, 0]);
    const step = [3.2, 6.4, 19][level];
    const count = Math.round(front.length / step);
    for (let i = 0; i <= count; i++) {
      const [x, z] = beside(front, (front.length * i) / count, -0.6);
      k.cylinder(0.14, 0.22, 3.9, [8, 4, 4][level], CARVED, [x, 0.5, z]);
      if (level) continue;
      k.cylinder(0.3, 0.3, 0.25, 8, WOOD, [x, 0.5, z]);
      k.cylinder(0.34, 0.16, 0.35, 8, WOOD, [x, 4.05, z]);
    }
  }
}
