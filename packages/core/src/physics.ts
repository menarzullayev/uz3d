// The driving model chosen in 0002.A17-mixed-physics: Rapier holds the body, the collisions and the suspension, the tyre
// and engine forces are our own. Metres, seconds, y up, the car looks along +z at yaw 0, positive steer = left.
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import {
  decks,
  inside,
  LIFT,
  type Mesh,
  type PhysicsTile,
  type Sunk,
  surface,
  terrain,
  yard,
} from './physics/terrain.ts';
import {
  aero,
  engine,
  lock,
  REST,
  rideFor,
  rideOf,
  rolling,
  SAG,
  STIFFNESS,
  VEHICLES,
  type VehicleKey,
  type VehicleSpec,
} from './physics/vehicles.ts';

export { rideOf };

import { TILE } from './tile.ts';

export type { PhysicsTile };

export interface Input {
  gas: number;
  brake: number;
  steer: number;
  hand: boolean;
}
export interface Pose {
  p: [number, number, number];
  q: [number, number, number, number];
  speed: number;
  steer: number;
  spin: number;
  susp: number[];
  slip: number;
  /** How crumpled the front, rear, left and right are, 0..1. */
  damage: [front: number, rear: number, left: number, right: number];
}
export interface Prop {
  size: [number, number, number];
  p: [number, number, number];
  q: [number, number, number, number];
  kind: 'box' | 'cone';
}
export interface Ramp {
  x: number;
  z: number;
  yaw: number;
  w: number;
  l: number;
  h: number;
}
export interface Level {
  world: {
    /** Closed building outlines: x, z, x, z ... */
    outlines: number[][];
    /** Tree trunks: x, z pairs. */
    trunks: number[];
  };
  /** The city comes tile by tile (`add`) on real ground. Without it the ground is flat at y = 0. */
  terrain?: boolean;
  start: { x: number; y?: number; z: number; yaw: number };
  ramp: Ramp;
  props: Prop[];
  traffic: Float32Array;
  trafficCount: number;
  /** Half width, height and half length of every traffic car; may change while driving. */
  trafficSize?: Float32Array;
  /** Which car is in every slot: when it changes, the box is put where the new one is. */
  trafficIds?: ArrayLike<number>;
  /** What every car says it drives, m/s: its box is never driven much faster than that. */
  trafficSpeeds?: ArrayLike<number>;
}
export interface Physics {
  step(dt: number, i: Input): void;
  pose(): Pose;
  reset(): void;
  /** Makes the car as new again. */
  repair(): void;
  /** Turns the player's car into another vehicle where it stands. False, and nothing changes, if that one does not fit. */
  use(key: VehicleKey): boolean;
  /** Height of the body origin above the road at standstill. */
  readonly ride: number;
  /** A level 0 tile of the city, with its north-west corner in metres: ground, decks, walls and trunks. */
  add(key: string, x: number, z: number, tile: PhysicsTile): void;
  remove(key: string): void;
  /** The ground for the wheels at a place; undefined while its tile is not there. */
  ground(x: number, z: number): { y: number; normal: [number, number, number] } | undefined;
  props: Prop[];
}

const G = 9.81,
  /** No car of the game drives faster, m/s: a move that would need more is a jump. */
  FASTEST = 60,
  /** A change of speed in one step that no tyre makes, m/s: what is over it dents the car, fully at `WRECK` more. */
  KNOCK = 1,
  WRECK = 12,
  /** Below this speed, m/s, a car with no key pressed brakes and stands. */
  HOLD = 2,
  clamp = (v: number, l: number, h: number) => Math.min(h, Math.max(l, v));
const quat = (yaw: number): Pose['q'] => [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];

/**
 * Collision groups (members, filter). Terrain and decks have their own: a car in a tunnel passes under the terrain, and
 * neither counts as being in the way of a longer vehicle.
 */
const TERRAIN = 0x0002ffff,
  DECK = 0x0004ffff,
  ALL = 0xffffffff,
  UNDER = 0x0001fffd,
  FIT = 0x0001fff9;

const trafficHalf = (L: Level, k: number): [number, number, number] =>
  L.trafficSize ? [L.trafficSize[3 * k], L.trafficSize[3 * k + 1], L.trafficSize[3 * k + 2]] : [0.86, 1.5, 2.15];

