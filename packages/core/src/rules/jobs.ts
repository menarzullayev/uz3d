/**
 * Driving jobs, taxi and delivery: an order, the drive to the pick-up, the way to the drop-off and pay.
 * Mirrors game.job_order. Everything is judged from the positions the server has accepted; nothing the client says
 * about the ride counts.
 */

import type { Reward } from './reward.ts';
import { type Graph, wayBetween } from './roads.ts';

export type JobKind = 'taxi' | 'delivery';
export const JOB = {
  /** How close to the point counts as there, metres. */
  reach: 12,
  /** The pick-up is this far from the car, metres. */
  pickupNear: 80,
  pickupFar: 600,
  /** Length of a ride by road, metres. */
  rideShort: 600,
  rideLong: 6000,
  /** m/s: slower than this is standing still; faster than `fast` frightens a passenger and shakes cargo. */
  stopped: 1,
  fast: 22,
  /** m/s: faster than this was not driven. A stalled connection may catch up this many seconds at once. */
  impossible: 45,
  burstSeconds: 3,
  /** A change of speed harsher than this throws things about, m/s2. One jolt counts once in `joltMs`. */
  harsh: 7,
  joltMs: 2000,
  /** Standing this long at the point is stopping there, ms. */
  standMs: 1000,
  offerSeconds: 30,
} as const;
/** Soums. */
export const TARIFF: Record<JobKind, { base: number; perKm: number; minimum: number }> = {
  taxi: { base: 6000, perKm: 3000, minimum: 12_000 },
  delivery: { base: 5000, perKm: 2500, minimum: 10_000 },
};
/** Fragile cargo pays this much more, and every harsh moment costs this much of its condition, percent. */
export const FRAGILE = { share: 0.4, pay: 1.5, harsh: 25, harshNormal: 5, fastPerSecond: 2 } as const;

export type JobState = 'offered' | 'accepted' | 'picked_up' | 'done' | 'failed' | 'cancelled';
export type JobFailure = 'expired' | 'too-late' | 'too-fast' | 'broken';
export interface Car {
  x: number;
  z: number;
  /** m/s, negative backwards. */
  speed: number;
  /** ms, when this position was accepted (the server's Body.moved). Only differences matter. */
  moved: number;
  /** Radians; forward is (sin yaw, cos yaw). */
  yaw: number;
}
/** Where a car was last seen, and how far it may still jump from there, metres. */
export interface Sighting {
  x: number;
  z: number;
  at: number;
  room: number;
}
export const sighting = (car: { x: number; z: number }, now: number): Sighting => ({
  x: car.x,
  z: car.z,
  at: now,
  room: JOB.impossible * JOB.burstSeconds,
});
/**
 * False when the car got here faster than anything drives. The server's own position check allows a jump of
 * 150 m after a pause, so the rules keep their own account: room to move fills with time and never piles up.
 */
export function driven(seen: Sighting, car: { x: number; z: number }, now: number) {
  const refill = (Math.max(0, now - seen.at) / 1000) * JOB.impossible;
  const room =
    Math.min(JOB.impossible * JOB.burstSeconds, seen.room + refill) - Math.hypot(car.x - seen.x, car.z - seen.z);
  Object.assign(seen, { x: car.x, z: car.z, at: now, room });
  return room >= 0;
}
export interface Job {
  /** game.job_order.id, a uuid. */
  id: string;
  kind: JobKind;
  state: JobState;
  pickup: [number, number];
  dropoff: [number, number];
  /** Length of the ride by road, measured here. */
  routeM: number;
  fare: number;
  fragile: boolean;
  /** Cargo only, percent: pay shrinks with it. */
  condition: number;
  /** ms: when the present stage runs out. */
  deadline: number;
  pickedAt: number;
  seen: Sighting;
  /** Where the car was, four times a second of accepted movement, the last two and a half seconds. */
  trail: { x: number; z: number; at: number }[];
  joltAt: number;
  /** When the car came to stand at the point, 0 while it has not. */
  stillSince: number;
  fastSeconds: number;
  harshMoments: number;
  /** Set when done: what was paid, with the tip in it. */
  earned?: number;
  rating?: number;
  tip?: number;
  why?: JobFailure;
}

