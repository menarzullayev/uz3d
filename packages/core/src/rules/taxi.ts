/**
 * The taxi job: an order, the drive to the passenger, the ride, a rating and pay. Mirrors game.job_order.
 * Everything is judged from the positions the server has accepted; nothing the client says about the ride counts.
 */

import type { Reward } from './reward.ts';
import { type Graph, wayBetween } from './roads.ts';

export const TAXI = {
  /** Soums. */
  base: 6000,
  perKm: 3000,
  minimum: 12_000,
  /** How close to the point counts as there, metres. */
  reach: 12,
  /** The passenger waits this far from the car, metres. */
  pickupNear: 80,
  pickupFar: 600,
  /** Length of a ride by road, metres. */
  rideShort: 600,
  rideLong: 6000,
  /** m/s: slower than this is standing still; faster than `fast` frightens the passenger. */
  stopped: 1,
  fast: 22,
  /** m/s: faster than this was not driven. A stalled connection may catch up this many seconds at once. */
  impossible: 45,
  burstSeconds: 3,
  /** A change of speed harsher than this throws the passenger about, m/s2. */
  harsh: 7,
  offerSeconds: 30,
} as const;

export type TaxiState = 'offered' | 'accepted' | 'picked_up' | 'done' | 'failed' | 'cancelled';
export type TaxiFailure = 'expired' | 'too-late' | 'too-fast';
export interface Car {
  x: number;
  z: number;
  /** m/s, negative backwards. */
  speed: number;
}
export interface TaxiJob {
  /** game.job_order.id, a uuid. */
  id: string;
  state: TaxiState;
  pickup: [number, number];
  dropoff: [number, number];
  /** Length of the ride by road, measured here. */
  routeM: number;
  fare: number;
  /** ms: when the present stage runs out. */
  deadline: number;
  pickedAt: number;
  /** Where the car was last seen, and how far it may still jump from there, metres. */
  seen: { x: number; z: number; at: number; room: number };
  /** The ride as it was seen, one sample a second. */
  sample: { x: number; z: number; at: number; speed: number };
  fastSeconds: number;
  harshMoments: number;
  rating?: number;
  tip?: number;
  why?: TaxiFailure;
}

const round500 = (soums: number) => Math.round(soums / 500) * 500;
export const fareFor = (metres: number) => Math.max(TAXI.minimum, round500(TAXI.base + (TAXI.perKm * metres) / 1000));
export const tipFor = (fare: number, rating: number) => round500(fare * (rating === 5 ? 0.2 : rating === 4 ? 0.1 : 0));
export const taxiLive = (job: TaxiJob) => ['offered', 'accepted', 'picked_up'].includes(job.state);

const between = (a: { x: number; z: number }, [x, z]: [number, number]) => Math.hypot(a.x - x, a.z - z);
const arrived = (car: Car, point: [number, number]) =>
  Math.abs(car.speed) < TAXI.stopped && between(car, point) <= TAXI.reach;

/** A passenger somewhere near, or nothing when the streets around offer no fitting ride. */
export function offerTaxi(
  id: string,
  car: { x: number; z: number },
  g: Graph,
  random: () => number,
  now: number,
): TaxiJob | undefined {
  const ring = (x: number, z: number, near: number, far: number) =>
    g.main.filter((i) => {
      const d = Math.hypot(g.x[i] - x, g.z[i] - z);
      return d >= near && d <= far;
    });
  const pick = (list: number[]) => list[Math.floor(random() * list.length)];
  const starts = ring(car.x, car.z, TAXI.pickupNear, TAXI.pickupFar);
  for (let attempt = 0; attempt < 12 && starts.length; attempt++) {
    const from = pick(starts);
    const ends = ring(g.x[from], g.z[from], TAXI.rideShort * 0.6, TAXI.rideLong);
    if (!ends.length) continue;
    const to = pick(ends);
    const way = wayBetween(g, from, to);
    if (!way || way.metres < TAXI.rideShort || way.metres > TAXI.rideLong) continue;
    return {
      id,
      state: 'offered',
      pickup: [g.x[from], g.z[from]],
      dropoff: [g.x[to], g.z[to]],
      routeM: Math.round(way.metres),
      fare: fareFor(way.metres),
      deadline: now + TAXI.offerSeconds * 1000,
      pickedAt: 0,
      seen: { x: car.x, z: car.z, at: now, room: TAXI.impossible * TAXI.burstSeconds },
      sample: { x: car.x, z: car.z, at: now, speed: 0 },
      fastSeconds: 0,
      harshMoments: 0,
    };
  }
  return undefined;
}