/** A vehicle of the table with everything that follows from it. */
function derive(spec: VehicleSpec) {
  const base = spec.axles[0] - spec.axles[1],
    a = (1 - spec.front) * base; // weight centre to the front axle
  return { spec, ...engine(spec), a, b: base - a, cg: spec.axles[0] - a, lock: lock(spec) };
}
type Vehicle = ReturnType<typeof derive>;

/** Our own tyre model: forces in the car frame (forward, left) and the turning moment. */
function tyres(v: Vehicle, vf: number, vl: number, r: number, d: number, i: Input) {
  const { mass, grip, top } = v.spec;
  const reverse = i.brake > 0 && vf < 0.6 && i.gas === 0,
    push = reverse
      ? -i.brake * v.force * 0.55 * (vf > -9 ? 1 : 0)
      : i.gas * Math.min(v.force, v.power / Math.max(Math.abs(vf), 1)) * (vf < top / 3.6 ? 1 : 0),
    stop = (reverse ? 0 : i.brake * v.spec.brake * mass) + (i.hand ? 4.4 * mass : 0);
  const nf = (mass * G * v.b) / (v.a + v.b),
    nr = (mass * G * v.a) / (v.a + v.b),
    k = Math.max(Math.abs(vf), 1.2),
    sf = Math.atan2(vl + r * v.a, k) - d * Math.sign(vf || 1),
    sr = Math.atan2(vl - r * v.b, k),
    curve = (s: number) => Math.sin(1.45 * Math.atan(8.5 * s));
  const yf = -grip * nf * curve(sf),
    yr = -grip * (i.hand ? 0.42 : 1) * nr * curve(sr),
    resist = aero(v.spec) * vf * Math.abs(vf) + rolling(v.spec) * clamp(vf, -1, 1);
  const x = clamp(push - clamp(vf * mass * 8, -stop, stop), -grip * mass * G, grip * mass * G) - resist;
  return {
    x,
    /** What the slipping front tyres take away from the forward force. */
    scrub: yf * Math.sin(d) * 0.6,
    y: yf * Math.cos(d) + yr,
    m: v.a * yf * Math.cos(d) - v.b * yr,
    slip: Math.abs(sr) * Math.min(1, k / 5),
  };
}
const steerAngle = (v: Vehicle, cur: number, want: number, speed: number, dt: number) => {
  const max = v.lock / (1 + Math.abs(speed) * 0.055),
    // heavy vehicles need more turns of the wheel
    rate = (Math.abs(want) < Math.abs(cur) / max ? 3.4 : 2.1) * clamp(2000 / v.spec.mass, 0.55, 1) * dt;
  return clamp(cur + clamp(want * max - cur, -rate, rate), -max, max);
};

/** A car seen from above: its middle, which way it looks, half its width and half its length. */
type Rect = [x: number, z: number, yaw: number, width: number, length: number];

/** Whether two cars stand in each other: they do unless they are apart along one of their four sides. */
function overlap(a: Rect, b: Rect) {
  return [a[2], a[2] + Math.PI / 2, b[2], b[2] + Math.PI / 2].every((side) => {
    const x = Math.sin(side),
      z = Math.cos(side);
    const reach = ([, , yaw, width, length]: Rect) =>
      length * Math.abs(x * Math.sin(yaw) + z * Math.cos(yaw)) +
      width * Math.abs(x * Math.cos(yaw) - z * Math.sin(yaw));
    return Math.abs((a[0] - b[0]) * x + (a[1] - b[1]) * z) < reach(a) + reach(b);
  });
}

