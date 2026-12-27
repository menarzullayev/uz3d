// The Blue Domes cafe: a low white house with pointed windows under a cluster of blue domes.
import { arch, dome, niches } from '../oriental.mjs';
import { beside, facades, offset } from '../plan.mjs';

const WHITE = '#e9e5da';
const BLUE = '#2f8fc0';
const STONE = '#a9a195';

/** The door of the choyxona: steps up the plinth to two wooden leaves in a blue arch. */
function entrance(k, level, side) {
  const turn = [0, Math.atan2(side.out[0], side.out[1]), 0];
  const at = (out, y, u = 0) => {
    const [x, z] = beside(side, side.length / 2 + u, out);
    return [x, y, z];
  };
  for (let i = 0; i < 4; i++) k.box(3, 1 - i * 0.25, 0.3, STONE, at(0.75 + i * 0.3, 0), turn);
  k.box(3.4, 5, 0.3, WHITE, at(0.15, 1), turn);
  k.face(arch(2.6, 2.7, 4.1, level ? 3 : 7), BLUE, at(0.31, 1), turn);
  k.face(arch(2, 2.5, 3.6, level ? 3 : 7), '#a0662f', at(0.32, 1), turn);
  if (level) return;
  k.box(0.05, 3.3, 0.02, '#2c1a10', at(0.33, 1), turn);
  for (const u of [-0.5, 0.5]) for (const y of [1.3, 2.75]) k.box(0.66, 0.9, 0.02, '#7a4a22', at(0.33, y, u), turn);
  for (const u of [-0.17, 0.17]) k.box(0.07, 0.22, 0.06, '#c9a04b', at(0.34, 2.3, u), turn);
  k.text('CHOYXONA', 0.32, BLUE, at(0.31, 5.5), turn);
}

export default function bluedomes(k, level, { outline, domes, door }) {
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
  if (level < 2) entrance(k, level, facades(outline)[door]);
  for (const [x, z, r] of domes)
    dome(k, [x, 7.8, z], r, { drum: r * 0.55, wall: WHITE, colour: BLUE, sides: [24, 12, 8][level] });
}
