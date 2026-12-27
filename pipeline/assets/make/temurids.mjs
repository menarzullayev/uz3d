// State Museum of the Temurids (1996): a round building with a ring of slender columns, a crenellated cornice, a
// drum with arched windows and a ribbed blue dome.
import * as THREE from 'three';

const STONE = '#e9e4d8';
const SHADE = '#cfc7b6';
const GLASS = '#35495a';
const DOME = '#1f8fa3';
const RIB = '#2ab0c2';
const GOLD = '#d5aa43';
const STEP = '#a9a294';

/** A window with a pointed arch, its foot at the origin, facing +z. */
const arch = (w, h) => {
  const points = [
    [-w / 2, 0],
    [w / 2, 0],
    [w / 2, h - w * 0.6],
  ];
  for (let i = 1; i < 8; i++) {
    const t = i / 8;
    points.push([(w / 2) * Math.cos((t * Math.PI) / 2), h - w * 0.6 + w * 0.6 * Math.sin((t * Math.PI) / 2)]);
  }
  points.push([0, h]);
  for (let i = 7; i > 0; i--) {
    const t = i / 8;
    points.push([(-w / 2) * Math.cos((t * Math.PI) / 2), h - w * 0.6 + w * 0.6 * Math.sin((t * Math.PI) / 2)]);
  }
  points.push([-w / 2, h - w * 0.6]);
  return points;
};

export default function temurids(k, level) {
  const round = [40, 20, 10][level];
  /** `n` places on a circle: position and the turn that makes +z look outwards. */
  const ring = (n, r, y, place) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      place([Math.cos(a) * r, y, Math.sin(a) * r], [0, Math.PI / 2 - a, 0], i);
    }
  };
  const disc = (r, y, h, colour) => k.cylinder(r, r, h, round, colour, [0, y, 0]);
  disc(36, 0, 0.6, STEP);
  disc(34, 0.6, 0.6, STEP);
  disc(27, 1.2, 10.3, STONE);
  disc(33.5, 11.5, 1.2, STONE); // the roof over the colonnade
  disc(29, 12.7, 0.8, SHADE);
  disc(15, 13.5, 7, STONE);
  disc(16, 20.5, 0.9, SHADE);
  const dome = [
    [14, 0],
    [14.6, 2],
    [14.2, 5],
    [12.6, 8],
    [9.8, 11],
    [6, 13.5],
    [2.2, 15.2],
    [0.4, 16.2],
  ];
  const profile = level > 1 ? [dome[0], dome[2], dome[5], dome[7]] : dome;
  k.turned([...profile, [0, profile.at(-1)[1]]], round, DOME, [0, 21.4, 0]);
  k.cylinder(0.35, 0.6, 2.4, level ? 5 : 10, GOLD, [0, 37.4, 0]);
  if (level > 1) {
    ring(12, 31.5, 1.2, (at) => k.box(1.1, 10.3, 1.1, STONE, at));
    return;
  }
  k.add(new THREE.SphereGeometry(0.75, level ? 6 : 12, level ? 4 : 8), GOLD, [0, 40.2, 0]);
  ring(level ? 24 : 36, 31.5, 1.2, (at) => {
    k.cylinder(0.32, 0.42, 9.8, level ? 5 : 10, STONE, at);
    if (!level) k.box(1.1, 0.5, 1.1, SHADE, [at[0], 11, at[2]]);
  });
  ring(level ? 12 : 24, 27.01, 2.2, (at, turn) => k.face(arch(3, 7), GLASS, at, turn));
  ring(level ? 8 : 16, 15.01, 14.6, (at, turn) => k.face(arch(2.2, 4.6), GLASS, at, turn));
  // Ribs of the dome, a little outside its skin.
  ring(level ? 16 : 32, 1, 0, (at) =>
    k.tube(
      dome.slice(0, -1).map(([r, y]) => [at[0] * (r + 0.05), 21.4 + y, at[2] * (r + 0.05)]),
      dome.slice(0, -1).map(([r]) => Math.max(0.06, r * 0.018)),
      level ? 3 : 4,
      RIB,
    ),
  );
  if (level > 0) return;
  ring(60, 33.2, 12.7, (at, turn) =>
    k.slab(
      [
        [-0.8, 0],
        [0.8, 0],
        [0.8, 0.7],
        [0, 1.4],
        [-0.8, 0.7],
      ],
      0.25,
      SHADE,
      at,
      turn,
    ),
  );
  ring(32, 15.6, 21.4, (at, turn) => k.face(arch(1.4, 1.6), SHADE, at, turn));
  // The portal towards the square (+z).
  k.box(11, 13.5, 2, STONE, [0, 1.2, 33]);
  k.face(arch(6, 10.5), GLASS, [0, 1.2, 34.01]);
  k.box(11.6, 0.7, 2.6, SHADE, [0, 14.7, 33]);
}
