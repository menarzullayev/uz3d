// The pipes of Tashkent City's dancing fountain, just breaking the face of the lake: a ring of twelve nozzles, one of
// twenty-four and a drum in the middle. The water itself is drawn by apps/web/src/landmarks/fountain.ts.
import * as THREE from 'three';

const PIPE = '#3f464b';
const BRASS = '#8c7340';
// The lake slopes a little here, and the pipes with it (surface() of fountain.ts).
const [EAST, SOUTH] = [0.0035, 0.0135];

export default function lakeFountain(k, level) {
  const sides = level ? 6 : 10;
  k.cylinder(1.6, 1.8, 0.3, level ? 8 : 20, PIPE, [0, 0, 0]);
  for (const [radius, nozzles] of [
    [9, 12],
    [19, 24],
  ]) {
    const ring = new THREE.TorusGeometry(radius, 0.12, level ? 3 : 4, level ? 24 : 64);
    k.add(ring.rotateX(Math.PI / 2 - SOUTH).rotateZ(EAST), PIPE, [0, 0.08, 0]);
    for (let i = 0; i < nozzles && !level; i++) {
      const a = (i / nozzles) * Math.PI * 2;
      const [x, z] = [Math.sin(a) * radius, Math.cos(a) * radius];
      k.cylinder(0.08, 0.14, 0.34, sides, BRASS, [x, EAST * x + SOUTH * z, z]);
    }
  }
}
