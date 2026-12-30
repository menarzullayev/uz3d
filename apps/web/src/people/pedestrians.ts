// Draws the pedestrians near the camera, and the zebra crossings they use.
import * as THREE from 'three';
// The same code the game server runs: who is where follows from the time alone.
import {
  blocks,
  type Day,
  dayOf,
  place,
  type Street,
  share,
  tashkentHour,
  type Walker,
  walkerAt,
  walkers,
} from '../../../game/src/life/walkers.ts';
import { BAZAARS } from '../audio/city.ts';
import type { Crowd, Person } from './crowd.ts';
import { giveWay, type Mover } from './dodge.ts';
import { type Dress, isWinter, lookBeside, lookFor } from './looks.ts';
import { STANDS } from './motion.ts';

/** Metres round the camera and most people drawn, by graphics tier. */
export const AROUND = { low: [90, 24], mid: [150, 100], high: [230, 320] } as const;
/** Metres: closer than this nobody appears or vanishes, unless the camera itself has jumped. */
const QUIET = 45;
/** Metres round a bazaar where the streets are busier, and the hours of its morning. */
const MARKET = { radius: 350, from: 7, to: 13 };

/** White stripes across every crossing, in one draw call. A city that knows its zebras has them painted already. */
function zebras(all: ReturnType<typeof blocks>, floor?: Floor) {
  const stripes: THREE.Matrix4[] = [];
  const done = new Set<number>();
  const turn = new THREE.Quaternion();
  for (const b of all)
    for (const [id, d] of [
      [b.id, b.from],
      [b.id + 1, b.to],
    ]) {
      // Stripes only where people cross.
      if (done.has(id) || !b.open[0] || !b.open[1] || b.street.zebras) continue;
      done.add(id);
      const { width } = b.street;
      for (let s = -width / 2 + 0.5; s < width / 2; s += 1) {
        const at = place(b, d, s);
        // Just above the road: flat as the prototype city lays it, or leaning with the real ground.
        let y = 0.11 + width * 0.002;
        let lean = 0;
        if (floor) {
          const end = (m: number) => floor(at.x + at.dx * m, at.z + at.dz * m);
          y = (end(1.5) + end(-1.5)) / 2 + 0.03;
          lean = Math.atan2(end(-1.5) - end(1.5), 3);
        }
        turn.setFromEuler(new THREE.Euler(lean, Math.atan2(at.dx, at.dz), 0, 'YXZ'));
        stripes.push(new THREE.Matrix4().compose(new THREE.Vector3(at.x, y, at.z), turn, new THREE.Vector3(1, 1, 1)));
      }
    }
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.5, 3).rotateX(-Math.PI / 2),
    // Drawn over the streamed road, which is itself pulled towards the camera (world/stream.ts).
    new THREE.MeshLambertMaterial({
      color: 0xd8d8d2,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
    stripes.length,
  );
  for (const [i, m] of stripes.entries()) mesh.setMatrixAt(i, m);
  mesh.receiveShadow = true;
  return mesh;
}

