// The driving model chosen in 0002.A17-mixed-physics: Rapier holds the body, the collisions and the suspension, the tyre
// and engine forces are our own. Metres, seconds, y up, the car looks along +z at yaw 0, positive steer = left.
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { aero, engine, lock, rolling, VEHICLES, type VehicleKey, type VehicleSpec } from './physics/vehicles.ts';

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
  start: { x: number; y?: number; z: number; yaw: number };
  ramp: Ramp;
  props: Prop[];
  traffic: Float32Array;
  trafficCount: number;
  /** Half width, height and half length of every traffic car. */
  trafficSize?: Float32Array;
}
export interface Physics {
  step(dt: number, i: Input): void;
  pose(): Pose;
  reset(): void;
  /** Turns the player's car into another vehicle where it stands. False, and nothing changes, if that one does not fit. */
  use(key: VehicleKey): boolean;
  /** Height of the body origin above the road at standstill. */
  readonly ride: number;
  props: Prop[];
}

const G = 9.81,
  REST = 0.3,
  STIFFNESS = 34,
  SAG = G / (4 * STIFFNESS),
  clamp = (v: number, l: number, h: number) => Math.min(h, Math.max(l, v));
const quat = (yaw: number): Pose['q'] => [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];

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

/** The whole thing for one player: the city around them, the traffic near them and their own vehicle. */
export async function drivingPhysics(L: Level, model: VehicleKey = 'cobalt'): Promise<Physics> {
  await RAPIER.init();
  const w = new RAPIER.World({ x: 0, y: -G, z: 0 }),
    fixed = w.createRigidBody(RAPIER.RigidBodyDesc.fixed()),
    props: Prop[] = [],
    bodies: RAPIER.RigidBody[] = [];
  w.createCollider(RAPIER.ColliderDesc.cuboid(40_000, 1, 40_000).setTranslation(0, -1, 0).setFriction(0.9), fixed);
  // The whole city is far too much for a phone (12 ms a step): only walls and trees around the player exist in physics.
  const CELL = 80,
    cells = new Map<string, number[]>(),
    live = new Map<number, RAPIER.Collider>(),
    W = L.world.outlines,
    T = L.world.trunks,
    key = (x: number, z: number) => `${x},${z}`,
    cell = (v: number) => Math.floor(v / CELL),
    put = (x: number, z: number, id: number) => {
      const k = key(x, z),
        l = cells.get(k);
      if (l) l.push(id);
      else cells.set(k, [id]);
    };
  let here = '';
  W.forEach((r, id) => {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < r.length; i += 2) {
      x0 = Math.min(x0, r[i]);
      x1 = Math.max(x1, r[i]);
      z0 = Math.min(z0, r[i + 1]);
      z1 = Math.max(z1, r[i + 1]);
    }
    for (let x = cell(x0); x <= cell(x1); x++) for (let z = cell(z0); z <= cell(z1); z++) put(x, z, id);
  });
  for (let i = 0; i < T.length; i += 2) put(cell(T[i]), cell(T[i + 1]), W.length + i / 2);
  const solid = (id: number) => {
    if (id >= W.length) {
      const i = (id - W.length) * 2;
      return w.createCollider(RAPIER.ColliderDesc.cylinder(1.5, 0.18).setTranslation(T[i], 1.5, T[i + 1]), fixed);
    }
    const r = W[id],
      n = r.length / 2,
      v = new Float32Array(n * 6),
      idx = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) {
      v.set([r[2 * i], -1, r[2 * i + 1], r[2 * i], 12, r[2 * i + 1]], i * 6);
      const j = (i + 1) % n;
      idx.set([2 * i, 2 * j, 2 * j + 1, 2 * i, 2 * j + 1, 2 * i + 1], i * 6);
    }
    return w.createCollider(RAPIER.ColliderDesc.trimesh(v, idx).setFriction(0.35), fixed);
  };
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
    for (const id of want) if (!live.has(id)) live.set(id, solid(id));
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
      ride = 0.05 + REST - SAG + wheel,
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
  /** Puts the car on the road, standing still; `y` is the height of its origin where the ground is not at zero. */
  const place = (x: number, z: number, yaw: number, y = me.ride + 0.02) => {
    const q = quat(yaw);
    me.body.setTranslation({ x, y, z }, true);
    me.body.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true);
    me.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    me.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  };
  const on = new Uint8Array(cars.length);
  let d = 0,
    spin = 0,
    slip = 0;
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
    use(next) {
      const to = derive(VEHICLES[next]),
        at = me.body.translation(),
        q = me.body.rotation(),
        yaw = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)),
        road = at.y - me.ride,
        { size, wheel } = to.spec,
        half = (size[2] - wheel) / 2;
      // A longer vehicle may not fit between what stands around: then nothing changes.
      const blocked = w.intersectionWithShape(
        { x: at.x, y: road + wheel + half + 0.02, z: at.z },
        q,
        new RAPIER.Cuboid(size[1] / 2, half, size[0] / 2),
        RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC,
      );
      if (blocked) return false;
      w.removeVehicleController(me.car);
      w.removeRigidBody(me.body);
      me = make(to);
      place(at.x, at.z, yaw, road + me.ride + 0.02);
      d = 0;
      return true;
    },
    step(dt, i) {
      w.timestep = dt;
      const u = local(),
        { body, car, v } = me;
      d = steerAngle(v, d, i.steer, u.vf, dt);
      const at = body.translation();
      around(at.x, at.z); // only traffic near the player takes part in physics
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
        const there = { x: t[m + 12], y: t[m + 13], z: t[m + 14] };
        if (!on[k]) {
          cars[k].setEnabled(true);
          cars[k].setTranslation(there, true);
          on[k] = 1;
        }
        cars[k].setNextKinematicTranslation(there);
        const yaw = Math.atan2(t[m + 8], t[m + 10]);
        cars[k].setNextKinematicRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
      }
      let ground = 0;
      for (let k = 0; k < 4; k++) if (car.wheelIsInContact(k)) ground++;
      if (ground > 1) {
        const f = tyres(v, u.vf, u.vl, u.r, d, i),
          k = (dt * ground) / 4;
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
        body.applyImpulse(
          { x: (u.f.x * x + u.s.x * y) * k, y: (u.f.y * x + u.s.y * y) * k, z: (u.f.z * x + u.s.z * y) * k },
          true,
        );
        body.applyTorqueImpulse({ x: 0, y: m * k, z: 0 }, true);
        slip = f.slip;
      }
      car.updateVehicle(dt);
      w.step();
      spin += (u.vf / v.spec.wheel) * dt;
      bodies.forEach((o, k) => {
        const p = o.translation(),
          q = o.rotation();
        props[k].p = [p.x, p.y, p.z];
        props[k].q = [q.x, q.y, q.z, q.w];
      });
    },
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
      };
    },
  };
}
