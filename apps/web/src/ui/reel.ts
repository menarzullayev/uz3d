// The last seconds of driving, kept as the cars' states twenty times a second: what the clip is made of, and where its
// cameras stand. Nothing here draws; `clip.ts` does.
import { type CarState, isMine, type Mine } from '../vehicles/cars.ts';
import type { Street } from './roads.ts';
import { roadAt } from './street.ts';

/** Milliseconds kept, and between two samples. */
export const LONG = 15_000;
const EVERY = 50;
/** A clip of less than this is not worth the wait, milliseconds. */
export const SHORT = 3000;
/** Above this, metres a second, the car is on its way; a clip does not end in a slower tail (10 km/h). */
const MOVING = 10 / 3.6;

/** A video can be written here: without both there is no clip to offer. */
export const canRecord = (): boolean =>
  typeof MediaRecorder === 'function' &&
  typeof HTMLCanvasElement === 'function' &&
  'captureStream' in HTMLCanvasElement.prototype;

export interface Moment {
  t: number;
  states: CarState[];
}

const speedOf = (m: Moment): number => Math.abs(m.states.find(isMine)?.pose.speed ?? 0);

export function createReel() {
  let moments: Moment[] = [];
  // milliseconds rolled, and seconds the car has stood
  let t = 0;
  let stood = 0;
  return {
    /**
     * Each frame while one drives, dt in seconds; `states` is asked only when a sample is due. Waiting is left out: a
     * second of standing is kept, then nothing until the car is off again.
     */
    roll(dt: number, speed: number, states: () => CarState[]): void {
      // creeping in a jam is driving too: left out, the car would jump ahead in the clip
      stood = Math.abs(speed) > 0.2 ? 0 : stood + dt;
      if (stood > 1) return;
      t += dt * 1000;
      const last = moments.at(-1);
      if (last && t - last.t < EVERY) return;
      moments.push({ t, states: states() });
      while (moments[0]!.t < t - LONG) moments.shift();
    },
    /** What was kept is no longer one drive: the car was changed, left or put elsewhere. */
    cut(): void {
      moments = [];
    },
    /**
     * The last seconds as they are now, up to a second after the car was last on its way: a crash is in, the standing
     * after it is not. Later driving does not change them.
     */
    take(): Moment[] {
      let end = moments.length;
      while (end && speedOf(moments[end - 1]!) <= MOVING) end--;
      if (!end) return [];
      const last = moments[end - 1]!.t + 1000;
      return moments.filter((m) => m.t <= last);
    },
  };
}

export const span = (moments: readonly Moment[]): number => (moments.length ? moments.at(-1)!.t - moments[0]!.t : 0);

/** The driver goes on: the clip is shown when the car stands, after a crash, or at a race's end. */
export const mayShow = (speed: number, hurtThen: number, hurtNow: number, finished: boolean): boolean =>
  Math.abs(speed) <= 5 / 3.6 || hurtNow > hurtThen || finished;