export function acceptTaxi(job: TaxiJob, car: Car, now: number): boolean {
  if (job.state !== 'offered' || now >= job.deadline) return false;
  job.state = 'accepted';
  job.seen = { x: car.x, z: car.z, at: now, room: TAXI.impossible * TAXI.burstSeconds };
  // A minute to get going and the straight distance at 14 km/h: generous, streets are never straight.
  job.deadline = now + 60_000 + (between(car, job.pickup) / 4) * 1000;
  return true;
}

export function cancelTaxi(job: TaxiJob): boolean {
  if (!taxiLive(job)) return false;
  job.state = 'cancelled';
  return true;
}

function ratingOf(job: TaxiJob, now: number) {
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

function watch(job: TaxiJob, car: Car, now: number) {
  const s = job.sample;
  const seconds = (now - s.at) / 1000;
  if (seconds < 1) return;
  const speed = Math.hypot(car.x - s.x, car.z - s.z) / seconds;
  if (Math.abs(speed - s.speed) / seconds > TAXI.harsh) job.harshMoments++;
  if (speed > TAXI.fast) job.fastSeconds += seconds;
  job.sample = { x: car.x, z: car.z, at: now, speed };
}

/**
 * False when the car got here faster than anything drives. The server's own position check allows a jump of
 * 150 m after a pause, so the job keeps its own account: room to move fills with time and never piles up.
 */
function driven(job: TaxiJob, car: Car, now: number) {
  const s = job.seen;
  const refill = (Math.max(0, now - s.at) / 1000) * TAXI.impossible;
  const room = Math.min(TAXI.impossible * TAXI.burstSeconds, s.room + refill) - Math.hypot(car.x - s.x, car.z - s.z);
  job.seen = { x: car.x, z: car.z, at: now, room };
  return room >= 0;
}

const fail = (job: TaxiJob, why: TaxiFailure) => {
  job.state = 'failed';
  job.why = why;
  return job.state;
};

/** Call often with the accepted position. Returns the new state when it changed. */
export function stepTaxi(job: TaxiJob, car: Car, now: number): TaxiState | undefined {
  if (job.state === 'offered') {
    if (now < job.deadline) return undefined;
    job.why = 'expired';
    job.state = 'cancelled';
    return job.state;
  }
  if (!taxiLive(job)) return undefined;
  if (!driven(job, car, now)) return fail(job, 'too-fast');
  if (job.state === 'accepted') {
    if (now >= job.deadline) return fail(job, 'too-late');
    if (!arrived(car, job.pickup)) return undefined;
    job.state = 'picked_up';
    job.pickedAt = now;
    job.deadline = now + 90_000 + (job.routeM / 4) * 1000;
    job.sample = { x: car.x, z: car.z, at: now, speed: 0 };
    return job.state;
  }
  if (job.state === 'picked_up') {
    watch(job, car, now);
    if (now >= job.deadline) return fail(job, 'too-late');
    if (!arrived(car, job.dropoff)) return undefined;
    if (now - job.pickedAt < (job.routeM / TAXI.impossible) * 1000) return fail(job, 'too-fast');
    job.state = 'done';
    job.rating = ratingOf(job, now);
    job.tip = tipFor(job.fare, job.rating);
    return job.state;
  }
  return undefined;
}

/** What a finished ride pays. Only a finished one: anything else is a bug. */
export function taxiReward(job: TaxiJob, player: string): Reward {
  if (job.state !== 'done') throw new Error(`taxi ${job.id} is not done`);
  return {
    key: `taxi:${job.id}`,
    player,
    reason: 'taxi',
    ref: job.id,
    money: job.fare + job.tip!,
    xp: { code: 'taxi', amount: 20 + Math.round(job.routeM / 50), dailyCap: 3000 },
  };
}