const round500 = (soums: number) => Math.round(soums / 500) * 500;
export const fareFor = (kind: JobKind, metres: number) => {
  const t = TARIFF[kind];
  return Math.max(t.minimum, round500(t.base + (t.perKm * metres) / 1000));
};
export const tipFor = (fare: number, rating: number) => round500(fare * (rating === 5 ? 0.2 : rating === 4 ? 0.1 : 0));
export const jobLive = (job: Job) => ['offered', 'accepted', 'picked_up'].includes(job.state);

const between = (a: { x: number; z: number }, [x, z]: [number, number]) => Math.hypot(a.x - x, a.z - z);
/** True after standing at the point for a moment: a single odd reading of the speed does not count as a stop. */
function arrived(job: Job, car: Car, point: [number, number], now: number) {
  if (Math.abs(car.speed) >= JOB.stopped || between(car, point) > JOB.reach) {
    job.stillSince = 0;
    return false;
  }
  job.stillSince ||= now;
  return now - job.stillSince >= JOB.standMs;
}

/** An order somewhere near, or nothing when the streets around offer no fitting way. */
export function offerJob(
  kind: JobKind,
  id: string,
  car: { x: number; z: number },
  g: Graph,
  random: () => number,
  now: number,
): Job | undefined {
  const ring = (x: number, z: number, near: number, far: number) =>
    g.main.filter((i) => {
      const d = Math.hypot(g.x[i] - x, g.z[i] - z);
      return d >= near && d <= far;
    });
  const pick = (list: number[]) => list[Math.floor(random() * list.length)];
  const starts = ring(car.x, car.z, JOB.pickupNear, JOB.pickupFar);
  for (let attempt = 0; attempt < 12 && starts.length; attempt++) {
    const from = pick(starts);
    const ends = ring(g.x[from], g.z[from], JOB.rideShort * 0.6, JOB.rideLong);
    if (!ends.length) continue;
    const to = pick(ends);
    const way = wayBetween(g, from, to);
    if (!way || way.metres < JOB.rideShort || way.metres > JOB.rideLong) continue;
    const fragile = kind === 'delivery' && random() < FRAGILE.share;
    return {
      id,
      kind,
      state: 'offered',
      pickup: [g.x[from], g.z[from]],
      dropoff: [g.x[to], g.z[to]],
      routeM: Math.round(way.metres),
      fare: round500(fareFor(kind, way.metres) * (fragile ? FRAGILE.pay : 1)),
      fragile,
      condition: 100,
      deadline: now + JOB.offerSeconds * 1000,
      pickedAt: 0,
      seen: sighting(car, now),
      trail: [],
      joltAt: Number.NEGATIVE_INFINITY,
      stillSince: 0,
      fastSeconds: 0,
      harshMoments: 0,
    };
  }
  return undefined;
}

export function acceptJob(job: Job, car: Car, now: number): boolean {
  if (job.state !== 'offered' || now >= job.deadline) return false;
  job.state = 'accepted';
  job.seen = sighting(car, now);
  // A minute to get going and the straight distance at 14 km/h: generous, streets are never straight.
  job.deadline = now + 60_000 + (between(car, job.pickup) / 4) * 1000;
  return true;
}

export function cancelJob(job: Job): boolean {
  if (!jobLive(job)) return false;
  job.state = 'cancelled';
  return true;
}

function ratingOf(job: Job, now: number) {
  const seconds = (now - job.pickedAt) / 1000;
  const expected = job.routeM / 8 + 30; // 29 km/h through town and a margin
  let stars = 5;
  if (seconds > expected) stars--;
  if (seconds > expected * 1.5) stars--;
  if (job.fastSeconds > 5) stars--;
  if (job.fastSeconds > 20) stars--;
  stars -= Math.min(2, Math.floor(job.harshMoments / 2));
  return Math.max(1, stars);
}

