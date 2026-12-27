// The Senate building: white stone on the real footprints, a colonnade with tall blue windows along the street
// wings, and a curved gable with the state emblem over the entrance that looks north.
// `front`, `hall` and `tower` in the spec are [x, z] outlines.
import { beside, offset, sides } from '../plan.mjs';

const WHITE = '#eeece6';
const SHADE = '#d6d2c7';
const GLASS = '#4a6f92';
const ROOF = '#9fb0bb';
const EMBLEM = '#3d8f6d';
const GOLD = '#c9a13f';

export default function senate(k, level, { front, hall, tower }) {
  const step = [5, 10, 24][level];
  const round = [10, 5, 4][level];
  /** A wing: base, glass walls behind columns, cornice and roof. */
  const wing = (outline, height) => {
    k.prism(offset(outline, 0.8), 0, 2, SHADE);
    k.prism(offset(outline, -1.6), 2, height - 4, GLASS);
    k.prism(offset(outline, 0.6), height - 2, 1.2, WHITE);
    k.prism(offset(outline, 1.2), height - 0.8, 0.8, SHADE);
    k.prism(offset(outline, -2), height, 0.8, ROOF);
    // Far away the glass alone reads as the colonnade.
    for (const side of level > 1 ? [] : sides(outline)) {
      const count = Math.max(1, Math.round(side.length / step));
      for (let i = 0; i <= count; i++) {
        const [x, z] = beside(side, (side.length * i) / count, -0.5);
        k.cylinder(0.55, 0.65, height - 4, round, WHITE, [x, 2, z]);
      }
    }
  };
  wing(front, 18);
  wing(hall, 13);
  k.prism(tower, 13, 4, WHITE);
  k.prism(offset(tower, 0.8), 17, 0.8, SHADE);
  // The gable over the middle of the north side.
  const north = sides(front)
    .filter((s) => s.length > 30)
    .sort((a, b) => a.mid[1] - b.mid[1])[0];
  // The wall comes as several pieces in one line: the middle of the whole wing, not of one piece.
  const [cx, cz] = [0, 1].map((k) => (Math.min(...front.map((p) => p[k])) + Math.max(...front.map((p) => p[k]))) / 2);
  const t = (cx - north.from[0]) * north.along[0] + (cz - north.from[1]) * north.along[1];
  const [x, z] = beside(north, t, 0.6);
  const turn = [0, Math.atan2(north.out[0], north.out[1]), 0];
  const arc = (w, h, lift) => [
    [-w / 2, 0],
    [w / 2, 0],
    ...Array.from({ length: (level ? 6 : 20) + 1 }, (_, i) => {
      const t = 1 - i / (level ? 6 : 20);
      return [(t - 0.5) * w, lift + Math.sin(t * Math.PI) * h];
    }),
  ];
  k.slab(arc(44, 6, 1), 1, WHITE, [x - north.out[0] * 0.5, 18, z - north.out[1] * 0.5], turn);
  const emblem = (r, colour, out) =>
    k.face(
      Array.from({ length: level ? 8 : 24 }, (_, i) => {
        const a = (i / (level ? 8 : 24)) * Math.PI * 2;
        return [Math.cos(a) * r, Math.sin(a) * r];
      }),
      colour,
      [x + north.out[0] * out, 22, z + north.out[1] * out],
      turn,
    );
  emblem(2.2, GOLD, 0.51);
  emblem(1.7, EMBLEM, 0.53);
  if (level > 0) return;
  // A small lantern with a mast on the crown of the gable.
  k.box(3, 2.2, 1, WHITE, [x, 25, z], turn);
  k.cylinder(0.08, 0.12, 7, 6, GOLD, [x, 27.2, z]);
}
