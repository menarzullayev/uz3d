// Park lamp post, 3.8 m, with a glass lantern.
import * as THREE from 'three';

const IRON = '#2c3a38';
const GLASS = '#f4e7bd';

export default function parklamp(k, level) {
  if (level > 1) {
    k.box(0.12, 3.2, 0.12, IRON);
    k.add(new THREE.OctahedronGeometry(0.32), GLASS, [0, 3.45, 0]);
    return;
  }
  const sides = level ? 5 : 12;
  k.cylinder(0.05, 0.08, 3.2, sides, IRON);
  k.cylinder(0.24, 0.14, 0.42, level ? 6 : 8, GLASS, [0, 3.2, 0]);
  k.cylinder(0.02, 0.33, 0.2, level ? 6 : 8, IRON, [0, 3.62, 0]);
  if (level > 0) return;
  k.turned(
    [
      [0.2, 0],
      [0.2, 0.12],
      [0.11, 0.2],
      [0.09, 0.7],
      [0.06, 0.76],
    ],
    12,
    IRON,
  );
  k.cylinder(0.14, 0.09, 0.09, 8, IRON, [0, 3.11, 0]);
  k.cylinder(0, 0.05, 0.16, 8, IRON, [0, 3.82, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    k.box(
      0.02,
      0.43,
      0.02,
      IRON,
      [Math.cos(a) * 0.19, 3.2, Math.sin(a) * 0.19],
      [Math.sin(a) * 0.23, 0, -Math.cos(a) * 0.23],
    );
  }
}
