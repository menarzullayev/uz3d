// A clay tandir under a little roof, and beside it the stall with stacks of flatbread.
import * as THREE from 'three';

const CLAY = '#b98a62';
const BRICK = '#9a5a40';
const SOOT = '#1d1410';
const WOOD = '#8b5a34';
const BREAD = '#d9a04e';
const CRUST = '#b0702c';
const CLOTH = '#e9e2d0';
const ROOF = '#7c8a8f';

export default function tandir(k, level) {
  const sides = level ? 7 : 14;
  const x = -0.8;
  k.box(1.5, 0.45, 1.5, BRICK, [x, 0, 0]);
  k.turned(
    [
      [0.72, 0],
      [0.74, 0.3],
      [0.62, 0.66],
      [0.4, 0.92],
      [0.26, 1],
    ],
    sides,
    CLAY,
    [x, 0.45, 0],
  );
  k.add(new THREE.CircleGeometry(0.26, sides).rotateX(-Math.PI / 2), SOOT, [x, 1.45, 0]);
  for (const px of [-1.7, 1.7]) for (const pz of [-0.9, 0.9]) k.box(0.08, 2.3, 0.08, WOOD, [px, 0, pz]);
  k.box(3.7, 0.08, 2.2, ROOF, [0, 2.3, 0]);
  k.box(1.4, 0.08, 0.8, WOOD, [0.85, 0.8, 0]);
  const legs = level ? [[0.85, 0, 1.2, 0.1]] : [-0.62, 0.62].flatMap((u) => [-0.32, 0.32].map((v) => [0.85 + u, v]));
  for (const [lx, lz, w = 0.08, d = 0.08] of legs) k.box(w, 0.8, d, WOOD, [lx, 0, lz]);
  if (!level) k.box(1.36, 0.012, 0.76, CLOTH, [0.85, 0.88, 0]);
  const top = level ? 0.88 : 0.892;
  for (const u of [-0.42, 0, 0.42])
    for (const v of [-0.19, 0.19]) {
      // Far away a stack is one disc.
      const stack = level ? 1 : 3;
      for (let n = 0; n < stack; n++)
        k.cylinder(0.14, 0.15, level ? 0.13 : 0.045, level ? 6 : 10, n % 2 ? CRUST : BREAD, [
          0.85 + u,
          top + n * 0.045,
          v,
        ]);
      if (!level) k.add(new THREE.CircleGeometry(0.07, 8).rotateX(-Math.PI / 2), CRUST, [0.85 + u, top + 0.14, v]);
    }
  if (level) return;
  k.turned(
    [
      [0.26, 1],
      [0.2, 1.05],
      [0.17, 0.98],
    ],
    sides,
    BRICK,
    [x, 0.45, 0],
  );
  // Firewood by the plinth.
  for (const [lx, ly] of [
    [-1.63, 0.05],
    [-1.63, 0.15],
    [-1.74, 0.05],
  ])
    k.cylinder(0.05, 0.05, 0.7, 6, WOOD, [lx, ly, -0.35], [Math.PI / 2, 0, 0]);
}
