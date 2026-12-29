// The castle of Magic City: pale stone walls with battlements, an arched gatehouse, a crowd of round towers under
// steep blue cones round one tall keep, and a white shell for the fountain shows in the lake before it. Footprint
// from OpenStreetMap; the lake is to the east (+x).
import * as THREE from 'three';
import { arch } from '../oriental.mjs';
import { sides } from '../plan.mjs';
import { block, facing, patch } from './facade.mjs';

const STONE = '#c6beae';
const BLUE_STONE = '#8496ac';
const ROOF = '#2d4f8e';
const TRIM = '#e4ded0';
const GOLD = '#d2ad45';
const WINDOW = '#33415c';
const WALL = 9;
/** How far out the face of a near tower lies, of its radius: ten flat sides. */
const FACE = Math.cos(Math.PI / 10);

/** Towers: [along the front from its middle, behind the front, radius, height of the wall, height of the cone]. */
const TOWERS = [
  [-30, -3, 3, 14, 9],
  [30, -3, 3, 14, 9],
  [-21, -1, 2.2, 19, 8],
  [21, -1, 2.2, 19, 8],
  [-9.5, 1, 2.4, 22, 10],
  [9.5, 1, 2.4, 22, 10],
  [-15, -16, 3.2, 24, 11],
  [14, -18, 2.8, 27, 10],
  [-28, -30, 2.6, 13, 7],
  [28, -30, 2.6, 13, 7],
];

/** A round tower: shaft, a ring under the eaves, the cone and its gilt tip. */
function tower(k, level, at, radius, high, cone, colour = STONE) {
  const [x, y, z] = at;
  const sides = level > 1 ? 5 : level ? 7 : 10;
  k.cylinder(radius, radius, high, sides, colour, [x, y, z]);
  if (!level) k.cylinder(radius * 1.2, radius * 1.05, 0.9, sides, TRIM, [x, y + high - 0.9, z]);
  k.cylinder(0, radius * 1.28, cone, sides, ROOF, [x, y + high, z]);
  if (level > 1) return;
  k.cylinder(0.04, 0.16, 1.8, 4, GOLD, [x, y + high + cone - 0.3, z]);
}

export default function castle(k, level, { outline }) {
  const east = Math.max(...outline.map((p) => p[0]));
  const side = facing([east, 30], [1, 0], 60);
  const mid = 30;
  k.prism(outline, -1.5, WALL + 1.5, STONE);
  // The gatehouse and the keep behind it.
  block(k, side, mid, -1.5, 15, 18.5, 9, BLUE_STONE, -6);
  k.cylinder(0, 9, 8, 4, ROOF, side.at(mid, 17, -2), [0, Math.PI / 4, 0]);
  const keep = side.at(mid, 0, -12);
  tower(k, level, keep, 6.5, 26, 0.1, BLUE_STONE);
  tower(k, level, [keep[0], 26, keep[2]], 4, 10, 0.1);
  tower(k, level, [keep[0], 36, keep[2]], 2.8, 6, 14);
  for (const [u, d, radius, high, cone] of level > 1 ? TOWERS.slice(0, 6) : TOWERS)
    tower(k, level, side.at(mid + u, 0, d - 2), radius, high, cone, radius > 2.5 ? STONE : TRIM);
  if (level > 1) return;

  // The gate and the arches beside it.
  k.face(arch(7, 6.5, 11, level ? 4 : 9), TRIM, side.at(mid, 0, 3.02), side.turn);
  k.face(arch(5.4, 6, 9.6, level ? 4 : 9), WINDOW, side.at(mid, 0, 3.05), side.turn);
  for (const off of [-5.6, 5.6])
    k.face(arch(2.4, 3.6, 5.6, level ? 3 : 6), WINDOW, side.at(mid + off, 0, 3.05), side.turn);
  for (let i = -2; i <= 2; i++) patch(k, side, mid + i * 2.6, 12.4, 1.2, 2.6, WINDOW, 3.015);

  for (const wall of sides(outline)) {
    if (wall.length < 4) continue;
    const turn = [0, Math.atan2(wall.out[0], wall.out[1]), 0];
    const at = (u, y, d) => [
      wall.from[0] + wall.along[0] * u + wall.out[0] * d,
      y,
      wall.from[1] + wall.along[1] * u + wall.out[1] * d,
    ];
    const n = Math.floor(wall.length / (level ? 6 : 2.4));
    for (let i = 0; i < n; i++)
      k.box(level ? 2.4 : 1.2, 1, 0.6, TRIM, at(((i + 0.5) * wall.length) / n, WALL, -0.3), turn);
    for (let u = 3; u < wall.length - 1; u += 5)
      k.face(arch(1.8, 2.4, 3.8, level ? 2 : 5), WINDOW, at(u, 2.4, 0.03), turn);
  }
  if (!level) {
    // Windows up the towers, on the side of the lake.
    for (const [u, d, radius, high] of TOWERS)
      for (let y = 10.5; y < high - 3; y += 4)
        patch(k, side, mid + u, y, 0.7, 1.7, WINDOW, d - 2 + radius * FACE + 0.01);
    for (const y of [28, 32]) patch(k, side, mid, y, 1, 2.2, WINDOW, -12 + 4 * FACE + 0.01);
  }
  // The shell in the water.
  const [x, , z] = side.at(mid, 0, 17);
  const shell = new THREE.SphereGeometry(9, level ? 10 : 20, level ? 4 : 8, 0, Math.PI * 2, 0, Math.PI / 2);
  k.add(shell.scale(0.3, 1, 1), '#f2f3f5', [x, 0, z]);
}
