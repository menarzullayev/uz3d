// Three interchangeable driving models. Metres, seconds, y up, the car looks along +z at yaw 0, positive steer = left.
import RAPIER from '@dimforge/rapier3d-deterministic-compat';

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
  kind: 'quti' | 'konus';
}
export interface Ramp {
  x: number;
  z: number;
  yaw: number;
  w: number;
  l: number;
  h: number;
}
/** Solid geometry that cars hit, metres. */
export interface Solid {
  position: Float32Array;
  index: Uint32Array;
}
export interface Level {
  world: {
    /** Closed building outlines: x, z, x, z ... */ outlines: number[][] /** x, z pairs */;
    trunks: number[];
    buildings?: { mesh: Solid }[];
  };
  start: { x: number; y?: number; z: number; yaw: number };
  ramp: Ramp;
  props: Prop[];
  traffic: Float32Array;
  trafficCount: number /** Half width, height and half length of every traffic car. */;
  trafficSize?: Float32Array;
}
export interface Physics {
  name: string;
  step(dt: number, i: Input): void;
  pose(): Pose;
  reset(): void;
  props: Prop[];
}

export const CAR = {
  mass: 1180,
  iz: 1750,
  a: 1.22,
  b: 1.4,
  track: 0.78,
  radius: 0.31,
  half: [0.86, 0.42, 2.15] as const,
  grip: 1.05,
  power: 78000,
  force: 5600,
  brake: 11500,
};
const { a, b, mass, iz } = CAR,
  G = 9.81,
  clamp = (v: number, l: number, h: number) => Math.min(h, Math.max(l, v));
const quat = (yaw: number, pitch: number, roll: number): Pose['q'] => {
  const [cy, sy, cp, sp, cr, sr] = [
    Math.cos(yaw / 2),
    Math.sin(yaw / 2),
    Math.cos(pitch / 2),
    Math.sin(pitch / 2),
    Math.cos(roll / 2),
    Math.sin(roll / 2),
  ];
  return [
    cy * sp * cr + sy * cp * sr,
    sy * cp * cr - cy * sp * sr,
    cy * cp * sr - sy * sp * cr,
    cy * cp * cr + sy * sp * sr,
  ];
};

const trafficHalf = (L: Level, k: number): [number, number, number] =>
  L.trafficSize ? [L.trafficSize[3 * k], L.trafficSize[3 * k + 1], L.trafficSize[3 * k + 2]] : [0.86, 1.5, 2.15];

/** Our own tyre model: forces in the car frame (forward, left) and the turning moment. Shared by "own" and "mixed". */
function tyres(vf: number, vl: number, r: number, d: number, i: Input, grip: number) {
  const reverse = i.brake > 0 && vf < 0.6 && i.gas === 0,
    push = reverse
      ? -i.brake * CAR.force * 0.55 * (vf > -9 ? 1 : 0)
      : i.gas * Math.min(CAR.force, CAR.power / Math.max(Math.abs(vf), 1)),
    stop = reverse ? 0 : i.brake * CAR.brake;
  const nf = (mass * G * b) / (a + b),
    nr = (mass * G * a) / (a + b),
    k = Math.max(Math.abs(vf), 1.2),
    sf = Math.atan2(vl + r * a, k) - d * Math.sign(vf || 1),
    sr = Math.atan2(vl - r * b, k),
    curve = (s: number) => Math.sin(1.45 * Math.atan(8.5 * s));
  const gr = grip * (i.hand ? 0.42 : 1),
    yf = -grip * nf * curve(sf),
    yr = -gr * nr * curve(sr),
    resist = 0.42 * vf * Math.abs(vf) + 160 * clamp(vf, -1, 1);
  const hold = clamp(vf * mass * 8, -(stop + (i.hand ? 5200 : 0)), stop + (i.hand ? 5200 : 0)),
    x = clamp(push - hold, -grip * mass * G, grip * mass * G) - resist;
  return {
    x: x - yf * Math.sin(d) * 0.6,
    y: yf * Math.cos(d) + yr,
    m: a * yf * Math.cos(d) - b * yr,
    slip: Math.abs(sr) * Math.min(1, k / 5),
  };
}
const steerAngle = (cur: number, want: number, v: number, dt: number) => {
  const max = 0.58 / (1 + Math.abs(v) * 0.055),
    rate = (Math.abs(want) < Math.abs(cur) / max ? 3.4 : 2.1) * dt;
  return clamp(cur + clamp(want * max - cur, -rate, rate), -max, max);
};

