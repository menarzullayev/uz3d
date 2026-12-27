// Hotel Uzbekistan (1974): a curved 17-storey slab whose whole face is a grid of sun screens, on a two-storey base.
// The plan is the real footprint from the city data.
import { beside, offset, sides } from '../plan.mjs';

const GRID = '#f0e6cc';
const GLASS = '#6d8496';
const BASE = '#a88f74';
const FRONT = '#d3bf98';
const DARK = '#38444f';
const SIGN = '#c8382c';

export default function hotel(k, level, { outline }) {
  const base = 8;
  const top = 58;
  const storey = (top - base) / 16;
  k.prism(offset(outline, 1.2), 0, base - 1, level > 1 ? BASE : DARK);
  k.prism(offset(outline, 2), base - 1, 1, GRID);
  k.prism(outline, base, top - base, GLASS);
  // Floor slabs: the horizontal half of the screen.
  const floors = level > 1 ? 4 : 16;
  for (let i = 1; i <= floors; i++)
    k.prism(offset(outline, 0.7), base + (i * (top - base)) / floors - 0.35, level > 1 ? 1.2 : 0.35, GRID);
  // The roof: a set-back storey under a thin frame.
  k.prism(offset(outline, -2), top, 3, BASE);
  k.prism(offset(outline, 1), top + 3, 0.6, GRID);
  const faces = sides(outline);
  if (level < 2) {
    const step = level ? 7 : 2.4;
    for (const side of faces) {
      const count = Math.max(1, Math.round(side.length / step));
      for (let i = 0; i <= count; i++) {
        const [x, z] = beside(side, (side.length * i) / count, 0.55);
        k.box(0.22, top - base, level ? 0.5 : 0.8, GRID, [x, base, z], [0, side.angle, 0]);
      }
    }
  }
  if (level > 0) return;
  // Columns of the entrance and, on every storey, the small balcony fronts between the fins.
  for (const side of faces)
    for (let t = 3; t < side.length - 1; t += 4.8) {
      const [x, z] = beside(side, t, 1.7);
      k.cylinder(0.3, 0.3, base - 1, 8, GRID, [x, 0, z]);
    }
  for (const side of faces.filter((s) => s.length > 6))
    for (let f = 0; f < 16; f++) {
      const [x, z] = beside(side, side.length / 2, 0.45);
      k.box(side.length, 0.7, 0.1, FRONT, [x, base + f * storey + 0.35, z], [0, side.angle, 0]);
    }
  // The name over the face that looks at the square (the one furthest to the west among the long ones).
  const front = faces.filter((s) => s.length > 20).sort((a, b) => a.mid[0] - b.mid[0])[0];
  const [x, z] = beside(front, front.length / 2, 1.15);
  k.text('ÖZBEKISTON', 2.2, SIGN, [x, top + 5.2, z], [0, Math.atan2(front.out[0], front.out[1]), 0]);
  k.box(20, 0.15, 0.15, DARK, [x, top + 3.9, z], [0, front.angle, 0]);
  for (const t of [-8, 0, 8])
    k.box(0.15, 0.4, 0.15, DARK, [x + front.along[0] * t, top + 3.55, z + front.along[1] * t]);
}