const frustum = new THREE.Frustum();
const sight = new THREE.Matrix4();
const body = new THREE.Sphere(new THREE.Vector3(), 1.2);
/** Whether somebody may appear or vanish at a place unnoticed: farther than `far`, or out of the picture. */
export function unseen(camera: THREE.Camera, far: number) {
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(sight.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return (x: number, y: number, z: number) => {
    body.center.set(x, y + 0.9, z);
    return Math.hypot(x - camera.position.x, z - camera.position.z) > far || !frustum.intersectsSphere(body);
  };
}

export interface Options {
  /** Metres. */
  radius: number;
  most: number;
  /** How many of them others have drawn already: the market's people are of the same crowd. */
  taken?: () => number;
  /** The time in ms, and the city's hour of the day; by the clock of Tashkent when not given. */
  now?: () => number;
  hour?: () => number;
  /** Whether a street of here is as full as one by a bazaar, at any hour. */
  lively?: (x: number, z: number) => boolean;
  /** Places that are lit at night, beside the bazaars and the wide avenues. */
  lit?: readonly { x: number; z: number }[];
  /** The kind of day, when it is forced. */
  day?: Day;
  /** Warm clothes; by the calendar when not given. */
  winter?: boolean;
  /** Cars and players on foot, for the passers-by to give way to. */
  movers?: (dt: number) => Mover[];
}

type Floor = (x: number, z: number) => number;
/** Pavements that come and go: tiles of the streamed city, with its ground under them. */
export interface Land {
  version: number;
  blocks(): ReturnType<typeof blocks>;
  floor: Floor;
}

export function startPedestrians(
  scene: THREE.Scene,
  crowd: Crowd,
  land: Street[] | Land,
  camera: THREE.Camera,
  {
    radius,
    most,
    taken,
    now = Date.now,
    hour = () => tashkentHour(now()),
    lively = () => false,
    lit = [],
    day,
    winter = isWinter(now()),
    movers,
  }: Options,
) {
  const fixed = Array.isArray(land) ? land : undefined;
  const live = Array.isArray(land) ? undefined : land;
  const floor = live?.floor;
  const height = (x: number, z: number) => floor?.(x, z) ?? 0.12;
  let all: ReturnType<typeof blocks> = [];
  let stripes: THREE.InstancedMesh | undefined;
  let built = -1;
  const known = new WeakMap<ReturnType<typeof blocks>[number], Walker[]>();
  /** By the walker's number, which stays when the streets are read again. */
  const shown = new Map<number, [Walker, Person]>();
  function read() {
    const version = live?.version ?? 0;
    if (version === built) return;
    built = version;
    all = fixed ? blocks(fixed) : (live?.blocks() ?? []);
    if (stripes) {
      scene.remove(stripes);
      stripes.geometry.dispose();
      stripes.dispose();
    }
    stripes = zebras(all, floor);
    scene.add(stripes);
  }
  let due = 0;
  /** How the street is dressed just now. */
  let dress: Dress = 'usual';
  const market = (b: { x: number; z: number }) => BAZAARS.some((m) => Math.hypot(b.x - m.x, b.z - m.z) < MARKET.radius);
  let was: THREE.Vector3 | undefined;
  /** By walker: whether they are out, as the hour had it when nobody could have seen it change. */
  const abroad = new Map<number, boolean>();
  /** Where people are about at night: under the lamps of an avenue, by a bazaar, by a lit door. */
  const bright = (b: { x: number; z: number; street: { width: number } }) =>
    b.street.width >= 12 || [...BAZAARS, ...lit].some((p) => Math.hypot(b.x - p.x, b.z - p.z) < 200);

  /** Who is out and near: looked over once a second, the nearest first when there are too many. */
  function choose(time: number) {
    read();
    const clock = hour();
    const night = clock >= 21 || clock < 5;
    const today = day ?? dayOf(time * 1000);
    const out = share(clock, today);
    const juma = today === 'friday' && clock >= 12 && clock < 15;
    dress = today === 'feast' ? 'feast' : juma ? 'juma' : 'usual';
    // A bazaar is full in the morning; the rest of the day its streets are like any other.
    const trade = clock >= MARKET.from && clock < MARKET.to;
    const near: [number, Walker][] = [];
    const { x, z } = camera.position;
    // After a jump of the camera everything is new anyway.
    const jumped = !was || was.distanceTo(camera.position) > 40;
    const quiet = jumped ? 0 : QUIET;
    was = camera.position.clone();
    const hidden = unseen(camera, radius * 0.75);
    if (jumped) abroad.clear();
    for (const b of all) {
      if (Math.hypot(b.x - x, b.z - z) > radius * 1.15 + b.r) continue;
      const busy = market(b);
      let list = known.get(b);
      if (!list) known.set(b, (list = walkers(b, busy || lively(b.x, b.z))));
      const here = (busy && !trade ? out / 2 : out) * (night && bright(b) ? 3 : 1);
      for (const w of list) {
        const at = walkerAt(w, time);
        const d = Math.hypot(at.x - x, at.z - z);
        // The city's hour turns every few minutes: somebody comes out or goes home only where nobody sees it.
        const due = w.rank < here;
        let is = abroad.get(w.id);
        if (is === undefined || (is !== due && hidden(at.x, height(at.x, at.z), at.z))) abroad.set(w.id, (is = due));
        // Who is there already stays a little farther out, and close by stays whatever the hour says.
        if (shown.has(w.id)) {
          if (d < quiet) near.push([-1, w]);
          else if (is && d < radius * 1.15) near.push([d * 0.85, w]);
        } else if (is && d >= quiet && d < radius) near.push([d, w]);
      }
    }
    near.sort((a, b) => a[0] - b[0]);
    const budget = Math.max(0, most - (taken?.() ?? 0));
    const keep = new Map(near.slice(0, budget).map(([, w]) => [w.id, w]));
    // What others take of the crowd makes nobody vanish in sight: who is looked at stays until they are not.
    for (const [, w] of near.slice(budget, most)) {
      const p = shown.get(w.id)?.[1];
      if (p && !hidden(p.position.x, p.position.y, p.position.z)) keep.set(w.id, w);
    }
    for (const [id, [, p]] of shown)
      if (!keep.has(id)) {
        crowd.remove(p);
        shown.delete(id);
      }
    for (const [id, w] of keep) {
      const old = shown.get(id);
      if (old) old[0] = w;
      else {
        const at = walkerAt(w, time);
        const position = new THREE.Vector3(at.x, height(at.x, at.z), at.z);
        // Who walks beside another is its twin by number (walkers.ts): not by look.
        const look = w.beside
          ? lookBeside(lookFor(w.id - 1, undefined, winter, dress), w.id, winter, dress)
          : lookFor(w.id, undefined, winter, dress);
        const stand = STANDS[w.id % STANDS.length]; // by number, so every computer sees the same
        shown.set(id, [w, crowd.add(look, { position, yaw: at.yaw, speed: at.speed, stand })]);
      }
    }
  }

  return (dt: number) => {
    const time = now() / 1000;
    due -= dt;
    if (due <= 0) {
      due = 1;
      choose(time);
    }
    const about = movers?.(dt) ?? [];
    for (const [w, p] of shown.values()) {
      const at = walkerAt(w, time);
      const { x: px, y, z: pz } = p.position;
      // Only what is close, and on the same level: a car on the bridge above troubles nobody below.
      const close = about.filter((m) => Math.abs(m.x - px) < 40 && Math.abs(m.z - pz) < 40 && Math.abs(m.y - y) < 2.5);
      const [x, z] = giveWay(p.position, at, close, dt);
      if (Math.hypot(x - at.x, z - at.z) < 0.05) {
        p.yaw = at.yaw;
        p.speed = at.speed;
      } else {
        // Off the clock's path: the legs and the face go where the body goes.
        p.speed = Math.hypot(x - px, z - pz) / Math.max(dt, 1e-3);
        if (p.speed > 0.2) p.yaw = Math.atan2(x - px, z - pz);
      }
      p.position.set(x, height(x, z), z);
      p.onPhone = w.phone && p.speed === 0;
    }
  };
}
