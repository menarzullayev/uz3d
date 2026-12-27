// The Hazrati Imam square: the great mosque with its two minarets and blue domes, the Barak-khan madrasah, and the
// smaller shrines around them. All rings and points in the spec are [x, z] from the model's place.
import { dome, inward, minaret, niches, portal } from '../oriental.mjs';
import { beside, facades, offset, sides } from '../plan.mjs';

const BRICK = '#c6a06a';
const TRIM = '#dcc292';
const BASE = '#a08866';
const TILE = '#2b6c9e';
const BLUE = '#2a93a8';
const WOOD = '#8a5a33';

export default function hazrati(k, level, spec) {
  const { mosque, baroqxon, domes, minarets, halls } = spec;
  const round = [20, 10, 6][level];
  const arches = [6, 3, 2][level];
  /** Walls around a courtyard, or a solid hall without one. */
  const block = (outer, court, height) => {
    const holes = court ? [court] : [];
    k.prism(outer, 0, height, BRICK, holes);
    k.prism(offset(outer, 0.3), height, 0.7, TRIM, court ? [offset(court, -0.3)] : []);
    // The plinth reaches up to the niches, which stand just off the wall.
    if (level < 2) k.prism(offset(outer, 0.35), 0, 1.2, BASE, court ? [offset(court, -0.35)] : []);
  };
  const windows = (list, height) => {
    if (level > 1) return;
    for (const side of list.filter((s) => s.length > 6))
      niches(k, side, {
        y: 1.2,
        width: 2.4,
        height: height * 0.62,
        step: level ? 8 : 4.6,
        steps: level ? 2 : 5,
        frame: level ? undefined : TRIM,
      });
  };
  /** The portal in the middle of the side that looks most towards `way`. */
  const gate = (ring, way, width, height) => {
    const long = facades(ring).filter((s) => s.length > 14);
    const facing = (s) => s.out[0] * way[0] + s.out[1] * way[1];
    const side = long.sort((a, b) => facing(b) - facing(a))[0];
    const [x, z] = beside(side, side.length / 2, -1.4);
    const angle = Math.atan2(side.out[0], side.out[1]);
    portal(k, [x, 0, z], angle, { width, height, depth: 4.5, colour: BRICK, tile: TILE, steps: arches });
  };

  block(mosque.outer, mosque.court, 10);
  windows(sides(mosque.outer), 10);
  gate(mosque.outer, [1, 0], 16, 17);
  // The courtyard wall that faces east carries the tall hall front; the wooden gallery runs along the others.
  const walls = facades(mosque.court).map(inward);
  const west = [...walls].sort((a, b) => b.out[0] - a.out[0])[0];
  for (const side of walls.filter((s) => s !== west && s.length > 6 && level < 2)) {
    const step = level ? 8 : 3.6;
    const count = Math.max(1, Math.round(side.length / step));
    for (let i = 0; i <= count; i++) {
      const [x, z] = beside(side, (side.length * i) / count, 2.2);
      k.cylinder(0.16, 0.24, 6, level ? 4 : 6, WOOD, [x, 0, z]);
    }
    const [x, z] = beside(side, side.length / 2, 1.25);
    k.box(side.length, 0.5, 2.6, WOOD, [x, 6, z], [0, side.angle, 0]);
  }
  // Set into the wall, standing a little proud of it.
  const [hx, hz] = beside(west, west.length / 2, 0.6 - 3);
  portal(k, [hx, 0, hz], Math.atan2(west.out[0], west.out[1]), {
    width: 16,
    height: 23,
    depth: 6,
    colour: BRICK,
    tile: TILE,
    steps: arches,
  });
  for (const [x, z] of domes) dome(k, [x, 10, z], 5.6, { drum: 6, wall: TRIM, colour: BLUE, sides: round });
  for (const [x, z] of minarets) minaret(k, [x, 0, z], 53, 3, { colour: BRICK, cap: BLUE, sides: round });

  block(baroqxon.outer, baroqxon.court, 8.5);
  windows(sides(baroqxon.outer), 8.5);
  windows(sides(baroqxon.court).map(inward), 8.5);
  gate(baroqxon.outer, [1, 0], 17, 15);
  dome(k, [spec.cupola[0], 9, spec.cupola[1]], 5.4, { drum: 7, wall: TRIM, colour: BLUE, sides: round });
  for (const [x, z] of spec.turrets) minaret(k, [x, 0, z], 19, 1.7, { colour: BRICK, cap: BLUE, sides: round });

  for (const { outline, height, cupola, radius } of halls) {
    block(outline, undefined, height);
    windows(sides(outline), height);
    dome(k, [cupola[0], height, cupola[1]], radius, { drum: 2.4, wall: TRIM, colour: BLUE, sides: round });
  }
}
