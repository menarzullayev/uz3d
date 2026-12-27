// Concrete street flower box with low shrubs and flowers.
import * as THREE from 'three';

const CONCRETE = '#b4aea3';
const SOIL = '#5a4534';
const LEAF = '#4f7a34';
const LEAF_DARK = '#3c6128';
const FLOWER = '#c2416b';

export default function planter(k, level) {
  k.box(1.2, 0.42, 0.5, CONCRETE);
  if (level > 0) {
    k.box(1.08, 0.2, 0.4, LEAF, [0, 0.42, 0]);
    return;
  }
  for (const z of [-0.26, 0.26]) k.box(1.32, 0.09, 0.06, CONCRETE, [0, 0.4, z]);
  for (const x of [-0.63, 0.63]) k.box(0.06, 0.09, 0.46, CONCRETE, [x, 0.4, 0]);
  k.box(1.16, 0.03, 0.46, SOIL, [0, 0.42, 0]);
  const bush = (r, colour, at) => k.add(new THREE.IcosahedronGeometry(r, 0), colour, at, [0.4, at[0] * 3, 0]);
  bush(0.2, LEAF, [-0.34, 0.56, 0]);
  bush(0.24, LEAF_DARK, [0.02, 0.58, -0.02]);
  bush(0.19, LEAF, [0.38, 0.55, 0.02]);
  for (const [x, y, z] of [
    [-0.45, 0.72, 0.08],
    [-0.2, 0.7, 0.16],
    [0.12, 0.82, 0.04],
    [0.28, 0.68, 0.17],
    [0.48, 0.7, -0.05],
  ])
    k.add(new THREE.OctahedronGeometry(0.05), FLOWER, [x, y, z]);
}
