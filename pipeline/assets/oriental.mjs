// Shapes of the old city's architecture: pointed arches, niches, portals, domes and minarets.
import { beside } from './plan.mjs';

export const DARK = '#42352c';
export const GOLD = '#c9a13f';

export const rect = (w, h) => [
  [-w / 2, 0],
  [w / 2, 0],
  [w / 2, h],
  [-w / 2, h],
];

/** A pointed arch standing on y = 0: straight up to `spring`, then curving to the point at `top`. */
export function arch(w, spring, top, steps) {
  const curve = Array.from({ length: steps }, (_, i) => {
    const t = i / steps;
    return [(t - 1) * (w / 2), spring + (top - spring) * Math.sin((t * Math.PI) / 2) ** 0.8];
  });
  return [[-w / 2, 0], ...curve, [0, top], ...curve.map(([x, y]) => [-x, y]).reverse(), [w / 2, 0]];
}

/** The same side seen from its other face: courtyard walls, whose ring runs the other way round. */
export const inward = (side) => ({ ...side, out: [-side.out[0], -side.out[1]] });

/** Arched niches along a side, about one every `step` metres, with a coloured surround if `frame` is given. */
export function niches(k, side, { y, width, height, step, steps, frame }) {
  const count = Math.floor(side.length / step);
  const turn = [0, Math.atan2(side.out[0], side.out[1]), 0];
  for (let i = 0; i < count; i++) {
    const at = (out) => {
      const [x, z] = beside(side, ((i + 0.5) * side.length) / count, out);
      return [x, y, z];
    };
    if (frame) k.face(arch(width * 1.3, height * 0.66, height * 1.14, steps), frame, at(0.04), turn);
    k.face(arch(width, height * 0.6, height, steps), DARK, at(0.08), turn);
  }
}

/** A tall entrance block with a tiled border and a deep pointed arch; `angle` turns its face from +z. */
export function portal(k, [x, y, z], angle, { width, height, depth, colour, tile, steps }) {
  const turn = [0, angle, 0];
  k.box(width, height, depth, colour, [x, y, z], turn);
  const on = (d) => [x + Math.sin(angle) * (depth / 2 + d), y, z + Math.cos(angle) * (depth / 2 + d)];
  if (steps > 2) {
    k.face(rect(width * 0.9, height * 0.94), tile, on(0.04), turn);
    k.face(rect(width * 0.76, height * 0.86), colour, on(0.08), turn);
  }
  k.face(arch(width * 0.66, height * 0.55, height * 0.8, steps), tile, on(0.12), turn);
  k.face(arch(width * 0.52, height * 0.5, height * 0.73, steps), DARK, on(0.16), turn);
}

/** A swelling dome of radius `r` on a drum, with a gilt finial. */
export function dome(k, [x, y, z], r, { drum = 0, wall, colour, sides }) {
  if (drum) k.cylinder(r, r, drum, sides, wall, [x, y, z]);
  const profile = [
    [0.98, 0],
    [1.08, 0.32],
    [1, 0.64],
    [0.74, 0.96],
    [0.36, 1.19],
    [0, 1.38],
  ];
  k.turned(
    profile.map(([a, b]) => [a * r, b * r]),
    sides,
    colour,
    [x, y + drum, z],
  );
  k.cylinder(r * 0.02, r * 0.06, r * 0.35, 4, GOLD, [x, y + drum + r * 1.34, z]);
}

/** A tapering minaret `h` metres high: shaft, balcony, lantern and a small dome. */
export function minaret(k, [x, y, z], h, r, { colour, cap, sides }) {
  k.cylinder(r * 0.66, r, h * 0.84, sides, colour, [x, y, z]);
  k.cylinder(r * 1.05, r * 0.7, h * 0.035, sides, colour, [x, y + h * 0.74, z]);
  k.cylinder(r * 0.52, r * 0.56, h * 0.1, sides, colour, [x, y + h * 0.83, z]);
  dome(k, [x, y + h * 0.93, z], r * 0.66, { colour: cap, sides });
}
