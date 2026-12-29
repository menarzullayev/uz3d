/**
 * Driving jobs: an order, the drive to the start, the way to the end and pay. A taxi ride and a delivery have one
 * leg; a bus run and a street race have several, a stop or a gate at the end of each. Mirrors game.job_order. Everything is judged from the positions the server has accepted; nothing the client says
 * about the ride counts.
 */

import { FOOD, FOODS, type FoodCode, type FoodOrder, hotSeconds } from './food.ts';
import type { Reward } from './reward.ts';
import type { Point, Streets } from './roads.ts';
import { cappedTip, INTERCITY, PASSENGERS, type PassengerCode, RIDES, type RideCode, type TaxiOrder } from './taxi.ts';

export type JobKind = 'taxi' | 'delivery' | 'bus' | 'race';
export const JOB = {
  /** How close to the point counts as there, metres. */
  reach: 12,
  /** A parcel may be handed over on foot with the car left this close to the point, metres. */
  carry: 30,
  /** The pick-up is this far from the car, metres. */
  pickupNear: 80,
  pickupFar: 600,
  /** Better no farther than this by road: a street across a canal is near on the map and a long way round. */
  pickupRoad: 1500,
  /** Length of a ride by road, metres. */
  rideShort: 600,
  rideLong: 6000,
  /** A newcomer's first ride: no longer than this, at most this share of it off the wide streets. */
  firstLong: 900,
  firstNarrow: 0.2,
  /** The ride that is there when a newcomer arrives: to the passenger, then on to where they go, both straight ahead. */
  welcome: { near: 80, far: 150, short: 200, long: 300, bend: 25, slow: 10 / 3.6 },
  /** m/s: slower than this is standing still; faster than `fast` frightens a passenger and shakes cargo. */
  stopped: 1,
  fast: 22,
  /** m/s: faster than this was not driven (the car tops out near 50). A stalled connection may catch up this many
   * seconds at once. */
  impossible: 60,
  burstSeconds: 3,
  /** A change of speed harsher than this throws things about, m/s2. One jolt counts once in `joltMs`. */
  harsh: 7,
  joltMs: 2000,
  /** Standing this long at the point is stopping there, ms. */
  standMs: 1000,
  offerSeconds: 30,
  /** m/s the time limits assume. A car that cannot move that fast is in a jam, and the limit waits for it. */
  pace: 4,
} as const;
/** Whether a way's line runs within `reach` metres of any of the points. */
function passes(line: number[], points: Point[], reach = 15) {
  return points.some(([px, pz]) => {
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [ax, az, dx, dz] = [line[i], line[i + 1], line[i + 2] - line[i], line[i + 3] - line[i + 1]];
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(ax + dx * t - px, az + dz * t - pz) < reach) return true;
    }
    return false;
  });
}

/**
 * A short ride straight ahead of the car, so that a newcomer's first pay comes within a minute: no turn to find, and
 * rolling slowly past the mark is enough. Nothing where the street does not go on that way; then work is offered as to
 * anybody. Quiet side streets count as much as wide ones: traffic is drawn to the wide ones.
 */
