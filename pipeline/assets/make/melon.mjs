// A street seller's pile on a low wooden stand: watermelons and melons in summer, pomegranates and persimmons
// (`season: 'autumn'`) later.
import * as THREE from 'three';

const WOOD = '#8b5a34';
const STRAW = '#cdb068';
const BOARD = '#f4f1e8';
const INK = '#2b2b2b';

const FRUIT = {
  summer: {
    big: { r: 0.17, long: 1.1, skin: ['#2f6b33', '#8fbf5a'] },
    small: { r: 0.11, long: 1.5, skin: ['#e0b13a', '#eed488'] },
    sign: 'QOVUN',
  },
  autumn: {
    big: { r: 0.14, long: 1, skin: ['#a3262f', '#b9434a'] },
    small: { r: 0.11, long: 0.85, skin: ['#e07b1f', '#ec9a3c'] },
    sign: 'ANOR',
  },
};

/** One fruit, striped by its slices, lying along `yaw`; its lowest point at `y`. */
function fruit(k, level, { r, long, skin }, [x, y, z], yaw) {
  // A sphere's slice has at least three segments: four slices make two stripes of each colour.
  const [slices, rows] = level ? [1, 3] : [4, 5];
  const around = (Math.PI * 2) / slices;
  for (let i = 0; i < slices; i++) {
    const half = new THREE.SphereGeometry(r, level ? 5 : 1, rows, i * around, around).scale(long, 1, 1);
    k.add(half, skin[i % 2], [x, y + r, z], [0, yaw, 0]);
  }
}

/** Where the fruit lies: columns, rows, and how high each layer sits. */
const PILE = [
  { nx: 4, nz: 3, up: 0 },
  { nx: 3, nz: 2, up: 1 },
];

export default function melon(k, level, spec) {
  const { big, small, sign } = FRUIT[spec.season ?? 'summer'];
  for (const x of [-0.95, 0.95]) for (const z of [-0.45, 0.45]) k.box(0.1, 0.22, 0.1, WOOD, [x, 0, z]);
  k.box(2.2, 0.08, 1.15, WOOD, [0, 0.22, 0]);
  if (level > 1) {
    k.box(1.3, 0.42, 0.85, big.skin[0], [-0.35, 0.3, 0]);
    k.box(0.6, 0.3, 0.85, small.skin[0], [0.65, 0.3, 0]);
    return;
  }
  k.box(2.12, 0.04, 1.07, STRAW, [0, 0.3, 0]);
  const floor = 0.34;
  for (const { nx, nz, up } of PILE)
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const x = -0.45 + (i - (nx - 1) / 2) * big.r * 2.1;
        const z = (j - (nz - 1) / 2) * big.r * 2;
        // The upper layer rests in the hollows of the lower one.
        fruit(k, level, big, [x, floor + up * big.r * 1.6, z], ((i + j) % 3) * 0.3 - 0.3);
      }
  for (const [x, z, up, yaw] of [
    [0.6, -0.3, 0, 0.2],
    [0.62, 0, 0, -0.15],
    [0.58, 0.3, 0, 0.1],
    [0.9, -0.16, 0, 1.4],
    [0.9, 0.18, 0, 1.7],
    [0.68, -0.14, 1, -0.2],
    [0.7, 0.15, 1, 0.25],
  ])
    fruit(k, level, small, [x, floor + up * small.r * 1.5, z], yaw);
  if (level) return;
  // The seller's board on its stick.
  k.box(0.05, 0.95, 0.05, WOOD, [1.2, 0, 0.5]);
  k.box(0.62, 0.3, 0.03, BOARD, [1.2, 0.95, 0.5]);
  k.text(sign, 0.13, INK, [1.2, 1.1, 0.52]);
}
