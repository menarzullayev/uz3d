// Draws the pedestrians near the camera, and the zebra crossings they use.
import * as THREE from 'three';
// The same code the game server runs: who is where follows from the time alone.
import {
  blocks,
  place,
  type Street,
  share,
  tashkentHour,
  type Walker,
  walkerAt,
  walkers,
} from '../../../game/src/life/walkers.ts';
import type { Crowd, Person } from './crowd.ts';
import { isWinter, lookFor } from './looks.ts';

/** Metres round the camera and most people drawn, by graphics tier. */
export const AROUND = { low: [90, 24], mid: [150, 100], high: [230, 320] } as const;
/** Metres: closer than this nobody appears or vanishes, unless the camera itself has jumped. */
const QUIET = 45;

/** White stripes across every crossing, in one draw call. */
function zebras(all: ReturnType<typeof blocks>) {
  const stripes: THREE.Matrix4[] = [];
  const done = new Set<number>();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const b of all)
    for (const [id, d] of [
      [b.id, b.from],
      [b.id + 1, b.to],
    ]) {
      // Stripes only where people cross.
      if (done.has(id) || !b.open[0] || !b.open[1]) continue;
      done.add(id);
      const { width } = b.street;
      // Just above the road as the prototype city lays it.
      const y = 0.11 + width * 0.002;
      for (let s = -width / 2 + 0.5; s < width / 2; s += 1) {
        const at = place(b, d, s);
        turn.setFromAxisAngle(up, Math.atan2(at.dx, at.dz));
        stripes.push(new THREE.Matrix4().compose(new THREE.Vector3(at.x, y, at.z), turn, new THREE.Vector3(1, 1, 1)));
      }
    }
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.5, 3).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0xd8d8d2 }),
    stripes.length,
  );
  for (const [i, m] of stripes.entries()) mesh.setMatrixAt(i, m);
  mesh.receiveShadow = true;
  return mesh;
}

export interface Options {
  /** Metres. */
  radius: number;
  most: number;
  /** The time in ms, and the hour of the day when it is forced. */
  now?: () => number;
  hour?: number;
  /** Warm clothes; by the calendar when not given. */
  winter?: boolean;
}

export function startPedestrians(
  scene: THREE.Scene,
  crowd: Crowd,
  streets: Street[],
  camera: THREE.Camera,
  { radius, most, now = Date.now, hour, winter = isWinter(now()) }: Options,
) {
  const all = blocks(streets);
  scene.add(zebras(all));
  const known = new Map<number, Walker[]>();
  const shown = new Map<Walker, Person>();
  let due = 0;
  let was: THREE.Vector3 | undefined;

  /** Who is out and near: looked over once a second, the nearest first when there are too many. */
  function choose(time: number) {
    const out = share(hour ?? tashkentHour(time * 1000));
    const near: [number, Walker][] = [];
    const { x, z } = camera.position;
    const quiet = !was || was.distanceTo(camera.position) > 40 ? 0 : QUIET;
    was = camera.position.clone();
    for (const b of all) {
      if (Math.hypot(b.x - x, b.z - z) > radius * 1.15 + b.r) continue;
      let list = known.get(b.id);
      if (!list) known.set(b.id, (list = walkers(b)));
      for (const w of list) {
        const at = walkerAt(w, time);
        const d = Math.hypot(at.x - x, at.z - z);
        // Who is there already stays a little farther out, and close by stays whatever the hour says.
        if (shown.has(w)) {
          if (d < quiet) near.push([-1, w]);
          else if (w.rank < out && d < radius * 1.15) near.push([d * 0.85, w]);
        } else if (w.rank < out && d >= quiet && d < radius) near.push([d, w]);
      }
    }
    near.sort((a, b) => a[0] - b[0]);
    const keep = new Set(near.slice(0, most).map(([, w]) => w));
    for (const [w, p] of shown)
      if (!keep.has(w)) {
        crowd.remove(p);
        shown.delete(w);
      }
    for (const w of keep)
      if (!shown.has(w)) {
        const at = walkerAt(w, time);
        const position = new THREE.Vector3(at.x, 0.12, at.z);
        shown.set(w, crowd.add(lookFor(w.id, undefined, winter), { position, yaw: at.yaw, speed: at.speed }));
      }
  }

  return (dt: number) => {
    const time = now() / 1000;
    due -= dt;
    if (due <= 0) {
      due = 1;
      choose(time);
    }
    for (const [w, p] of shown) {
      const at = walkerAt(w, time);
      p.position.set(at.x, 0.12, at.z);
      p.yaw = at.yaw;
      p.speed = at.speed;
      p.onPhone = w.phone && at.speed === 0;
    }
  };
}