const mix = (a: number, b: number, f: number) => a + (b - a) * f;
const all = (a: readonly number[], b: readonly number[], f: number) => a.map((v, i) => mix(v, b[i]!, f));
/** The shorter way round. */
const turn = (a: number, b: number, f: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * f;

function mine(a: Mine, b: Mine, f: number): Mine {
  // q and -q are the same turn: the nearer of the two is gone to
  const sign = a.pose.q.reduce((sum, v, i) => sum + v * b.pose.q[i]!, 0) < 0 ? -1 : 1;
  const q = all(
    a.pose.q,
    b.pose.q.map((v) => v * sign),
    f,
  );
  const length = Math.hypot(...q) || 1;
  return {
    me: true,
    flags: b.flags,
    pose: {
      ...b.pose,
      p: all(a.pose.p, b.pose.p, f) as [number, number, number],
      q: q.map((v) => v / length) as [number, number, number, number],
      speed: mix(a.pose.speed, b.pose.speed, f),
      steer: mix(a.pose.steer, b.pose.steer, f),
      spin: mix(a.pose.spin, b.pose.spin, f),
      susp: all(a.pose.susp, b.pose.susp, f),
    },
  };
}

/** The cars `ms` after the first moment, moved smoothly between the two samples around it. */
export function at(moments: readonly Moment[], ms: number): CarState[] {
  const when = moments[0]!.t + ms;
  let i = 0;
  while (i < moments.length - 2 && moments[i + 1]!.t <= when) i++;
  const [a, b] = [moments[i]!, moments[i + 1] ?? moments[i]!];
  const f = b.t > a.t ? Math.min(1, Math.max(0, (when - a.t) / (b.t - a.t))) : 1;
  const before = new Map(a.states.map((s) => [isMine(s) ? 'me' : s.id, s]));
  return b.states.map((s) => {
    const was = before.get(isMine(s) ? 'me' : s.id);
    if (!was) return s;
    if (isMine(s)) return mine(was as Mine, s, f);
    const o = was as typeof s;
    return {
      ...s,
      x: mix(o.x, s.x, f),
      y: mix(o.y, s.y, f),
      z: mix(o.z, s.z, f),
      yaw: turn(o.yaw, s.yaw, f),
      speed: mix(o.speed, s.speed, f),
    };
  });
}

type Point = [number, number, number];
/** Each camera: where it stands and where it looks, as metres to the car's left, above it and ahead of it. */
const SHOTS: ([eye: Point, aim: Point] | 'street')[] = [
  // from the side
  [
    [6.5, 1.4, 0],
    [0, 0.7, 0],
  ],
  // low, from ahead
  [
    [-2.6, 0.4, 6],
    [0, 0.6, 0],
  ],
  // from the middle of the road ahead, backing away from the car (`createStreetCamera`)
  'street',
  // beside the front wheel
  [
    [1.9, 0.45, -0.6],
    [0.7, 0.5, 4],
  ],
];

const yawOf = (q: readonly number[]) =>
  Math.atan2(2 * (q[0]! * q[2]! + q[3]! * q[1]!), 1 - 2 * (q[0]! ** 2 + q[1]! ** 2));

/** Metres the street camera keeps ahead of the car, and above its middle. */
const AHEAD = 12;
const HIGH = 2.4;

/** The place AHEAD metres on along the way the car is going to drive, from `ms` into the clip. */
function onward(moments: readonly Moment[], ms: number, { p, q }: { p: Point; q: readonly number[] }) {
  let [x, z] = [p[0], p[2]];
  // where the kept drive ends the camera goes on straight
  let [dx, dz] = [Math.sin(yawOf(q)), Math.cos(yawOf(q))];
  let left = AHEAD;
  for (const m of moments) {
    if (m.t <= moments[0]!.t + ms) continue;
    const next = m.states.find(isMine)?.pose.p;
    if (!next) continue;
    const step = Math.hypot(next[0] - x, next[2] - z);
    if (step > 0.01) [dx, dz] = [(next[0] - x) / step, (next[2] - z) / step];
    if (step >= left) break;
    left -= step;
    [x, z] = [next[0], next[2]];
  }
  return [x + dx * left, z + dz * left] as const;
}

/** The point of a road's middle line nearest to (x, z). */
function middle(p: readonly number[], x: number, z: number) {
  let near = Infinity;
  let found = [x, z] as const;
  for (let i = 2; i < p.length; i += 2) {
    const [ax, az, dx, dz] = [p[i - 2]!, p[i - 1]!, p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const off = Math.hypot(x - ax - t * dx, z - az - t * dz);
    if (off < near) [near, found] = [off, [ax + t * dx, az + t * dz] as const];
  }
  return found;
}

/**
 * Where the street camera stands in each frame: ahead of the car, in the middle of the road it will be on, where no
 * tree is. Off the roads, or without their lines, on the car's own way.
 */
export function createStreetCamera(moments: readonly Moment[], roads: () => Iterable<Street>) {
  // how far the middle is from the car's way; it is gone to softly, or the camera would jump where roads meet
  let off: [number, number] | undefined;
  return (ms: number, car: { p: Point; q: readonly number[] }, dt: number): Point => {
    const [x, z] = onward(moments, ms, car);
    const road = roadAt(roads(), x, z, yawOf(car.q));
    const [mx, mz] = road ? middle(road.p, x, z) : [x, z];
    const k = off ? 1 - Math.exp(-dt * 4) : 1;
    off ??= [0, 0];
    off = [mix(off[0], mx - x, k), mix(off[1], mz - z, k)];
    return [x + off[0], car.p[1] + HIGH, z + off[1]];
  };
}

/**
 * The camera of a clip `part` of the way through (0 to 1) for a car at `p` turned by `q`, in a picture of this shape;
 * `street` says where the one on the road stands.
 * shortcut: the others do not look for walls or trees, one may stand before them for a while; ask the physics when
 * that is seen.
 */
export function view(
  part: number,
  { p, q }: { p: Point; q: readonly number[] },
  aspect: number,
  street: () => Point,
): { eye: Point; aim: Point } {
  const yaw = yawOf(q);
  const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
  const place = ([left, up, ahead]: Point): Point => [
    p[0] + left * c + ahead * s,
    p[1] + up,
    p[2] - left * s + ahead * c,
  ];
  const shot = SHOTS[Math.min(SHOTS.length - 1, Math.floor(part * SHOTS.length))]!;
  if (shot === 'street') return { eye: street(), aim: place([0, 0.5, 0]) };
  const [eye, aim] = shot;
  // in a picture held upright the camera steps back, or the car does not fit
  const back = Math.max(1, 0.7 / aspect);
  return { eye: place(eye.map((v, i) => aim[i]! + (v - aim[i]!) * back) as Point), aim: place(aim) };
}
