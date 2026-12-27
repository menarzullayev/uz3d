// Minor mosque: white marble on its real footprint, a turquoise dome, and a tall portal between two minarets that
// looks north-east, away from the prayer niche. `outline` in the spec is the [x, z] ring.
import { dome, minaret, niches, portal } from '../oriental.mjs';
import { beside, facades, offset, sides } from '../plan.mjs';

const WHITE = '#efede6';
const SHADE = '#d8d4c8';
const BLUE = '#2b97b0';
const TILE = '#2a5f9c';

export default function minor(k, level, { outline, hall, niche }) {
  const height = 13;
  const round = [28, 12, 8][level];
  k.prism(offset(outline, 1.5), 0, 1, SHADE);
  k.prism(outline, 1, height - 1, WHITE);
  k.prism(offset(outline, 0.2), height - 2, 0.9, TILE);
  k.prism(offset(outline, 0.6), height, 0.9, SHADE);
  if (level < 2)
    for (const side of sides(outline).filter((s) => s.length > 9))
      niches(k, side, {
        y: 1,
        width: 3,
        height: 7.6,
        step: level ? 9 : 5.5,
        steps: level ? 2 : 6,
        frame: level ? undefined : TILE,
      });
  const front = facades(outline)
    .filter((s) => s.length > 30)
    .sort((a, b) => b.out[0] - b.out[1] - (a.out[0] - a.out[1]))[0];
  const angle = Math.atan2(front.out[0], front.out[1]);
  const [x, z] = beside(front, front.length / 2, 0);
  portal(k, [x, 0, z], angle, { width: 22, height: 24, depth: 6, colour: WHITE, tile: TILE, steps: [10, 4, 2][level] });
  for (const t of [1.5, front.length - 1.5]) {
    const [mx, mz] = beside(front, t, -0.5);
    minaret(k, [mx, 0, mz], 42, 2.3, { colour: WHITE, cap: BLUE, sides: [16, 8, 6][level] });
  }
  dome(k, [hall[0], height, hall[1]], 11, { drum: 8, wall: WHITE, colour: BLUE, sides: round });
  dome(k, [niche[0], height, niche[1]], 5, { drum: 3, wall: WHITE, colour: BLUE, sides: round });
  // A tiled band around the great drum.
  if (level === 0) k.cylinder(11.15, 11.15, 1.4, round, TILE, [hall[0], height + 5.6, hall[1]]);
}
