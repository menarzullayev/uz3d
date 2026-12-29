// The arch before a wedding hall's gate: two tiled posts with lanterns, a pointed arch under garlands, the eight-pointed
// star at its top, and ikat hangings tied back at the posts. Faces +z. The posts stand 2.6 m to either side.
import * as THREE from 'three';
import { arch, GOLD } from '../oriental.mjs';

const CREAM = '#f1e6cf';
const STONE = '#b3a48c';
const TILE = '#1f8f96';
const BLUE = '#24539e';
const LANTERN = '#ffd48a';
const FRAME = '#3a2d1f';
const LEAF = '#2f7a3a';
const FLOWERS = ['#c62f3c', '#f7f1e6', '#e86a8a'];
// An adras: the colours of a woven stripe, from the post inwards.
const ADRAS = ['#a3232f', '#e0a12a', '#f1e6cf', '#1f8f96', '#a3232f', '#6b2a6e'];

const POST = 2.6;
const SPRING = 2.9;

/** How high the underside of the arch is at `x`: the inner edge of its golden band (arch() of oriental.mjs). */
const under = (x) => SPRING + (4.24 - SPRING) * Math.max(0, Math.sin((1 - Math.abs(x) / 2.37) * (Math.PI / 2))) ** 0.8;

/** An eight-pointed star of radius `r`, as an outline. */
const star = (r) =>
  Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    const out = i % 2 ? r * 0.76 : r;
    return [Math.cos(a) * out, Math.sin(a) * out];
  });

/** The band between two pointed arches. */
function band(k, outer, inner, depth, colour, z, steps) {
  // From the spring up: below it the posts stand.
  const over = (side) => arch(...side, steps).slice(1, -1);
  k.slab([...over(outer), ...over(inner).reverse()], depth, colour, [0, 0, z - depth / 2]);
}

export default function weddingGate(k, level) {
  const far = level > 0;
  for (const x of [-POST, POST]) {
    k.box(0.6, 0.35, 0.6, STONE, [x, 0, 0]);
    k.box(0.42, 3.55, 0.42, CREAM, [x, 0.35, 0]);
    for (const y of [0.7, SPRING - 0.15]) k.box(0.48, 0.3, 0.48, TILE, [x, y, 0]);
    k.box(0.56, 0.12, 0.56, GOLD, [x, 3.9, 0]);
    // The lantern, where the city hangs its light.
    k.box(0.26, 0.34, 0.26, LANTERN, [x, 4.08, 0]);
    k.box(0.34, 0.06, 0.34, FRAME, [x, 4.02, 0]);
    k.cylinder(0.02, 0.24, 0.2, far ? 4 : 8, TILE, [x, 4.42, 0]);
  }
  const steps = far ? 4 : 12;
  band(k, [5.62, SPRING, 4.95], [4.82, SPRING, 4.3], 0.22, BLUE, 0, steps);
  band(k, [4.92, SPRING, 4.38], [4.74, SPRING, 4.24], 0.28, GOLD, 0, steps);
  k.slab(star(0.42), 0.34, GOLD, [0, 4.66, -0.17]);
  k.slab(star(0.2), 0.38, TILE, [0, 4.66, -0.19]);

  // Hangings: each stripe falls from the arch, is gathered to the post at the height of a shoulder and spreads again.
  for (const side of [-1, 1]) {
    const inner = POST - 0.21;
    const stripes = far ? 2 : ADRAS.length;
    const wide = 0.66 / stripes;
    for (let i = 0; i < stripes; i++) {
      const at = (from) => side * (inner - from);
      const gathered = (n) => at(0.02 + n * 0.035 * (ADRAS.length / stripes));
      const points = [
        [at(i * wide), under(at(i * wide)) + 0.03],
        [gathered(i), 1.35],
        [at(i * wide * 0.8), 0.12],
        [at((i + 1) * wide * 0.8), 0.12],
        [gathered(i + 1), 1.35],
        [at((i + 1) * wide), under(at((i + 1) * wide)) + 0.03],
      ];
      if (side > 0) points.reverse();
      k.slab(points, 0.05, ADRAS[far ? i * 3 : i], [0, 0, -0.03]);
    }
    if (!far) k.box(0.3, 0.09, 0.1, GOLD, [side * (inner - 0.12), 1.31, 0]);
  }

  if (far) return;
  // Garlands: leaves and flowers along the arch, on the side guests come from.
  const line = arch(5.3, SPRING, 4.7, 16).slice(1, -1);
  line.forEach(([x, y], i) => {
    for (const [dx, dy, r, colour] of [
      [0, 0, 0.11, FLOWERS[i % FLOWERS.length]],
      [0.09, -0.07, 0.08, LEAF],
    ])
      k.add(new THREE.IcosahedronGeometry(r, 0), colour, [x + dx * Math.sign(x || 1), y + dy, 0.17]);
  });
  // A garland winds down each post.
  for (const side of [-1, 1])
    for (let i = 0; i < 14; i++) {
      const y = 1.6 + i * 0.16;
      const turn = i * 0.9;
      k.add(new THREE.IcosahedronGeometry(0.06, 0), i % 3 ? LEAF : FLOWERS[i % 2], [
        side * POST + Math.sin(turn) * 0.25,
        y,
        Math.cos(turn) * 0.25,
      ]);
    }
}
