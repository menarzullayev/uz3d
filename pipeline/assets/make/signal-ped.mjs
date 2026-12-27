// Pedestrian light: red above green, facing +z. Lens centres: y = 2.66 / 2.38, z = 0.11.
import * as THREE from 'three';

const POLE = '#7d848a';
const HEAD = '#1f2224';

export default function signalPed(k, level) {
  k.cylinder(0.05, 0.06, 2.3, level ? 4 : 10, POLE);
  k.box(0.3, 0.64, 0.2, HEAD, [0, 2.2, 0]);
  for (const [colour, y] of [
    ['#a5302a', 2.66],
    ['#23834a', 2.38],
  ]) {
    if (level) k.add(new THREE.PlaneGeometry(0.17, 0.17), colour, [0, y, 0.11]);
    else {
      k.add(new THREE.CircleGeometry(0.1, 12), colour, [0, y, 0.11]);
      k.box(0.24, 0.022, 0.11, HEAD, [0, y + 0.105, 0.15]);
    }
  }
  if (level === 0) k.box(0.12, 0.16, 0.1, '#d9a514', [0, 1.05, 0.08]);
}