class Edges {
  // building walls as segments in a 16 m grid
  g = new Map<number, number[]>();
  key = (x: number, z: number) => (Math.floor(x / 16) + 4096) * 8192 + Math.floor(z / 16) + 4096;
  constructor(rings: number[][]) {
    for (const r of rings)
      for (let i = 0, n = r.length / 2; i < n; i++) {
        const j = (i + 1) % n,
          s = [r[2 * i], r[2 * i + 1], r[2 * j], r[2 * j + 1]],
          L = Math.hypot(s[2] - s[0], s[3] - s[1]),
          seen = new Set<number>();
        for (let t = 0; t <= Math.ceil(L / 6); t++) {
          const f = t / Math.max(1, Math.ceil(L / 6));
          seen.add(this.key(s[0] + (s[2] - s[0]) * f, s[1] + (s[3] - s[1]) * f));
        }
        for (const k of seen) {
          if (!this.g.has(k)) this.g.set(k, []);
          this.g.get(k)!.push(...s);
        }
      }
  }
  near(x: number, z: number, f: (x0: number, z0: number, x1: number, z1: number) => void) {
    for (let i = -1; i < 2; i++)
      for (let j = -1; j < 2; j++) {
        const l = this.g.get(this.key(x + i * 16, z + j * 16));
        if (l) for (let k = 0; k < l.length; k += 4) f(l[k], l[k + 1], l[k + 2], l[k + 3]);
      }
  }
}
const rampHeight = (r: Ramp, x: number, z: number) => {
  const dx = x - r.x,
    dz = z - r.z,
    f = dx * Math.sin(r.yaw) + dz * Math.cos(r.yaw),
    s = dx * Math.cos(r.yaw) - dz * Math.sin(r.yaw);
  return Math.abs(s) < r.w / 2 + 0.3 && f > 0 && f < r.l ? (r.h * f) / r.l : 0;
};