/** The whole thing for one player: the city around them, the traffic near them and their own vehicle. */
export async function drivingPhysics(L: Level, model: VehicleKey = 'cobalt'): Promise<Physics> {
  await RAPIER.init();
  const w = new RAPIER.World({ x: 0, y: -G, z: 0 }),
    fixed = w.createRigidBody(RAPIER.RigidBodyDesc.fixed()),
    props: Prop[] = [],
    bodies: RAPIER.RigidBody[] = [];
  if (!L.terrain)
    w.createCollider(RAPIER.ColliderDesc.cuboid(40_000, 1, 40_000).setTranslation(0, -1, 0).setFriction(0.9), fixed);
  // The whole city is far too much for a phone (12 ms a step): only walls and trees around the player exist in physics.
  const CELL = 80,
    cells = new Map<string, Set<number>>(),
    /** Everything that stands, by number: where it is and how to build it. */
    things = new Map<number, { in: string[]; make: () => RAPIER.ColliderDesc }>(),
    live = new Map<number, RAPIER.Collider>(),
    key = (x: number, z: number) => `${x},${z}`,
    cell = (v: number) => Math.floor(v / CELL);
  let here = '',
    count = 0;
  const stand = (x0: number, x1: number, z0: number, z1: number, make: () => RAPIER.ColliderDesc) => {
    const id = count++,
      at: string[] = [];
    for (let x = cell(x0); x <= cell(x1); x++)
      for (let z = cell(z0); z <= cell(z1); z++) {
        const k = key(x, z),
          l = cells.get(k);
        if (l) l.add(id);
        else cells.set(k, new Set([id]));
        at.push(k);
      }
    things.set(id, { in: at, make });
    here = '';
    return id;
  };
  const fall = (id: number) => {
    for (const k of things.get(id)!.in) {
      const l = cells.get(k)!;
      l.delete(id);
      if (!l.size) cells.delete(k);
    }
    things.delete(id);
    here = '';
  };
  /** Walls of a closed outline from below `base` up to `top`. */
  const house = (r: number[], base: number, top: number) => {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < r.length; i += 2) {
      x0 = Math.min(x0, r[i]);
      x1 = Math.max(x1, r[i]);
      z0 = Math.min(z0, r[i + 1]);
      z1 = Math.max(z1, r[i + 1]);
    }
    return stand(x0, x1, z0, z1, () => {
      const n = r.length / 2,
        v = new Float32Array(n * 6),
        idx = new Uint32Array(n * 6);
      for (let i = 0; i < n; i++) {
        v.set([r[2 * i], base - 1, r[2 * i + 1], r[2 * i], top, r[2 * i + 1]], i * 6);
        const j = (i + 1) % n;
        idx.set([2 * i, 2 * j, 2 * j + 1, 2 * i, 2 * j + 1, 2 * i + 1], i * 6);
      }
      return RAPIER.ColliderDesc.trimesh(v, idx).setFriction(0.35);
    });
  };
  const trunk = (x: number, y: number, z: number, radius: number) =>
    stand(x, x, z, z, () => RAPIER.ColliderDesc.cylinder(1.5, radius).setTranslation(x, y + 1.5, z));
  for (const r of L.world.outlines) house(r, 0, 12);
  for (let i = 0; i < L.world.trunks.length; i += 2) trunk(L.world.trunks[i], 0, L.world.trunks[i + 1], 0.18);
  /** Keeps the 3 x 3 cells around the player: at least 80 m of solid city in every direction. */
  const around = (x: number, z: number) => {
    const cx = cell(x),
      cz = cell(z),
      k = key(cx, cz);
    if (k === here) return;
    here = k;
    const want = new Set<number>();
    for (let i = -1; i < 2; i++)
      for (let j = -1; j < 2; j++) for (const id of cells.get(key(cx + i, cz + j)) ?? []) want.add(id);
    for (const [id, c] of live)
      if (!want.has(id)) {
        w.removeCollider(c, false);
        live.delete(id);
      }
    for (const id of want) if (!live.has(id)) live.set(id, w.createCollider(things.get(id)!.make(), fixed));
  };
  interface Tile {
    key: string;
    x: number;
    z: number;
    heights: number[];
    sunk: Sunk[];
    colliders: RAPIER.Collider[];
    trunks: number[];
    buildings: string[];
  }
  /** By grid position, and the buildings by id: one stands whole in every tile it touches. */
  const tiles = new Map<string, Tile>(),
    houses = new Map<string, { id: number; tiles: number }>();
  const slot = (x: number, z: number) => key(Math.floor(x / TILE), Math.floor(z / TILE));
  const ground = (x: number, z: number) => {
    if (!L.terrain) return { y: 0, normal: [0, 1, 0] as [number, number, number] };
    const t = tiles.get(slot(x, z));
    if (!t) return undefined;
    const at = surface(t.heights, x - t.x, z - t.z);
    return { y: at.y + LIFT, normal: at.normal };
  };
  const solid = (m: Mesh, groups: number) =>
    w.createCollider(
      RAPIER.ColliderDesc.trimesh(new Float32Array(m.vertices), new Uint32Array(m.indices))
        .setFriction(0.9)
        .setCollisionGroups(groups),
      fixed,
    );
  /**
   * Invisible walls where the next tile is not there (yet): the car stops at them like at any wall. Without them the front
   * wheels would hang over nothing and the car would turn over.
   */
  const fences = new Map<string, RAPIER.Collider>();
  const SIDES = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const fence = (x: number, z: number) => {
    const [ix, iz] = [Math.floor(x / TILE), Math.floor(z / TILE)];
    for (const [ax, az] of [[0, 0], ...SIDES])
      for (const [sx, sz] of SIDES) {
        const [tx, tz] = [ix + ax, iz + az],
          name = `${tx},${tz},${sx},${sz}`,
          old = fences.get(name),
          open = !tiles.has(key(tx, tz)) || tiles.has(key(tx + sx, tz + sz));
        if (open && old) {
          w.removeCollider(old, false);
          fences.delete(name);
        } else if (!open && !old) {
          const half = TILE / 2,
            thick = 2;
          fences.set(
            name,
            w.createCollider(
              RAPIER.ColliderDesc.cuboid(sx ? thick : half, 1000, sz ? thick : half)
                .setTranslation(tx * TILE + half + sx * (half + thick), 0, tz * TILE + half + sz * (half + thick))
                .setFriction(0),
              fixed,
            ),
          );
        }
      }
  };
  const drop = (at: string) => {
    const t = tiles.get(at);
    if (!t) return;
    tiles.delete(at);
    fence(t.x, t.z);
    for (const c of t.colliders) w.removeCollider(c, false);
    t.trunks.forEach(fall);
    for (const id of t.buildings) {
      const h = houses.get(id)!;
      if (--h.tiles) continue;
      houses.delete(id);
      fall(h.id);
    }
  };
  const add = (name: string, x: number, z: number, t: PhysicsTile) => {
    const at = slot(x, z);
    drop(at);
    const { deck, sunk } = decks(x, z, t),
      colliders = [solid(terrain(x, z, t.heights), TERRAIN)];
    if (deck.indices.length) colliders.push(solid(deck, DECK));
    // The yard walls of the whole tile in one collider: nine tiles are held at once.
    const walls = yard(x, z, t);
    if (walls.indices.length)
      colliders.push(
        w.createCollider(
          RAPIER.ColliderDesc.trimesh(new Float32Array(walls.vertices), new Uint32Array(walls.indices)).setFriction(
            0.35,
          ),
          fixed,
        ),
      );
    for (const b of t.buildings) {
      const h = houses.get(b.id);
      if (h) h.tiles++;
      else {
        const r = b.outline.map((v, i) => v + (i % 2 ? z : x));
        houses.set(b.id, { id: house(r, b.base, b.base + Math.min(b.height, 12)), tiles: 1 });
      }
    }
    const trunks: number[] = [];
    for (let i = 0; i < t.posts.length; i += 3) {
      const [px, pz, radius] = [t.posts[i], t.posts[i + 1], t.posts[i + 2]];
      trunks.push(trunk(x + px, surface(t.heights, px, pz).y, z + pz, radius));
    }
    tiles.set(at, {
      key: name,
      x,
      z,
      heights: t.heights,
      sunk,
      colliders,
      trunks,
      buildings: t.buildings.map((b) => b.id),
    });
    fence(x, z);
  };
  {
    const { x, z, yaw, w: rw, l, h } = L.ramp,
      s = Math.sin(yaw),
      c = Math.cos(yaw),
      at = (f: number, k: number, y: number) => [x + s * f + c * k, y, z + c * f - s * k],
      v = [
        at(0, -rw / 2, 0),
        at(0, rw / 2, 0),
        at(l, -rw / 2, h),
        at(l, rw / 2, h),
        at(l, -rw / 2, 0),
        at(l, rw / 2, 0),
      ].flat();
    w.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(v))!.setFriction(0.9), fixed);
  }
  const cars = Array.from({ length: L.trafficCount }, (_, k) => {
    const [hw, h, hl] = trafficHalf(L, k);
    const o = w.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0).setEnabled(false),
    );
    w.createCollider(RAPIER.ColliderDesc.cuboid(hw, h / 2 - 0.15, hl).setTranslation(0, h / 2 + 0.15, 0), o);
    return o;
  });
  const make = (v: Vehicle) => {
    const { mass, wheel, track, axles } = v.spec,
      [long, wide, high] = v.spec.size,
      ride = rideFor(wheel),
      half = (high - wheel) / 2, // the body starts one wheel radius above the road
      body = w.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setCcdEnabled(true).setAngularDamping(0.25),
      );
    w.createCollider(
      RAPIER.ColliderDesc.cuboid(wide / 2, half, long / 2)
        .setTranslation(0, wheel + half - ride, 0)
        .setDensity(0)
        .setFriction(0.3)
        .setRestitution(0.1),
      body,
    );
    const inertia = (share: number, x: number, y: number) => (share * mass * (x * x + y * y)) / 12;
    body.setAdditionalMassProperties(
      mass,
      { x: 0, y: -0.12, z: v.cg },
      { x: inertia(0.65, long, high), y: inertia(0.8, long, wide), z: inertia(0.8, wide, high) },
      { x: 0, y: 0, z: 0, w: 1 },
      true,
    );
    const car = w.createVehicleController(body);
    car.indexUpAxis = 1;
    car.setIndexForwardAxis = 2;
    for (const z of axles)
      for (const x of [track / 2, -track / 2])
        car.addWheel({ x, y: -0.05, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, REST, wheel);
    for (let i = 0; i < 4; i++) {
      car.setWheelSuspensionStiffness(i, STIFFNESS);
      car.setWheelSuspensionCompression(i, 3.4);
      car.setWheelSuspensionRelaxation(i, 4.4);
      car.setWheelMaxSuspensionTravel(i, 0.22);
      car.setWheelMaxSuspensionForce(i, mass * G);
      // Rapier only holds the car up; grip comes from our tyre model.
      car.setWheelFrictionSlip(i, 0.0001);
      car.setWheelSideFrictionStiffness(i, 0);
    }
    return { v, body, car, ride, yawInertia: inertia(0.8, long, wide) };
  };
  let me = make(derive(VEHICLES[model]));
  /** Set while the car waits for the tile under it to know how high to stand. */
  let unplaced = false,
    below = false,
    /** Where a car with no key pressed stands. */
    spot: { x: number; z: number } | undefined,
    /** Where the car last pointed while it stood on its wheels. */
    heading = L.start.yaw;
  const on = new Uint8Array(cars.length),
    // Where every slot was last told to be and how long ago; how far it went in how long lately, the box's speed.
    told = new Float32Array(cars.length * 3),
    since = new Float32Array(cars.length),
    gone = new Float32Array(cars.length),
    took = new Float32Array(cars.length),
    whose = new Float64Array(cars.length);
  /** What stands where the hull of this vehicle would be, `dx`, `dz` metres from the player's place. */
  const inTheWay = (spec: VehicleSpec, ride: number, flags: RAPIER.QueryFilterFlags, dx = 0, dz = 0) => {
    const at = me.body.translation(),
      { size, wheel } = spec,
      half = (size[2] - wheel) / 2;
    return w.intersectionWithShape(
      { x: at.x + dx, y: at.y - ride + wheel + half + 0.02, z: at.z + dz },
      me.body.rotation(),
      new RAPIER.Cuboid(size[1] / 2, half, size[0] / 2),
      flags,
      FIT,
    );
  };
  /** Puts the car on the road, standing still; without `y`, the height of its origin, it stands on the ground. */
  const place = (x: number, z: number, yaw: number, y?: number) => {
    const q = quat(yaw),
      road = ground(x, z);
    heading = yaw;
    // The car has been put somewhere: every box is asked again whether it is on top of it.
    for (const [k, c] of cars.entries()) {
      c.setEnabled(false);
      on[k] = 0;
    }
    spot = undefined;
    unplaced = y === undefined && !road;
    y ??= (road?.y ?? 0) + me.ride + 0.02;
    me.body.setTranslation({ x, y, z }, true);
    me.body.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true);
    me.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    me.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  };
  let d = 0,
    spin = 0,
    slip = 0;
  const damage: Pose['damage'] = [0, 0, 0, 0];
  const local = () => {
    const r = me.body.rotation(),
      v = me.body.linvel(),
      f = { x: 2 * (r.x * r.z + r.w * r.y), y: 2 * (r.y * r.z - r.w * r.x), z: 1 - 2 * (r.x * r.x + r.y * r.y) },
      s = { x: 1 - 2 * (r.y * r.y + r.z * r.z), y: 2 * (r.x * r.y + r.w * r.z), z: 2 * (r.x * r.z - r.w * r.y) };
    return {
      f,
      s,
      vf: v.x * f.x + v.y * f.y + v.z * f.z,
      vl: v.x * s.x + v.y * s.y + v.z * s.z,
      r: me.body.angvel().y,
    };
  };
  const reset = () => {
    for (const o of bodies) w.removeRigidBody(o);
    bodies.length = props.length = 0;
    for (const p of L.props) {
      const o = w.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(...p.p)
          .setRotation({ x: p.q[0], y: p.q[1], z: p.q[2], w: p.q[3] }),
      );
      w.createCollider(
        RAPIER.ColliderDesc.cuboid(...p.size)
          .setDensity(p.kind === 'box' ? 45 : 25)
          .setFriction(0.6)
          .setRestitution(0.15),
        o,
      );
      bodies.push(o);
      props.push({ ...p, p: [...p.p], q: [...p.q] });
    }
    place(L.start.x, L.start.z, L.start.yaw, L.start.y);
    d = 0;
    around(L.start.x, L.start.z);
  };
  reset();
  return {
    props,
    reset,
    get ride() {
      return me.ride;
    },
    add,
    remove(name) {
      for (const [at, t] of tiles) if (t.key === name) drop(at);
    },
    ground,
    use(next) {
      const to = derive(VEHICLES[next]),
        at = me.body.translation(),
        q = me.body.rotation(),
        yaw = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)),
        road = at.y - me.ride;
      // A longer vehicle may not fit between what stands around: then nothing changes.
      const blocked = inTheWay(to.spec, me.ride, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC);
      if (blocked) return false;
      w.removeVehicleController(me.car);
      w.removeRigidBody(me.body);
      me = make(to);
      damage.fill(0); // another car
      below = false;
      place(at.x, at.z, yaw, road + me.ride + 0.02);
      d = 0;
      return true;
    },
    step(dt, i) {
      const from = me.body.translation(),
        road = ground(from.x, from.z);
      // Put down where no tile is yet: the car waits for it.
      if (!road) return;
      if (unplaced) {
        unplaced = false;
        me.body.setTranslation({ x: from.x, y: road.y + me.ride + 0.02, z: from.z }, true);
      }
      // In a tunnel or cutting the terrain above the road is passed through, by the body and by the wheels.
      let under = false;
      for (const t of tiles.values()) under ||= inside(t.sunk, from.x, from.y - me.ride, from.z, road.y);
      if (under !== below) {
        below = under;
        me.body.collider(0).setCollisionGroups(under ? UNDER : ALL);
      }
      // Off the edge of a sunk road, under the ground: back up.
      if (!under && from.y - me.ride < road.y - 4) place(from.x, from.z, heading);
      w.timestep = dt;
      const u = local(),
        { body, car, v } = me;
      d = steerAngle(v, d, i.steer, u.vf, dt);
      const at = body.translation();
      around(at.x, at.z); // only traffic near the player takes part in physics
      const [long, wide] = v.spec.size,
        mine: Rect = [at.x, at.z, Math.atan2(u.f.x, u.f.z), wide / 2, long / 2];
      /** Whether a box of traffic there would be in the player's car. */
      const onPlayer = (x: number, y: number, z: number, yaw: number, hw: number, h: number, hl: number) =>
        Math.abs(at.y - y) < h && overlap([x, z, yaw, hw, hl], mine);
      for (let k = 0; k < cars.length; k++) {
        const m = k * 16,
          t = L.traffic,
          close = Math.abs(t[m + 12] - at.x) < 70 && Math.abs(t[m + 14] - at.z) < 70;
        if (!close) {
          if (on[k]) {
            cars[k].setEnabled(false);
            on[k] = 0;
          }
          continue;
        }
        const x = t[m + 12],
          y = t[m + 13],
          z = t[m + 14],
          yaw = Math.atan2(t[m + 8], t[m + 10]),
          turn = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
        const [hw, h, hl] = trafficHalf(L, k),
          box = cars[k].collider(0),
          half = box.halfExtents()!;
        if (Math.abs(half.x - hw) + Math.abs(half.z - hl) > 0.01) {
          box.setHalfExtents({ x: hw, y: h / 2 - 0.15, z: hl });
          box.setTranslationWrtParent({ x: 0, y: h / 2 + 0.15, z: 0 });
        }
        const now = cars[k].translation(),
          id = L.trafficIds?.[k] ?? 0,
          told_ = k * 3,
          // The car's own speed and a little over, so that a box that fell behind comes up again.
          most = Math.min(FASTEST, Math.abs(L.trafficSpeeds?.[k] ?? FASTEST) * 1.3 + 1);
        since[k] += dt;
        const moved = Math.hypot(x - told[told_], y - told[told_ + 1], z - told[told_ + 2]);
        // A new car in the slot, or more to make up than it could drive in a slow frame (the server's correction, a
        // hitch): the box is put there, not driven through what lies between.
        if (!on[k] || whose[k] !== id || Math.hypot(x - now.x, y - now.y, z - now.z) > 0.15 + most / 15) {
          // Never onto the player: a car that turns up where this one stands is thin air until they are apart.
          whose[k] = id;
          told.set([x, y, z], told_);
          since[k] = gone[k] = took[k] = 0;
          const over = onPlayer(x, y, z, yaw, hw, h, hl);
          cars[k].setEnabled(!over);
          on[k] = +!over;
          if (over) continue;
          cars[k].setTranslation({ x, y, z }, true);
          cars[k].setRotation(turn, true);
          now.x = x;
          now.y = y;
          now.z = z;
        } else if (moved > 1e-3) {
          // The traffic is told once a frame and the steps are not in time with frames (a slow frame has many, a 144 Hz
          // screen one in some and none in others): one telling says little, several say the speed.
          gone[k] = gone[k] * 0.8 + moved;
          took[k] = took[k] * 0.8 + Math.min(since[k], 0.1);
          since[k] = 0;
          told.set([x, y, z], told_);
        }
        const left = Math.hypot(x - now.x, y - now.y, z - now.z),
          pace = took[k] > 0 ? Math.min(most, (gone[k] / took[k]) * 1.1) : 0;
        const share = left > 0 ? Math.min(1, (pace * dt) / left) : 0,
          next = {
            x: now.x + (x - now.x) * share,
            y: now.y + (y - now.y) * share,
            z: now.z + (z - now.z) * share,
          };
        // A box has no end of force: against a wall it would press the player into it, or through. So it turns to thin
        // air when it would push a car that has nowhere to go, and is solid again once they are apart. A car is pushed
        // the way the box travels, and away from the box: a wall on either side of those is nowhere to go.
        if (share > 0 && onPlayer(next.x, next.y, next.z, yaw, hw + 0.2, h, hl + 0.2)) {
          const far = 0.3 + pace * dt * 2,
            walled = (dx: number, dz: number) => {
              const d = far / (Math.hypot(dx, dz) || 1);
              return inTheWay(v.spec, me.ride, RAPIER.QueryFilterFlags.ONLY_FIXED, dx * d, dz * d);
            };
          if (walled(x - now.x, z - now.z) || walled(at.x - next.x, at.z - next.z)) {
            cars[k].setEnabled(false);
            on[k] = 0;
            continue;
          }
        }
        cars[k].setNextKinematicTranslation(next);
        cars[k].setNextKinematicRotation(turn);
      }
      let touching = 0;
      for (let k = 0; k < 4; k++) if (car.wheelIsInContact(k)) touching++;
      if (touching > 1) {
        heading = Math.atan2(u.f.x, u.f.z);
        const f = tyres(v, u.vf, u.vl, u.r, d, i),
          k = (dt * touching) / 4;
        let x = f.x - f.scrub,
          y = f.y,
          m = f.m;
        if (Math.abs(u.vf) < 1.5) {
          // Walking pace: the wheels roll without slipping, the rear axle does not move sideways.
          const turn = (u.vf * Math.tan(d)) / (v.a + v.b);
          x = f.x;
          y = (turn * v.b - u.vl) * v.spec.mass * 10;
          m = (turn - u.r) * me.yawInertia * 10;
        }
        // Nothing pressed and barely moving: the brakes hold by themselves, as in an automatic car, on a slope too.
        const speed = Math.hypot(u.vf, u.vl);
        if (i.gas === 0 && i.brake === 0 && speed < HOLD) {
          // Once still it keeps its spot: left alone, the solver lets it creep a centimetre a second down a slope.
          if (!spot || Math.hypot(at.x - spot.x, at.z - spot.z) > 0.5)
            spot = speed < 0.1 ? { x: at.x, z: at.z } : undefined;
          const dx = spot ? at.x - spot.x : 0,
            dz = spot ? at.z - spot.z : 0;
          // The hand brake is as strong as ever, a slide is stopped as hard as tyres stop one, and a car still turning
          // keeps the sideways speed its wheels give it.
          const most = i.hand ? 4.4 : 3,
            side = u.vl - ((u.vf * Math.tan(d)) / (v.a + v.b)) * v.b;
          x = v.spec.mass * (G * u.f.y - clamp(u.vf * 8 + (dx * u.f.x + dz * u.f.z) * 16, -most, most));
          y = v.spec.mass * (G * u.s.y - clamp(side * 10 + (dx * u.s.x + dz * u.s.z) * 25, -9, 9));
        } else spot = undefined;
        body.applyImpulse(
          { x: (u.f.x * x + u.s.x * y) * k, y: (u.f.y * x + u.s.y * y) * k, z: (u.f.z * x + u.s.z * y) * k },
          true,
        );
        body.applyTorqueImpulse({ x: 0, y: m * k, z: 0 }, true);
        slip = f.slip;
      }
      car.updateVehicle(dt, undefined, below ? UNDER : ALL);
      // After our own forces: what the step adds sideways or along is a wall, a tree or another car.
      const before = body.linvel(),
        [vx, vy, vz] = [before.x, before.y, before.z];
      w.step();
      const after = body.linvel(),
        // Coming down hard also takes speed away, by the friction of the belly on the road: that is not a crash.
        kick = Math.hypot(after.x - vx, after.z - vz) - KNOCK - 0.6 * Math.max(0, after.y - vy);
      // Nor is the unseen fence round a tile that has not come yet.
      let fenced = false;
      if (kick > 0) for (const f of fences.values()) w.contactPair(body.collider(0), f, () => (fenced = true));
      if (kick > 0 && !fenced) {
        const along = (after.x - vx) * u.f.x + (after.z - vz) * u.f.z,
          across = (after.x - vx) * u.s.x + (after.z - vz) * u.s.z,
          // thrown back means hit in front; thrown to the right (`s` points left) means hit on the left
          side = Math.abs(along) >= Math.abs(across) ? (along < 0 ? 0 : 1) : across < 0 ? 2 : 3;
        damage[side] = Math.min(1, damage[side] + kick / WRECK);
      }
      spin += (u.vf / v.spec.wheel) * dt;
      bodies.forEach((o, k) => {
        const p = o.translation(),
          q = o.rotation();
        props[k].p = [p.x, p.y, p.z];
        props[k].q = [q.x, q.y, q.z, q.w];
      });
    },
    repair: () => void damage.fill(0),
    pose() {
      const p = me.body.translation(),
        q = me.body.rotation();
      return {
        p: [p.x, p.y, p.z],
        q: [q.x, q.y, q.z, q.w],
        speed: local().vf,
        steer: d,
        spin,
        // Against the average sag, so the wheels are drawn on the road although the two axles carry different weights.
        susp: [0, 1, 2, 3].map((k) => (me.car.wheelSuspensionLength(k) ?? REST) - (REST - SAG)),
        slip,
        damage: [...damage],
      };
    },
  };
}
