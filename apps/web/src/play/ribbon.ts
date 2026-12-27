// A flat strip along a line on the road: WebGL draws plain lines one pixel wide, too thin to follow on a phone.
import * as THREE from 'three';

/** Longest piece that is still flat, metres: the ground of the city bends every 16. */
const PIECE = 16;

/** `line` is x, z, x, z, ... in metres; `height` gives the ground there, or undefined where it is not known (yet). */
export function ribbon(
  line: number[],
  width: number,
  height: (x: number, z: number) => number | undefined,
  start = 0,
): THREE.BufferGeometry {
  const points: number[] = [];
  let y = start; // where nothing is known the strip goes on as high as it was
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [x0, z0, x1, z1] = line.slice(i, i + 4);
    const length = Math.hypot(x1 - x0, z1 - z0);
    if (!length) continue;
    const sx = ((z1 - z0) / length) * (width / 2);
    const sz = (-(x1 - x0) / length) * (width / 2);
    const pieces = Math.ceil(length / PIECE);
    for (let k = 0; k < pieces; k++) {
      const at = (n: number): [number, number, number] => {
        const [x, z] = [x0 + ((x1 - x0) * n) / pieces, z0 + ((z1 - z0) * n) / pieces];
        y = height(x, z) ?? y;
        return [x, y + 0.3, z];
      };
      const [ax, ay, az] = at(k);
      const [bx, by, bz] = at(k + 1);
      // Two triangles facing up.
      points.push(ax + sx, ay, az + sz, bx - sx, by, bz - sz, bx + sx, by, bz + sz);
      points.push(ax + sx, ay, az + sz, ax - sx, ay, az - sz, bx - sx, by, bz - sz);
    }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
}