/** 1. Everything written by us: flat-world collisions, simple jumps, props that fly off. */
export function ownPhysics(L: Level): Physics {
  const walls = new Edges(L.world.outlines),
    trees = new Map<number, number[]>(),
    props: (Prop & { v: number[]; w: number })[] = [],
    S = {
      x: 0,
      z: 0,
      y: 0,
      vy: 0,
      yaw: 0,
      vx: 0,
      vz: 0,
      r: 0,
      d: 0,
      pitch: 0,
      roll: 0,
      vp: 0,
      vr: 0,
      spin: 0,
      slip: 0,
      air: false,
    };
  for (let i = 0; i < L.world.trunks.length; i += 2) {
    const k = walls.key(L.world.trunks[i], L.world.trunks[i + 1]);
    if (!trees.has(k)) trees.set(k, []);
    trees.get(k)!.push(L.world.trunks[i], L.world.trunks[i + 1]);
  }
  const reset = () => {
    Object.assign(S, {
      x: L.start.x,
      z: L.start.z,
      yaw: L.start.yaw,
      y: 0,
      vy: 0,
      vx: 0,
      vz: 0,
      r: 0,
      d: 0,
      pitch: 0,
      roll: 0,
      vp: 0,
      vr: 0,
    });
    props.length = 0;
    props.push(
      ...L.props.map((p) => ({ ...p, p: [...p.p] as Prop['p'], q: [...p.q] as Prop['q'], v: [0, 0, 0], w: 0 })),
    );
  };
  reset();
  const bump = (px: number, pz: number, nx: number, nz: number, depth: number, vx = 0, vz = 0) => {
    S.x += nx * depth;
    S.z += nz * depth;
    const rx = px - S.x,
      rz = pz - S.z,
      ux = S.vx + S.r * rz - vx,
      uz = S.vz - S.r * rx - vz,
      vn = ux * nx + uz * nz;
    if (vn >= 0) return;
    const c = rz * nx - rx * nz,
      j = (-1.25 * vn) / (1 / mass + (c * c) / iz);
    S.vx += (nx * j) / mass;
    S.vz += (nz * j) / mass;
    S.r += (c * j) / iz;
    const tx = -nz,
      tz = nx,
      f = clamp(-(ux * tx + uz * tz) * mass * 0.3, -j * 0.25, j * 0.25);
    S.vx += (tx * f) / mass;
    S.vz += (tz * f) / mass;
  };
  return {
    name: "O'zimizniki",
    props,
    reset,
    step(dt, i) {
      const s = Math.sin(S.yaw),
        c = Math.cos(S.yaw);
      let vf = S.vx * s + S.vz * c,
        vl = S.vx * c - S.vz * s;
      S.d = steerAngle(S.d, i.steer, vf, dt);
      if (!S.air) {
        const f = tyres(vf, vl, S.r, S.d, i, CAR.grip),
          ax = f.x / mass,
          ay = f.y / mass;
        vf += ax * dt;
        vl += ay * dt;
        S.r += (f.m / iz) * dt;
        S.slip = f.slip;
        if (Math.abs(vf) < 1.5) {
          const k = 1 - Math.exp(-dt * 12);
          vl -= vl * k;
          S.r += ((vf * Math.tan(S.d)) / (a + b) - S.r) * k;
        }
        S.vp += ((ax * -0.012 - S.pitch) * 95 - S.vp * 11) * dt;
        S.vr += ((ay * 0.011 - S.roll) * 95 - S.vr * 11) * dt;
        S.vx = vf * s + vl * c;
        S.vz = vf * c - vl * s;
      }
      S.pitch += S.vp * dt;
      S.roll += S.vr * dt;
      S.yaw += S.r * dt;
      S.x += S.vx * dt;
      S.z += S.vz * dt;
      S.spin += (vf / CAR.radius) * dt;
      const h = rampHeight(L.ramp, S.x, S.z),
        slope = h > 0 ? (L.ramp.h / L.ramp.l) * (S.vx * Math.sin(L.ramp.yaw) + S.vz * Math.cos(L.ramp.yaw)) : 0;
      if (S.y > h + 0.03) {
        S.air = true;
        S.vy -= G * dt;
      } else {
        if (S.air && S.vy < -1) S.vp += S.vy * 0.12;
        S.air = false;
        S.y = h;
        S.vy = slope;
      }
      S.y = Math.max(h, S.y + S.vy * dt);
      for (const o of [-1.35, 0, 1.35]) {
        const px = S.x + Math.sin(S.yaw) * o,
          pz = S.z + Math.cos(S.yaw) * o,
          R = 0.88;
        walls.near(px, pz, (x0, z0, x1, z1) => {
          const dx = x1 - x0,
            dz = z1 - z0,
            t = clamp(((px - x0) * dx + (pz - z0) * dz) / (dx * dx + dz * dz || 1), 0, 1),
            nx = px - x0 - dx * t,
            nz = pz - z0 - dz * t,
            l = Math.hypot(nx, nz);
          if (l < R && l > 1e-6) bump(px, pz, nx / l, nz / l, R - l);
        });
        for (let i1 = -1; i1 < 2; i1++)
          for (let j = -1; j < 2; j++) {
            const l = trees.get(walls.key(px + i1 * 16, pz + j * 16));
            if (l)
              for (let k = 0; k < l.length; k += 2) {
                const nx = px - l[k],
                  nz = pz - l[k + 1],
                  q = Math.hypot(nx, nz);
                if (q < R + 0.18 && q > 1e-6) bump(px, pz, nx / q, nz / q, R + 0.18 - q);
              }
          }
        for (let k = 0; k < L.trafficCount; k++) {
          const m = k * 16,
            tx = L.traffic[m + 12],
            tz = L.traffic[m + 14];
          const [hw, , hl] = trafficHalf(L, k),
            reach = hl + 2;
          if (Math.abs(tx - px) > reach || Math.abs(tz - pz) > reach) continue;
          const n = Math.max(1, Math.ceil((hl - hw) / hw));
          for (let c = 0; c <= n; c++) {
            const e = ((c / n) * 2 - 1) * (hl - hw),
              nx = px - tx - L.traffic[m + 8] * e,
              nz = pz - tz - L.traffic[m + 10] * e,
              q = Math.hypot(nx, nz),
              lim = R + hw;
            if (q < lim && q > 1e-6) bump(px, pz, nx / q, nz / q, lim - q);
          }
        }
        for (const p of props) {
          const nx = p.p[0] - px,
            nz = p.p[2] - pz,
            q = Math.hypot(nx, nz),
            lim = R + p.size[0];
          if (q < lim && p.p[1] < 1.6 && q > 1e-6) {
            const v = Math.hypot(S.vx, S.vz);
            p.v = [S.vx * 1.1 + (nx / q) * 1.5, 1 + v * 0.16, S.vz * 1.1 + (nz / q) * 1.5];
            p.w = v * 0.6;
            p.p[0] += (nx / q) * (lim - q);
            p.p[2] += (nz / q) * (lim - q);
            S.vx *= 0.985;
            S.vz *= 0.985;
          }
        }
      }
      for (const p of props)
        if (p.v[0] || p.v[1] || p.v[2] || p.p[1] > p.size[1] + 0.01) {
          p.v[1] -= G * dt;
          for (let k = 0; k < 3; k++) p.p[k] += p.v[k] * dt;
          if (p.p[1] < p.size[1]) {
            p.p[1] = p.size[1];
            p.v = [p.v[0] * 0.9, Math.abs(p.v[1]) > 1 ? -p.v[1] * 0.3 : 0, p.v[2] * 0.9];
            p.w *= 0.9;
            if (Math.hypot(p.v[0], p.v[2]) < 0.1) p.v = [0, 0, 0];
          }
          const h2 = (p.w * dt) / 2;
          p.q = [p.q[0] + h2 * p.q[3], p.q[1] + h2 * 0.6 * p.q[3], p.q[2], p.q[3] - h2 * p.q[0]];
          const n = Math.hypot(...p.q);
          p.q = p.q.map((v) => v / n) as Prop['q'];
        }
    },
    pose() {
      const ramp =
        rampHeight(L.ramp, S.x, S.z) > 0 && !S.air ? -Math.atan(L.ramp.h / L.ramp.l) * Math.cos(S.yaw - L.ramp.yaw) : 0;
      return {
        p: [S.x, S.y + 0.62, S.z],
        q: quat(S.yaw, S.pitch + ramp, S.roll),
        speed: S.vx * Math.sin(S.yaw) + S.vz * Math.cos(S.yaw),
        steer: S.d,
        spin: S.spin,
        susp: [0, 0, 0, 0],
        slip: S.slip,
      };
    },
  };
}

