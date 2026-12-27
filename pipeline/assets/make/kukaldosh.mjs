// Kukeldash madrasah: a brick courtyard building with two storeys of pointed niches, the tall portal on the south
// and a tower with a small blue dome at each end of the front. `outer` and `court` in the spec are [x, z] rings.
import { dome, inward, niches, portal } from '../oriental.mjs';
import { beside, facades, offset, sides } from '../plan.mjs';

const BRICK = '#c29a62';
const TRIM = '#d8bd8a';
const BASE = '#9c8463';
const TILE = '#2b6c9e';
const BLUE = '#2f8fb5';

export default function kukaldosh(k, level, { outer, court }) {
  const height = 11;
  k.prism(offset(outer, 0.4), 0, 1, BASE, [offset(court, -0.4)]);
  k.prism(outer, 1, height - 1, BRICK, [court]);
  k.prism(offset(outer, 0.3), height, 0.8, TRIM, [offset(court, -0.3)]);
  const front = facades(outer)
    .filter((s) => s.length > 30)
    .sort((a, b) => b.mid[1] - a.mid[1])[0];
  if (level < 2) {
    const walls = [...sides(outer), ...sides(court).map(inward)].filter((s) => s.length > 6);
    for (const side of walls)
      for (const y of level ? [1.6] : [1.6, 6.2])
        niches(k, side, {
          y,
          width: level ? 3.4 : 2.6,
          height: level ? 7.5 : 3.8,
          step: level ? 7 : 4.4,
          steps: level ? 2 : 5,
          frame: level ? undefined : TRIM,
        });
  }
  const angle = Math.atan2(front.out[0], front.out[1]);
  const [px, pz] = beside(front, front.length / 2, -1.6);
  portal(k, [px, 0, pz], angle, {
    width: 19,
    height: 20,
    depth: 6,
    colour: BRICK,
    tile: TILE,
    steps: [8, 3, 2][level],
  });
  for (const t of [1.6, front.length - 1.6]) {
    const [x, z] = beside(front, t, -1.6);
    const round = [16, 8, 6][level];
    k.cylinder(2, 2.3, 16, round, BRICK, [x, 0, z]);
    if (level === 0) for (const y of [8, 12]) k.cylinder(2.25, 2.25, 0.5, round, TILE, [x, y, z]);
    dome(k, [x, 16, z], 1.9, { drum: 2, wall: TRIM, colour: BLUE, sides: round });
  }
}