export function welcomeJob(
  kind: 'taxi' | 'delivery',
  id: string,
  car: Car,
  streets: Streets,
  random: () => number,
  now: number,
  /** Where traffic lights stand: a red one is a first pay a minute later, so the ride passes none. */
  lights: Point[] = [],
): Job | undefined {
  const lit = lights.filter(([x, z]) => Math.hypot(x - car.x, z - car.z) < JOB.welcome.far + JOB.welcome.long + 50);
  const ahead = (from: Point, near: number, far: number) => {
    for (let attempt = 0; attempt < 200; attempt++) {
      const to = streets.pick(from[0], from[1], near, far, random);
      // A look that misses is not yet an empty street.
      if (!to) continue;
      const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
      const straight = Math.hypot(dx, dz);
      // Within some 25 degrees of where the car points, and not by a way round the block.
      if (dx * Math.sin(car.yaw) + dz * Math.cos(car.yaw) < straight * 0.9) continue;
      const way = streets.way(from, to, far * 2);
      if (!way || way.metres > straight * 1.15 + 10 || passes(way.line, lit)) continue;
      let off = 0;
      for (let i = 0; i + 1 < way.line.length; i += 2)
        off = Math.max(off, Math.abs((way.line[i] - from[0]) * dz - (way.line[i + 1] - from[1]) * dx) / straight);
      if (off <= JOB.welcome.bend) return { to, metres: way.metres };
    }
  };
  const { near, far, short, long } = JOB.welcome;
  const pickup = ahead([car.x, car.z], near, far);
  const dropoff = pickup && ahead(pickup.to, short, long);
  if (!pickup || !dropoff) return;
  return {
    ...fresh(id, car, now),
    kind,
    pickup: pickup.to,
    dropoff: dropoff.to,
    routeM: Math.round(dropoff.metres),
    fare: round500(fareFor(kind, dropoff.metres)),
    fragile: false,
    easy: true,
    legs: [{ to: dropoff.to, metres: dropoff.metres, waiting: 0 }],
  };
}

/** A first delivery, however it is driven, arrives at least this whole, percent: it cannot be lost. */
const FIRST_CONDITION = 50;
/** Soums. */
export const TARIFF: Record<JobKind, { base: number; perKm: number; minimum: number }> = {
  taxi: { base: 6000, perKm: 3000, minimum: 12_000 },
  delivery: { base: 5000, perKm: 2500, minimum: 10_000 },
  bus: { base: 5000, perKm: 2000, minimum: 12_000 },
  race: { base: 4000, perKm: 1000, minimum: 5000 },
};
/** A bus run and a race: this many legs, each this long by road, metres. */
export const TOUR = { legs: 5, short: 250, long: 900 } as const;
export const BUS = {
  /** Standing this long at a stop lets people on and off, ms. */
  boardMs: 3000,
  /** At most this many get on at a stop, and each pays this much. */
  crowd: 8,
  ticket: 250,
  /** The timetable: this average speed, m/s, and this long at every stop, s. */
  pace: 7,
  dwell: 15,
} as const;
export const RACE = {
  /** A gate is passed this close to it, at any speed. */
  gate: 20,
  /** Standing this close to the start counts as on the line. */
  line: 25,
  countdownMs: 10_000,
  /** A car this close to the line of a race not yet started joins it. */
  join: 100,
  /** Average speed for gold, silver and bronze, m/s, and the part of the fare each pays. */
  medals: [16, 13, 10],
  pay: [1, 0.6, 0.3],
  /** Extra part of the fare for the first of several who also earned a medal. */
  winner: 0.5,
} as const;
/**
 * Deliveries: a second parcel may be taken halfway, where the way is at least `least` metres, and pays `side` of the fare
 * more; a parcel handed over without a dent is tipped `whole` of it.
 */
export const PARCEL = { side: 0.2, whole: 0.1, least: 800 } as const;
/** Fragile cargo pays this much more, and every harsh moment costs this much of its condition, percent. */
export const FRAGILE = { share: 0.4, pay: 1.5, harsh: 25, harshNormal: 5, fastPerSecond: 2 } as const;