/** 2. Rapier does everything (mixed = false), or Rapier with our tyre model (mixed = true). */
export async function rapierPhysics(L: Level, mixed: boolean): Promise<Physics> {
  await RAPIER.init();
  const w = new RAPIER.World({ x: 0, y: -G, z: 0 }),
    fixed = w.createRigidBody(RAPIER.RigidBodyDesc.fixed()),
    props: Prop[] = [],
    bodies: RAPIER.RigidBody[] = [];
  w.createCollider(RAPIER.ColliderDesc.cuboid(4000, 1, 4000).setTranslation(0, -1, 0).setFriction(0.9), fixed);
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
  const body = w.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setCcdEnabled(true).setAngularDamping(0.25),
  );
  w.createCollider(
    RAPIER.ColliderDesc.cuboid(CAR.half[0], CAR.half[1], CAR.half[2])
      .setTranslation(0, 0.12, 0)
      .setDensity(0)
      .setFriction(0.3)
      .setRestitution(0.1),
    body,
  );
  body.setAdditionalMassProperties(
    mass,
    { x: 0, y: -0.12, z: 0.05 },
    { x: 1500, y: iz, z: 420 },
    { x: 0, y: 0, z: 0, w: 1 },
    true,
  );
  const car = w.createVehicleController(body);
  car.indexUpAxis = 1;
  car.setIndexForwardAxis = 2;
  for (const [x, z] of [
    [CAR.track, a],
    [-CAR.track, a],
    [CAR.track, -b],
    [-CAR.track, -b],
  ])
    car.addWheel({ x, y: -0.05, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, 0.3, CAR.radius);
  for (let i = 0; i < 4; i++) {
    car.setWheelSuspensionStiffness(i, 34);
    car.setWheelSuspensionCompression(i, 3.4);
    car.setWheelSuspensionRelaxation(i, 4.4);
    car.setWheelMaxSuspensionTravel(i, 0.22);
    car.setWheelMaxSuspensionForce(i, 30000);
    car.setWheelFrictionSlip(i, mixed ? 0.0001 : 1.55);
    car.setWheelSideFrictionStiffness(i, mixed ? 0 : 0.95);
  }
  const on = new Uint8Array(cars.length);
  let d = 0,
    spin = 0,
    slip = 0;
  const local = () => {
    const r = body.rotation(),
      v = body.linvel(),
      f = { x: 2 * (r.x * r.z + r.w * r.y), y: 2 * (r.y * r.z - r.w * r.x), z: 1 - 2 * (r.x * r.x + r.y * r.y) },
      s = { x: 1 - 2 * (r.y * r.y + r.z * r.z), y: 2 * (r.x * r.y + r.w * r.z), z: 2 * (r.x * r.z - r.w * r.y) };
    return { f, s, vf: v.x * f.x + v.y * f.y + v.z * f.z, vl: v.x * s.x + v.y * s.y + v.z * s.z, r: body.angvel().y };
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
          .setDensity(p.kind === 'quti' ? 45 : 25)
          .setFriction(0.6)
          .setRestitution(0.15),
        o,
      );
      bodies.push(o);
      props.push({ ...p, p: [...p.p], q: [...p.q] });
    }
    const q = quat(L.start.yaw, 0, 0);
    body.setTranslation({ x: L.start.x, y: L.start.y ?? 0.7, z: L.start.z }, true);
    body.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    d = 0;
    around(L.start.x, L.start.z);
  };
  reset();
  return {
    name: mixed ? 'Aralash' : 'Rapier',
    props,
    reset,
    step(dt, i) {
      w.timestep = dt;
      const u = local();
      d = steerAngle(d, i.steer, u.vf, dt);
      const me = body.translation();
      around(me.x, me.z); // only traffic near the player takes part in physics
      for (let k = 0; k < cars.length; k++) {
        const m = k * 16,
          t = L.traffic,
          close = Math.abs(t[m + 12] - me.x) < 70 && Math.abs(t[m + 14] - me.z) < 70;
        if (!close) {
          if (on[k]) {
            cars[k].setEnabled(false);
            on[k] = 0;
          }
          continue;
        }
        const at = { x: t[m + 12], y: t[m + 13], z: t[m + 14] };
        if (!on[k]) {
          cars[k].setEnabled(true);
          cars[k].setTranslation(at, true);
          on[k] = 1;
        }
        cars[k].setNextKinematicTranslation(at);
        const yaw = Math.atan2(t[m + 8], t[m + 10]);
        cars[k].setNextKinematicRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
      }
      const reverse = i.brake > 0 && u.vf < 0.6 && i.gas === 0;
      let ground = 0;
      for (let k = 0; k < 4; k++) if (car.wheelIsInContact(k)) ground++;
      if (mixed) {
        if (ground > 1) {
          const f = tyres(u.vf, u.vl, u.r, d, i, CAR.grip),
            k = (dt * ground) / 4;
          let y = f.y,
            m = f.m;
          if (Math.abs(u.vf) < 1.5) {
            y = -u.vl * mass * 10;
            m = ((u.vf * Math.tan(d)) / (a + b) - u.r) * iz * 10;
          }
          body.applyImpulse(
            { x: (u.f.x * f.x + u.s.x * y) * k, y: (u.f.y * f.x + u.s.y * y) * k, z: (u.f.z * f.x + u.s.z * y) * k },
            true,
          );
          body.applyTorqueImpulse({ x: 0, y: m * k, z: 0 }, true);
          slip = f.slip;
        }
      } else {
        const F = reverse
            ? -i.brake * CAR.force * 0.55 * (u.vf > -9 ? 1 : 0)
            : i.gas * Math.min(CAR.force, CAR.power / Math.max(Math.abs(u.vf), 1)),
          drag = 0.42 * u.vf * Math.abs(u.vf) + 160 * clamp(u.vf, -1, 1);
        for (let k = 0; k < 4; k++) {
          car.setWheelEngineForce(k, k < 2 ? (F - drag) / 2 : 0);
          car.setWheelBrake(k, (reverse ? 0 : (i.brake * CAR.brake * dt) / 2) + (i.hand && k > 1 ? 45 : 0));
          car.setWheelSteering(k, k < 2 ? d : 0);
          car.setWheelFrictionSlip(k, k > 1 && i.hand ? 0.6 : 1.55);
        }
        slip = Math.min(1, Math.abs(u.vl) / 8);
      }
      car.updateVehicle(dt);
      w.step();
      spin += (u.vf / CAR.radius) * dt;
      bodies.forEach((o, k) => {
        const p = o.translation(),
          q = o.rotation();
        props[k].p = [p.x, p.y, p.z];
        props[k].q = [q.x, q.y, q.z, q.w];
      });
    },
    pose() {
      const p = body.translation(),
        q = body.rotation();
      return {
        p: [p.x, p.y, p.z],
        q: [q.x, q.y, q.z, q.w],
        speed: local().vf,
        steer: d,
        spin,
        susp: [0, 1, 2, 3].map((k) => (car.wheelSuspensionLength(k) ?? 0.3) - 0.3),
        slip,
      };
    },
  };
}
