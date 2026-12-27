// A flat strip along a line on the road: WebGL draws plain lines one pixel wide, too thin to follow on a phone.
import { LIFT } from '@uz3d/core/physics/terrain';
import * as THREE from 'three';

/** Longest piece that is still flat, metres: the ground of the city bends every 16. */
const PIECE = 16;

/** A road this much below the terrain is in a tunnel or a cutting, m; less is how the heights between samples differ. */
const SUNK = 1;

/**
 * Where the route is drawn: `ground` is the terrain (never a bridge's deck), `road` the road's own height. On a bridge
 * or a ramp the road is the higher, in a tunnel far the lower; on the ground the two all but agree.
 */
export const onRoad = (ground: number | undefined, road: number | undefined) => {
  if (road === undefined) return ground;
  const deck = road + LIFT;
  return ground === undefined || deck < ground - SUNK ? deck : Math.max(ground, deck);
};

/**
 * `line` is x, z, x, z, ... in metres; `height` gives the ground there, or undefined where it is not known (yet);
 * `roads` the road's own height at each point of the line, where the server says it.
 */
export function ribbon(
  line: number[],
  width: number,
  height: (x: number, z: number) => number | undefined,
  start = 0,
  roads?: number[],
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
        const road = roads && roads[i / 2] + ((roads[i / 2 + 1] - roads[i / 2]) * n) / pieces;
        y = onRoad(height(x, z), road) ?? y;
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
