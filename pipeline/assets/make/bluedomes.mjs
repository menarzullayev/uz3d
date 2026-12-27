// The Blue Domes cafe: a low white house with pointed windows under a cluster of blue domes.
import { dome, niches } from '../oriental.mjs';
import { facades, offset } from '../plan.mjs';

const WHITE = '#e9e5da';
const BLUE = '#2f8fc0';
const STONE = '#a9a195';

export default function bluedomes(k, level, { outline, domes }) {
  k.prism(offset(outline, 0.6), 0, 1, STONE);
  k.prism(outline, 1, 6, WHITE);
  k.prism(offset(outline, 0.4), 7, 0.8, BLUE);
  if (level < 2)
    for (const side of facades(outline).filter((s) => s.length > 3.5))
      niches(k, side, {
        y: 1,
        width: 2,
        height: 4.6,
        step: level ? 6 : 3.4,
        steps: level ? 2 : 6,
        frame: level ? undefined : BLUE,
      });
  for (const [x, z, r] of domes)
    dome(k, [x, 7.8, z], r, { drum: r * 0.55, wall: WHITE, colour: BLUE, sides: [24, 12, 8][level] });
}
