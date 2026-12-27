// The Navoi opera and ballet theatre: cream brick with white trim, rows of pointed windows, a portico of three
// tall arches facing the square, and the fountain in front. `front` is the portico's place and turn, `fountain` a point.
import { arch, DARK, niches } from '../oriental.mjs';
import { facades, offset, sides } from '../plan.mjs';

const CREAM = '#d9bd8e';
const WHITE = '#ece7da';
const BASE = '#a7937a';
const ROOF = '#8f9a94';
const WATER = '#4f93b8';
const GOLD = '#c9a04a';
const WOOD = '#5b3b26';
const SPRAY = '#dcecf2';

export default function navoi(k, level, { outline, front, fountain }) {
  const smaller = (by) => outline.map(([x, z]) => [x * by, z * by]);
  k.prism(offset(outline, 0.6), 0, 1.6, BASE);
  // The portico's own frame has +z towards the square.
  const [px, pz] = front.at;
  const [sin, cos] = [Math.sin(front.angle), Math.cos(front.angle)];
  const local = ([x, z]) => [cos * (x - px) - sin * (z - pz), sin * (x - px) + cos * (z - pz)];
  const behind = ([x, z]) => Math.abs(x) < 19 && z > -6;
  // The main body as walls alone (the cornice closes it). Behind the portico, where no one outside sees it, the
  // wall is left out as wide as the foyer and up to its ceiling: one walks through into `navoi-inside.mjs`.
  for (const side of sides(outline)) {
    const wall = (from, to, y0) => {
      if (to - from < 0.01) return;
      const [x, z] = [0, 1].map((i) => side.from[i] + (side.along[i] * (from + to)) / 2);
      const half = (to - from) / 2;
      const shape = [
        [-half, 0],
        [half, 0],
        [half, 15 - y0],
        [-half, 15 - y0],
      ];
      k.face(shape, CREAM, [x, y0, z], [0, Math.atan2(side.out[0], side.out[1]), 0]);
    };
    const start = local(side.from);
    const rate = local([side.from[0] + side.along[0], side.from[1] + side.along[1]])[0] - start[0];
    const cut = [-14.3, 14.3].map((x) => Math.min(side.length, Math.max(0, (x - start[0]) / (rate || 1e-9))));
    const [a, b] = cut.sort((p, q) => p - q);
    if (b > a && behind(local([0, 1].map((i) => side.from[i] + (side.along[i] * (a + b)) / 2)))) {
      wall(0, a, 1.6);
      wall(a, b, 11);
      wall(b, side.length, 1.6);
    } else wall(0, side.length, 1.6);
  }
  k.prism(offset(outline, 0.7), 15, 1, WHITE);
  k.prism(smaller(0.8), 16, 4.6, CREAM);
  k.prism(smaller(0.83), 20.6, 0.7, WHITE);
  k.prism(smaller(0.7), 21.3, 2.2, ROOF);
  if (level < 2)
    for (const side of facades(outline).filter((s) => s.length > 8 && !behind(local(s.mid))))
      niches(k, side, {
        y: 1.6,
        width: 2.6,
        height: 8.5,
        step: level ? 9 : 5.2,
        steps: level ? 2 : 6,
        frame: level ? undefined : WHITE,
      });
  // The portico: a tall block before the body.
  const at = (x, y, z) => [px + x * cos + z * sin, y, pz - x * sin + z * cos];
  const turn = [0, front.angle, 0];
  k.box(36, 20, 9, CREAM, at(0, 0, 0), turn);
  k.box(37.6, 1.2, 10.4, WHITE, at(0, 20, 0), turn);
  for (const x of [-11, 0, 11]) {
    k.face(arch(9, 9.5, 16, level ? 3 : 8), WHITE, at(x, 1.6, 4.55), turn);
    k.face(arch(7.4, 9, 14.8, level ? 3 : 8), DARK, at(x, 1.6, 4.6), turn);
  }
  k.box(38, 1.6, 12, BASE, at(0, 0, 1), turn);
  if (level < 2) {
    // The steps up to the middle arch (the square is about 1 m above the model's ground here), and its open door:
    // the way into `navoi-inside.mjs`.
    for (let i = 0; i < 4; i++) k.box(12, 1.4 - i * 0.2, 0.49, WHITE, at(0, 0, 7.25 + i * 0.49), turn);
    for (const x of [-3.6, 3.6]) k.box(0.35, 6, 0.3, GOLD, at(x, 1.6, 4.75), turn);
    k.box(7.55, 0.35, 0.3, GOLD, at(0, 7.6, 4.75), turn);
    for (const x of [-2.9, 2.9]) k.box(1.1, 5.9, 0.14, WOOD, at(x, 1.6, 4.75), turn);
    for (const x of [-17, -5.5, 5.5, 17]) {
      k.cylinder(0.55, 0.7, 14, level ? 6 : 12, WHITE, at(x, 1.6, 5.1));
      k.box(1.7, 0.8, 1.7, WHITE, at(x, 15.6, 5.1), turn);
      k.cylinder(0.1, 0.7, 3.4, level ? 4 : 8, WHITE, at(x, 21.2, 3.6));
    }
  }
  const [fx, fz] = fountain;
  const round = [24, 12, 8][level];
  k.cylinder(14, 14.5, 0.8, round, BASE, [fx, 0, fz]);
  k.cylinder(13, 13, 0.1, round, WATER, [fx, 0.8, fz]);
  if (level === 2) return;
  k.cylinder(0.15, 0.7, 9, 6, SPRAY, [fx, 0.9, fz]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    k.cylinder(0.08, 0.3, 3.5, 4, SPRAY, [fx + Math.cos(a) * 7, 0.9, fz + Math.sin(a) * 7]);
  }
}
