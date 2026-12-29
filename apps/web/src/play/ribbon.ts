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

/** Arrows that flow along the way ahead of the car, in metres; `speed` in m/s. */
export const ARROWS = { every: 3, width: 0.5, thick: 0.18, far: 70, fade: 25, speed: 5 } as const;
/** Two arms of two triangles each. */
const CORNERS = 12;
export const ARROW_CORNERS = CORNERS * (Math.ceil(ARROWS.far / ARROWS.every) + 1);

/**
 * Writes the arrows ahead of `car` into `position` (x, y, z a corner) and `colour` (r, g, b, alpha a corner), both
 * ARROW_CORNERS long, and says how many corners were written. They fade away with distance.
 */
export function chevrons(
  line: number[],
  car: { x: number; z: number },
  seconds: number,
  height: (x: number, z: number) => number | undefined,
  start: number,
  roads: number[] | undefined,
  position: Float32Array,
  colour: Float32Array,
): number {
  // Where along the line the car is: the nearest point of the nearest piece.
  let from = 0;
  let off = Number.POSITIVE_INFINITY;
  const along: number[] = [0];
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [x0, z0, x1, z1] = line.slice(i, i + 4);
    const [dx, dz] = [x1 - x0, z1 - z0];
    const length = Math.hypot(dx, dz);
    const t = Math.max(0, Math.min(1, ((car.x - x0) * dx + (car.z - z0) * dz) / (length * length || 1)));
    const away = Math.hypot(x0 + dx * t - car.x, z0 + dz * t - car.z);
    if (away < off) [from, off] = [along[i / 2] + t * length, away];
    along.push(along[i / 2] + length);
  }
  const end = along.at(-1)!;
  let corners = 0;
  let y = start;
  let k = 0;
  for (let ahead = (seconds * ARROWS.speed) % ARROWS.every; ahead < ARROWS.far; ahead += ARROWS.every) {
    const s = from + ahead;
    if (s >= end) break;
    while (along[k + 1] < s) k++;
    const [x0, z0, x1, z1] = line.slice(2 * k, 2 * k + 4);
    const length = along[k + 1] - along[k] || 1;
    const part = (s - along[k]) / length;
    const [fx, fz] = [(x1 - x0) / length, (z1 - z0) / length];
    const [x, z] = [x0 + (x1 - x0) * part, z0 + (z1 - z0) * part];
    const road = roads && roads[k] + (roads[k + 1] - roads[k]) * part;
    y = onRoad(height(x, z), road) ?? y;
    // In near the bonnet, out in the distance.
    const alpha = Math.max(0, Math.min(1, ahead / ARROWS.every, (ARROWS.far - ahead) / ARROWS.fade));
    /** A corner `forth` metres along the way and `side` metres across it. */
    const put = (forth: number, side: number) => {
      position.set([x + fx * forth + fz * side, y + 0.25, z + fz * forth - fx * side], corners * 3);
      colour.set([1, 1, 1, alpha], corners * 4);
      corners++;
    };
    const half = ARROWS.width / 2;
    for (const arm of [half, -half]) {
      const tip = half;
      const tail = -half;
      put(tip, 0);
      put(tail, arm);
      put(tail - ARROWS.thick, arm);
      put(tip, 0);
      put(tail - ARROWS.thick, arm);
      put(tip - ARROWS.thick, 0);
    }
  }
  return corners;
}