export type JobState = 'offered' | 'accepted' | 'picked_up' | 'done' | 'failed' | 'cancelled';
export type JobFailure = 'expired' | 'too-late' | 'too-fast' | 'broken' | 'missed-start';
export interface Car {
  x: number;
  /** Height, m: the server's bodies have it. */
  y?: number;
  z: number;
  /** m/s, negative backwards. */
  speed: number;
  /** ms, when this position was accepted (the server's Body.moved). Only differences matter. */
  moved: number;
  /** Radians; forward is (sin yaw, cos yaw). */
  yaw: number;
  /** Set while the player is on foot: the car left behind (the server's Body.car). The rest is then the person's. */
  car?: { x: number; z: number };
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
export interface Leg {
  to: Point;
  /** By road. */
  metres: number;
  /** People waiting at the end of it, bus only. */
  waiting: number;
}
/** What the cars of one race share. */
export interface Grid {
  /** ms; 0 until somebody stands on the line. */
  startAt: number;
  /** How many were on the line at the start, and how many have finished. */
  entrants: number;
  finished: number;
}
export interface Job {
  /** game.job_order.id, a uuid. */
  id: string;
  kind: JobKind;
  state: JobState;
  pickup: [number, number];
  dropoff: [number, number];
  /** Length of the whole way by road, measured here. */
  routeM: number;
  legs: Leg[];
  /** The leg being driven: `dropoff` is its end. */
  leg: number;
  /** A newcomer's welcome ride: passing the mark slowly counts, without standing on it. */
  easy?: boolean;
  /** Taxi only, from the second level: what was ordered and who rides. */
  ride?: RideCode;
  who?: PassengerCode;
  /** Food only: what is carried, and the warmth lateness has taken so far, percent. */
  food?: FoodCode;
  cooled?: number;
  /** Bus only: who got on, and at how many stops the bus was in time. */
  passengers: number;
  onTime: number;
  /** Race only. `heard` is the start this car has been told of. */
  grid?: Grid;
  heard: number;
  place?: number;
  fare: number;
  fragile: boolean;
  /** Cargo only, percent: pay shrinks with it. */
  condition: number;
  /** A second parcel waiting halfway: where, what it adds, and whether it was picked up. Cargo only. */
  side?: { at: [number, number]; fare: number; taken: boolean; stillSince: number };
  /** ms: when the present stage runs out. */
  deadline: number;
  /** The first of its kind for this player: no time limit, and nothing loses it but giving it up. */
  untimed?: boolean;
  /** ms that did not count since the pick-up, for stars and bonuses: the car could not move. */
  stood: number;
  /** Where the car was a second or so ago, for the pace it really makes. */
  mark: { x: number; z: number; at: number };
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
  /** Paid for fuel when it was finished. */
  fuel?: number;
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

/** What driving a job takes from the driver, soums for a kilometre of its route. The city fuels its own buses. */
export const FUEL_PER_KM = 800;
export const fuelFor = (job: Pick<Job, 'kind' | 'routeM'>) =>
  job.kind === 'bus' ? 0 : Math.round((job.routeM * FUEL_PER_KM) / 100_000) * 100;

const between = (a: { x: number; z: number }, [x, z]: [number, number]) => Math.hypot(a.x - x, a.z - z);
/** True after standing at the point for a moment: a single odd reading of the speed does not count as a stop. */
function arrived(
  at: { stillSince: number },
  car: Car,
  point: [number, number],
  now: number,
  ms: number = JOB.standMs,
  slow: number = JOB.stopped,
) {
  if (Math.abs(car.speed) >= slow || between(car, point) > JOB.reach) {
    at.stillSince = 0;
    return false;
  }
  at.stillSince ||= now;
  return now - at.stillSince >= ms;
}

/** The point halfway along a line of x, z, x, z, ... */
function halfway(line: readonly number[]): [number, number] {
  const steps = [] as number[];
  for (let i = 2; i < line.length; i += 2) steps.push(Math.hypot(line[i] - line[i - 2], line[i + 1] - line[i - 1]));
  let left = steps.reduce((a, b) => a + b, 0) / 2;
  let k = 0;
  while (k + 1 < steps.length && left > steps[k]) left -= steps[k++];
  const part = steps[k] ? Math.min(1, left / steps[k]) : 0;
  const [x, z, nx, nz] = line.slice(2 * k, 2 * k + 4);
  return [x + (nx - x) * part, z + (nz - z) * part];
}

/** How close the car came to a point on the way from where it was last seen: a late message must not skip a gate. */
function passed(from: { x: number; z: number }, car: Car, [x, z]: Point) {
  const [dx, dz] = [car.x - from.x, car.z - from.z];
  const t = Math.max(0, Math.min(1, ((x - from.x) * dx + (z - from.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(from.x + dx * t - x, from.z + dz * t - z) <= RACE.gate;
}

/** One leg from a point, its length by road within the two limits. */
function legFrom(
  from: Point,
  short: number,
  long: number,
  streets: Streets,
  random: () => number,
  wide?: boolean,
): Leg | undefined {
  const to = streets.pick(from[0], from[1], short * 0.6, long, random, wide);
  const way = to && streets.way(from, to, long);
  if (!way || way.metres < short || way.metres > long) return undefined;
  // Two ends on wide streets may still be joined through the yards.
  if (wide && (streets.narrow?.(way.line) ?? 0) > way.metres * JOB.firstNarrow) return undefined;
  return { to: to!, metres: way.metres, waiting: 0 };
}

/** The stops of a bus run or the gates of a race. */
function tour(from: Point, streets: Streets, random: () => number): Leg[] | undefined {
  const legs: Leg[] = [];
  for (let at = from, attempt = 0; attempt < TOUR.legs * 12; attempt++) {
    const leg = legFrom(at, TOUR.short, TOUR.long, streets, random);
    if (!leg) continue;
    legs.push(leg);
    if (legs.length === TOUR.legs) return legs;
    at = leg.to;
  }
  return undefined;
}

/** A job that nothing has happened to yet. */
function fresh(id: string, car: { x: number; z: number }, now: number) {
  return {
    id,
    state: 'offered' as JobState,
    condition: 100,
    deadline: now + JOB.offerSeconds * 1000,
    stood: 0,
    mark: { x: car.x, z: car.z, at: now },
    pickedAt: 0,
    seen: sighting(car, now),
    trail: [],
    joltAt: Number.NEGATIVE_INFINITY,
    stillSince: 0,
    fastSeconds: 0,
    harshMoments: 0,
    leg: 0,
    passengers: 0,
    onTime: 0,
    heard: 0,
  };
}

/** The same race for one more car: same line, gates, fare and start. */
export const joinRace = (other: Job, id: string, car: { x: number; z: number }, now: number): Job => {
  const { kind, pickup, routeM, fare, fragile, legs, grid } = other;
  return { ...fresh(id, car, now), kind, pickup, dropoff: legs[0].to, routeM, fare, fragile, legs, grid };
};

/** An order somewhere near, or nothing when the streets around offer no fitting way. */
export function offerJob(
  kind: JobKind,
  id: string,
  car: { x: number; z: number },
  streets: Streets,
  random: () => number,
  now: number,
  /** A newcomer's first ride: short, on wide streets. Where there is none, an ordinary one. */
  first?: boolean,
  order?: TaxiOrder,
  meal?: FoodOrder,
): Job | undefined {
  const several = kind === 'bus' || kind === 'race';
  // A short ride on wide streets is rarer than any ride, so it is looked for longer; each look is cheap.
  const tries = first ? 60 : 12;
  const near = first ? JOB.firstLong : JOB.pickupRoad;
  // A meal is collected on the street beside its kitchen.
  const beside = meal && streets.way([car.x, car.z], meal.from)?.line;
  const kitchen = beside && ([beside.at(-2)!, beside.at(-1)!] as [number, number]);
  if (meal && !kitchen) return offerJob(kind, id, car, streets, random, now, first);
  for (let attempt = 0; attempt < tries; attempt++) {
    const from = kitchen ?? streets.pick(car.x, car.z, JOB.pickupNear, JOB.pickupFar, random, first);
    if (!from) break;
    // The last tries take any way: better a long drive to the start than no work at all.
    const strict = attempt < tries / 2;
    const there = streets.way([car.x, car.z], from, strict ? near : undefined);
    if (!there || (strict && there.metres > near)) continue;
    const far = order?.ride === 'intercity';
    const long = first ? JOB.firstLong : far ? INTERCITY.long : JOB.rideLong;
    const short = far ? INTERCITY.short : JOB.rideShort;
    const one = several ? undefined : legFrom(from, short, long, streets, random, first);
    const next = one && meal?.two ? legFrom(one.to, short, long, streets, random) : undefined;
    const legs = several ? tour(from, streets, random) : one && (next ? [one, next] : [one]);
    if (!legs) continue;
    if (kind === 'bus') for (const leg of legs.slice(0, -1)) leg.waiting = 1 + Math.floor(random() * BUS.crowd);
    const metres = legs.reduce((sum, leg) => sum + leg.metres, 0);
    const fragile = kind === 'delivery' && !meal && random() < FRAGILE.share;
    const full =
      fareFor(kind, metres) * (fragile ? FRAGILE.pay : 1) * (meal ? FOOD.pay * (next ? 1 + PARCEL.side : 1) : 1);
    // A cheaper kind of ride never goes below the least fare.
    const fare = round500(order ? Math.max(TARIFF[kind].minimum, full * RIDES[order.ride].pay) : full);
    const sided = kind === 'delivery' && !meal && metres >= PARCEL.least;
    const line = sided ? streets.way(from, legs[0].to)?.line : undefined;
    const side =
      line && line.length >= 4
        ? { at: halfway(line), fare: round500(fare * PARCEL.side), taken: false, stillSince: 0 }
        : undefined;
    return {
      ...fresh(id, car, now),
      kind,
      pickup: from,
      dropoff: legs[0].to,
      routeM: Math.round(metres),
      fare,
      ...(side ? { side } : {}),
      ...order,
      ...(meal ? { food: meal.food, cooled: 0 } : {}),
      fragile,
      legs,
      ...(kind === 'race' ? { grid: { startAt: 0, entrants: 0, finished: 0 } } : {}),
    };
  }
  // No way from that kitchen to a door: a parcel instead.
  if (meal) return offerJob(kind, id, car, streets, random, now, first);
  // Nothing that far from here: a plain order instead.
  if (order?.ride === 'intercity') return offerJob(kind, id, car, streets, random, now, first);
  return first ? offerJob(kind, id, car, streets, random, now) : undefined;
}

/** `metres` is the way to the pick-up by road: on the whole city it can be many times the straight line. */
export function acceptJob(job: Job, car: Car, now: number, metres = between(car, job.pickup)): boolean {
  if (job.state !== 'offered' || (!job.untimed && now >= job.deadline)) return false;
  // A race that has started takes nobody any more, however long ago it was offered.
  if (job.grid?.startAt && now >= job.grid.startAt) return false;
  job.state = 'accepted';
  job.seen = sighting(car, now);
  job.mark = { x: car.x, z: car.z, at: now };
  // A minute to get going, and the way at 14 km/h: generous.
  job.deadline = now + 60_000 + (metres / 4) * 1000;
  return true;
}

export function cancelJob(job: Job): boolean {
  if (!jobLive(job)) return false;
  job.state = 'cancelled';
  return true;
}

function ratingOf(job: Job, now: number) {
  const seconds = (now - job.pickedAt - job.stood) / 1000;
  const ride = job.ride ? RIDES[job.ride] : undefined;
  const who = job.who ? PASSENGERS[job.who] : undefined;
  const expected = (job.routeM / 8 + 30) * (who?.hurry ?? 1); // 29 km/h through town and a margin
  const fast = job.fastSeconds * (ride?.fast ?? 1) * (who?.fast ?? 1);
  const harsh = job.harshMoments * (ride?.harsh ?? 1) * (who?.harsh ?? 1);
  let stars = 5;
  if (seconds > expected) stars--;
  if (seconds > expected * 1.5) stars--;
  if (fast > 5) stars--;
  if (fast > 20) stars--;
  stars -= Math.min(2, Math.floor(harsh / 2));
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
  // The passenger says something about a jolt, and about speed every few seconds of it.
  if (job.who) return harsh || Math.floor(job.fastSeconds / 5) !== Math.floor((job.fastSeconds - fast) / 5);
  if (job.kind !== 'delivery') return false;
  const before = job.condition;
  const wear = job.fragile ? fast * FRAGILE.fastPerSecond : 0;
  job.condition = Math.max(0, job.condition - wear - (harsh ? (job.fragile ? FRAGILE.harsh : FRAGILE.harshNormal) : 0));
  return Math.round(job.condition) !== Math.round(before);
}

/** A late meal loses its warmth; time in which the car could not move does not count. */
function cool(job: Job, now: number) {
  const late = Math.max(0, (now - job.pickedAt - job.stood) / 1000 - hotSeconds(job.routeM));
  const total = late * FOODS[job.food!].cool;
  const lost = Math.min(total - job.cooled!, Math.max(0, job.condition - FOOD.coldest));
  // What did not count moves in whole steps: the same warmth is not taken twice.
  job.cooled = Math.max(job.cooled!, total);
  if (lost <= 0) return false;
  const before = job.condition;
  job.condition -= lost;
  return Math.round(job.condition) !== Math.round(before);
}

const fail = (job: Job, why: JobFailure) => {
  job.state = 'failed';
  job.why = why;
  return true;
};

function finish(job: Job, now: number) {
  job.state = 'done';
  if (job.kind === 'bus') {
    const punctual = 1 + Math.round((4 * job.onTime) / job.legs.length);
    job.rating = Math.max(1, punctual - Math.min(2, Math.floor(job.harshMoments / 2)));
    job.tip = tipFor(job.fare, job.rating);
    job.earned = job.fare + job.passengers * BUS.ticket + job.tip;
    return;
  }
  if (job.kind === 'race') {
    const speed = job.routeM / ((now - job.pickedAt) / 1000);
    let medal = RACE.medals.findIndex((needed) => speed >= needed);
    // A first race is not lost either: bronze at the least.
    if (medal < 0 && job.untimed) medal = RACE.medals.length - 1;
    job.place = ++job.grid!.finished;
    job.rating = medal < 0 ? 0 : 3 - medal;
    job.tip = medal >= 0 && job.place === 1 && job.grid!.entrants > 1 ? round500(job.fare * RACE.winner) : 0;
    job.earned = (medal < 0 ? 0 : round500(job.fare * RACE.pay[medal])) + job.tip;
    return;
  }
  if (job.kind === 'taxi') {
    job.rating = ratingOf(job, now);
    const liked = tipFor(job.fare, job.rating) * (job.who ? PASSENGERS[job.who].tip : 1);
    // A parcel tips nobody.
    job.tip = job.ride === 'parcel' ? 0 : cappedTip(job.fare, liked);
    job.earned = job.fare + job.tip;
    return;
  }
  // A parcel pays for the state it arrives in; on time and nearly whole earns a bonus.
  const onTime = now - job.pickedAt - job.stood <= (job.routeM / 7 + 45) * 1000;
  const whole = Math.round(job.condition) === 100 ? round500(job.fare * PARCEL.whole) : 0;
  job.tip = (onTime && job.condition >= 80 ? round500(job.fare * 0.15) : 0) + whole;
  job.earned = round500((job.fare * Math.round(job.condition)) / 100) + job.tip + (job.side?.taken ? job.side.fare : 0);
}

/** On the way to a race: the countdown begins with the first car on the line, and whoever is on it at zero races. */
function stepGrid(job: Job, car: Car, now: number) {
  const grid = job.grid!;
  const ready = !car.car && between(car, job.pickup) <= RACE.line && Math.abs(car.speed) < JOB.stopped;
  if (!grid.startAt) {
    if (!job.untimed && now >= job.deadline) return fail(job, 'too-late');
    if (!ready) return false;
    grid.startAt = now + RACE.countdownMs;
  }
  if (now >= grid.startAt) {
    // A first race is not lost at the start: whoever was not on the line starts when they are, by their own clock.
    if (!ready && !job.untimed) return fail(job, 'missed-start');
    if (!ready) {
      const counted = job.heard;
      job.heard = 0;
      return !!counted;
    }
    job.state = 'picked_up';
    job.pickedAt = job.untimed ? now : grid.startAt;
    job.deadline = now + 30_000 + (job.routeM / 8) * 1000;
    grid.entrants++;
    return true;
  }
  if (job.heard === grid.startAt) return false;
  job.heard = grid.startAt;
  job.deadline = grid.startAt; // what is left is the countdown
  return true;
}

/**
 * A passenger, a bus and a race need the player in the car. A parcel is also handed over on foot with the car close by:
 * it got there by being driven.
 */
const served = (job: Job, car: Car, point: Point) =>
  !car.car || (job.kind === 'delivery' && between(car.car, point) <= JOB.carry);

/** When the timetable has the bus at the end of the leg it is driving. */
const due = (job: Job) =>
  job.pickedAt + job.legs.slice(0, job.leg + 1).reduce((s, leg) => s + leg.metres / BUS.pace + BUS.dwell, 0) * 1000;

/**
 * A car in a jam is not late: while it makes less than the pace the limit assumes, the limit and the clock of the stars
 * move on by the part it could not drive. Judged from accepted positions over a second, never from what the client
 * says its speed is.
 */
function jammed(job: Job, car: Car, now: number) {
  const ms = now - job.mark.at;
  if (ms < 1000) return;
  const pace = Math.hypot(car.x - job.mark.x, car.z - job.mark.z) / (ms / 1000);
  job.mark = { x: car.x, z: car.z, at: now };
  // On foot nobody is held by traffic.
  const held = car.car ? 0 : ms * Math.max(0, 1 - pace / JOB.pace);
  // The countdown of a race is everybody's, and waits for nobody.
  if (job.state === 'accepted' && job.grid?.startAt) return;
  job.deadline += held;
  if (job.state === 'picked_up') job.stood += held;
}

const late = (job: Job, now: number) => !job.untimed && now >= job.deadline;

/** Call often with the accepted position. True when the client has news to hear. */
export function stepJob(job: Job, car: Car, now: number): boolean {
  if (job.state === 'offered') {
    // An offer to join a race that has since started is nobody's to take, first of its kind or not.
    const gone = !!job.grid?.startAt && now >= job.grid.startAt;
    if (!gone && !late(job, now)) return false;
    job.why = 'expired';
    job.state = 'cancelled';
    return true;
  }
  if (!jobLive(job)) return false;
  const from = { x: job.seen.x, z: job.seen.z };
  if (!driven(job.seen, car, now)) return fail(job, 'too-fast');
  jammed(job, car, now);
  const stand = job.kind === 'bus' ? BUS.boardMs : job.easy ? 0 : JOB.standMs;
  const slow = job.easy ? JOB.welcome.slow : JOB.stopped;
  if (job.state === 'accepted') {
    if (job.kind === 'race') return stepGrid(job, car, now);
    if (late(job, now)) return fail(job, 'too-late');
    if (!served(job, car, job.pickup) || !arrived(job, car, job.pickup, now, stand, slow)) return false;
    job.state = 'picked_up';
    job.pickedAt = now;
    job.deadline = now + 90_000 + (job.routeM / 4 + (job.legs.length - 1) * 60) * 1000;
    job.stillSince = 0;
    return true;
  }
  const chilled = !!job.food && cool(job, now);
  const shaken = watch(job, car) || chilled;
  if (job.untimed && job.kind === 'delivery') job.condition = Math.max(FIRST_CONDITION, job.condition);
  if (job.condition === 0) return fail(job, 'broken');
  if (late(job, now)) return fail(job, 'too-late');
  const side = job.side;
  if (side && !side.taken && served(job, car, side.at) && arrived(side, car, side.at, now)) {
    side.taken = true;
    return true;
  }
  const there =
    served(job, car, job.dropoff) &&
    (job.kind === 'race' ? passed(from, car, job.dropoff) : arrived(job, car, job.dropoff, now, stand, slow));
  if (!there) return shaken;
  if (job.kind === 'bus') {
    job.passengers += job.legs[job.leg].waiting;
    if (now - job.stood <= due(job)) job.onTime++;
  }
  if (job.leg + 1 < job.legs.length) {
    job.dropoff = job.legs[++job.leg].to;
    job.stillSince = 0;
    return true;
  }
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
    reason: job.kind === 'bus' ? 'taxi' : job.kind, // the wallet's reasons have no bus: the job's kind tells
    ref: job.id,
    money: job.earned!,
    xp: { code: job.kind, amount: 20 + Math.round(job.routeM / 50), dailyCap: 3000 },
  };
}