/**
 * Judges the driving from the accepted positions and their own times, so a stalled connection that catches up is seen
 * as the steady drive it was. The last second is compared with the one before, four times a second.
 */
function watch(job: Job, car: Car) {
  const trail = job.trail;
  const newest = trail.at(-1);
  if (newest && car.moved - newest.at < 250) return false;
  const here = { x: car.x, z: car.z, at: car.moved };
  trail.push(here);
  while (trail.length > 2 && here.at - trail[1].at >= 2250) trail.shift();
  const back = (from: { at: number }) => trail.findLast((p) => from.at - p.at >= 1000);
  const mid = back(here);
  if (!mid) return false;
  const speedBetween = (p: typeof here, q: typeof here) => Math.hypot(q.x - p.x, q.z - p.z) / ((q.at - p.at) / 1000);
  const speed = speedBetween(mid, here);
  const fast = speed > JOB.fast && newest ? (here.at - newest.at) / 1000 : 0;
  job.fastSeconds += fast;
  const old = back(mid);
  const harsh =
    !!old &&
    here.at - job.joltAt >= JOB.joltMs &&
    Math.abs(speed - speedBetween(old, mid)) / ((here.at - mid.at) / 1000) > JOB.harsh;
  if (harsh) {
    job.joltAt = here.at;
    job.harshMoments++;
  }
  if (job.kind !== 'delivery') return false;
  const before = job.condition;
  const wear = job.fragile ? fast * FRAGILE.fastPerSecond : 0;
  job.condition = Math.max(0, job.condition - wear - (harsh ? (job.fragile ? FRAGILE.harsh : FRAGILE.harshNormal) : 0));
  return Math.round(job.condition) !== Math.round(before);
}

const fail = (job: Job, why: JobFailure) => {
  job.state = 'failed';
  job.why = why;
  return true;
};

function finish(job: Job, now: number) {
  job.state = 'done';
  if (job.kind === 'taxi') {
    job.rating = ratingOf(job, now);
    job.tip = tipFor(job.fare, job.rating);
    job.earned = job.fare + job.tip;
    return;
  }
  // A parcel pays for the state it arrives in; on time and nearly whole earns a bonus.
  const onTime = now - job.pickedAt <= (job.routeM / 7 + 45) * 1000;
  job.tip = onTime && job.condition >= 80 ? round500(job.fare * 0.15) : 0;
  job.earned = round500((job.fare * Math.round(job.condition)) / 100) + job.tip;
}

/** Call often with the accepted position. True when the client has news to hear. */
export function stepJob(job: Job, car: Car, now: number): boolean {
  if (job.state === 'offered') {
    if (now < job.deadline) return false;
    job.why = 'expired';
    job.state = 'cancelled';
    return true;
  }
  if (!jobLive(job)) return false;
  if (!driven(job.seen, car, now)) return fail(job, 'too-fast');
  if (job.state === 'accepted') {
    if (now >= job.deadline) return fail(job, 'too-late');
    if (!arrived(job, car, job.pickup, now)) return false;
    job.state = 'picked_up';
    job.pickedAt = now;
    job.deadline = now + 90_000 + (job.routeM / 4) * 1000;
    job.stillSince = 0;
    return true;
  }
  const shaken = watch(job, car);
  if (job.condition === 0) return fail(job, 'broken');
  if (now >= job.deadline) return fail(job, 'too-late');
  if (!arrived(job, car, job.dropoff, now)) return shaken;
  if (now - job.pickedAt < (job.routeM / JOB.impossible) * 1000) return fail(job, 'too-fast');
  finish(job, now);
  return true;
}

/** What a finished job pays. Only a finished one: anything else is a bug. */
export function jobReward(job: Job, player: string): Reward {
  if (job.state !== 'done') throw new Error(`${job.kind} ${job.id} is not done`);
  return {
    key: `${job.kind}:${job.id}`,
    player,
    reason: job.kind,
    ref: job.id,
    money: job.earned!,
    xp: { code: job.kind, amount: 20 + Math.round(job.routeM / 50), dailyCap: 3000 },
  };
}
