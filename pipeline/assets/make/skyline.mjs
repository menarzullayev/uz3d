// The towers of Tashkent City and the Hilton: glass on their real footprints, floor bands, mullions and crowns.
// `towers` in the spec are {outline, height, glass}.
import { beside, offset, sides } from '../plan.mjs';

const TRIM = '#cfd6da';

/** A glass tower on `outline`: floor bands every `every` metres and upright mullions about every `rib` metres. */
export function glassTower(k, outline, height, { glass, every, rib }) {
  k.prism(outline, 0, height, glass);
  if (every) for (let y = every; y < height - 3; y += every) k.prism(offset(outline, 0.25), y, 0.8, TRIM);
  if (rib)
    for (const side of sides(outline)) {
      const count = Math.floor(side.length / rib);
      for (let i = 0; i < count; i++) {
        const [x, z] = beside(side, ((i + 0.5) * side.length) / count, 0.2);
        k.box(0.45, height, 0.5, TRIM, [x, 0, z], [0, side.angle, 0]);
      }
    }
  k.prism(offset(outline, 0.5), height, 1.4, TRIM);
}

export default function skyline(k, level, { towers }) {
  for (const { outline, height, glass } of towers) {
    k.prism(offset(outline, 3), 0, 7, TRIM);
    glassTower(k, outline, height, { glass, every: [12, 30, 0][level], rib: level ? 0 : 9 });
    if (level < 2) k.prism(offset(outline, -4), height + 1.4, 5, glass);
  }
}
