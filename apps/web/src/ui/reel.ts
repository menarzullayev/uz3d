// The last seconds of driving, kept as the cars' states twenty times a second: what the clip is made of, and where its
// cameras stand. Nothing here draws; `clip.ts` does.
import { type CarState, isMine, type Mine } from '../vehicles/cars.ts';

/** Milliseconds kept, and between two samples. */
export const LONG = 15_000;
const EVERY = 50;
/** A clip of less than this is not worth the wait, milliseconds. */
export const SHORT = 3000;

export interface Moment {
  t: number;
  states: CarState[];
}

export function createReel() {
  let moments: Moment[] = [];
  return {
    /** Each frame while one drives; `states` is asked only when a sample is due. */
    roll(t: number, states: () => CarState[]): void {
      const last = moments.at(-1);
      if (last && t - last.t < EVERY) return;
      moments.push({ t, states: states() });
      while (moments[0]!.t < t - LONG) moments.shift();
    },
    /** What was kept is no longer one drive: the car was changed, left or put elsewhere. */
    cut(): void {
      moments = [];
    },
    /** The last seconds as they are now; later driving does not change them. */
    take: (): Moment[] => [...moments],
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
const SHOTS: [eye: Point, aim: Point][] = [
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
  // from above and behind
  [
    [0, 9, -10],
    [0, 0, 4],
  ],
  // beside the front wheel
  [
    [1.9, 0.45, -0.6],
    [0.7, 0.5, 4],
  ],
];

/**
 * The camera of a clip `part` of the way through (0 to 1) for a car at `p` turned by `q`, in a picture of this shape.
 * shortcut: it does not look for walls or trees, one may stand before it for a while; ask the physics when that is seen.
 */
export function view(
  part: number,
  { p, q }: { p: Point; q: readonly number[] },
  aspect: number,
): { eye: Point; aim: Point } {
  const yaw = Math.atan2(2 * (q[0]! * q[2]! + q[3]! * q[1]!), 1 - 2 * (q[0]! ** 2 + q[1]! ** 2));
  const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
  const place = ([left, up, ahead]: Point): Point => [
    p[0] + left * c + ahead * s,
    p[1] + up,
    p[2] - left * s + ahead * c,
  ];
  const [eye, aim] = SHOTS[Math.min(SHOTS.length - 1, Math.floor(part * SHOTS.length))]!;
  // in a picture held upright a camera near the ground steps back, or the car does not fit
  const back = eye[1] > 5 ? 1 : Math.max(1, 0.7 / aspect);
  return { eye: place(eye.map((v, i) => aim[i]! + (v - aim[i]!) * back) as Point), aim: place(aim) };
}
