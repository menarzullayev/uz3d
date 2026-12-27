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
const WOOD = '#6b4426';
const CARVED = '#4f311a';

/** A window with a pointed arch, its foot at the origin, facing +z. */
export const arch = (w, h) => {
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
  // From the roof up the building is open in the middle: the museum's hall (temurids-inside.mjs) looks up there.
  const drum = (r, y, h, colour) =>
    k.add(new THREE.CylinderGeometry(r, r, h, round, 1, true).translate(0, h / 2, 0), colour, [0, y, 0]);
  // The ring starts a quarter turn on, so that its corners meet the drum's however few sides there are.
  const rim = (from, to, y, colour, up = true) =>
    k.add(
      new THREE.RingGeometry(from, to, round, 1, Math.PI / 2),
      colour,
      [0, y, 0],
      [up ? -Math.PI / 2 : Math.PI / 2, 0, 0],
    );
  drum(33.5, 11.5, 1.2, STONE); // the roof over the colonnade
  rim(27, 33.5, 11.5, STONE, false);
  rim(29, 33.5, 12.7, STONE);
  drum(29, 12.7, 0.8, SHADE);
  rim(15, 29, 13.5, SHADE);
  drum(15, 13.5, 7, STONE);
  drum(16, 20.5, 0.9, SHADE);
  rim(15, 16, 20.5, SHADE, false);
  rim(14, 16, 21.4, SHADE);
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
  // Its doors, two carved walnut leaves under the glass of the arch: a dark panel alone does not read as a way in.
  if (level < 2) {
    k.box(6.2, 0.35, 0.2, SHADE, [0, 7.9, 34.12]);
    for (const side of [-1, 1]) {
      k.box(2.7, 6.7, 0.1, WOOD, [side * 1.38, 1.2, 34.07]);
      for (const y of [1.7, 4.9]) k.box(1.9, 2.5, 0.04, CARVED, [side * 1.38, y, 34.135]);
      k.box(0.14, 0.8, 0.08, GOLD, [side * 0.24, 4.1, 34.16]);
      k.box(0.45, 8, 0.5, SHADE, [side * 3.25, 1.2, 34.15]);
    }
  }
  k.box(11.6, 0.7, 2.6, SHADE, [0, 14.7, 33]);
}
