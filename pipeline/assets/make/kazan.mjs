// A great kazan on its clay o'choq, with sumalak in it and the fire under it. The cook stands towards -z; the fire's
// mouth is towards +x. Its rim is 0.72 m up and the sumalak 0.62 m, where the city's paddle reaches it.
import * as THREE from 'three';

const CLAY = '#a86f4c';
const SOOT = '#1b1410';
const IRON = '#232321';
const RIM = '#3d3b36';
const SUMALAK = '#7d411d';
const FOAM = '#a4632f';
const WOOD = '#6e4a2a';
const EMBER = '#ff7a1e';
const FLAME = '#ffc23a';

export default function kazan(k, level) {
  const sides = level ? 10 : 24;
  k.turned(
    [
      [0.66, 0],
      [0.63, 0.1],
      [0.54, 0.3],
      [0.53, 0.38],
      [0.46, 0.38],
    ],
    sides,
    CLAY,
    [0, 0, 0],
  );
  // The bowl of cast iron, its thick rim and the inside of it down to the sumalak.
  k.turned(
    [
      [0.22, 0.3],
      [0.46, 0.4],
      [0.6, 0.6],
      [0.65, 0.68],
    ],
    sides,
    IRON,
    [0, 0, 0],
  );
  k.turned(
    [
      [0.65, 0.68],
      [0.67, 0.72],
      [0.58, 0.72],
      [0.56, 0.62],
    ],
    sides,
    RIM,
    [0, 0, 0],
  );
  for (const side of [-1, 1]) k.box(0.09, 0.05, 0.24, IRON, [side * 0.69, 0.66, 0]);
  k.add(new THREE.CircleGeometry(0.565, sides).rotateX(-Math.PI / 2), SUMALAK, [0, 0.62, 0]);

  // The mouth of the fire: a flat clay front built out of the round side, a dark arch in it, embers and flames.
  const front = [
    [-0.27, 0],
    [0.27, 0],
    [0.27, 0.22],
    [0.14, 0.33],
    [-0.14, 0.33],
    [-0.27, 0.22],
  ];
  k.slab(front, 0.18, CLAY, [0.48, 0, 0], [0, Math.PI / 2, 0]);
  const mouth = [
    [-0.2, 0],
    [0.2, 0],
    [0.2, 0.17],
    [0.1, 0.27],
    [-0.1, 0.27],
    [-0.2, 0.17],
  ];
  k.face(mouth, SOOT, [0.662, 0.01, 0], [0, Math.PI / 2, 0]);
  if (level) return;
  for (const [z, h, colour] of [
    [-0.07, 0.16, EMBER],
    [0.06, 0.2, FLAME],
    [0, 0.11, FLAME],
  ])
    k.cylinder(0, 0.055, h, 5, colour, [0.665, 0.04, z]);
  for (let i = 0; i < 6; i++)
    k.box(0.05, 0.03, 0.06, i % 2 ? EMBER : SOOT, [0.68 + (i % 3) * 0.04, 0, -0.12 + i * 0.05]);
  // Logs pushed into the mouth.
  for (const [z, turn] of [
    [-0.11, 0.25],
    [0.02, -0.05],
    [0.13, -0.3],
  ])
    k.add(new THREE.CylinderGeometry(0.045, 0.05, 0.56, 7).rotateZ(Math.PI / 2), WOOD, [0.9, 0.055, z], [0, turn, 0]);
  // What boils up in the sumalak.
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4;
    const r = 0.08 + (i / 14) * 0.42;
    k.add(new THREE.SphereGeometry(0.025 + (i % 3) * 0.012, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), FOAM, [
      Math.sin(a) * r,
      0.62,
      Math.cos(a) * r,
    ]);
  }
}
