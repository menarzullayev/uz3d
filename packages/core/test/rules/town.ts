// A small town and a driver for the job tests.
import assert from 'node:assert/strict';
import {
  type Car,
  type Change,
  createPlay,
  type JobKind,
  newProgress,
  PLACES,
  type PlayEvent,
  type PlayOptions,
  type Road,
  streetsOf,
} from '../../src/rules/index.ts';

/** A town of 2 x 2 km: streets every 100 m, with a point at every crossing. */
export const roads: Road[] = [];
for (let i = -10; i <= 10; i++) {
  const along = Array.from({ length: 21 }, (_, k) => (k - 10) * 100);
  roads.push({ line: along.flatMap((v) => [v, i * 100]) }, { line: along.flatMap((v) => [i * 100, v]) });
}
export const streets = streetsOf(roads);
export const START = Date.UTC(2027, 4, 3, 6);

/** By default every place is already known, so that only jobs pay; the explore tests start with an empty album. */
export function town(
  album = { found: PLACES.map((p) => p.code), photos: [] as string[] },
  start = START,
  city: Partial<Pick<PlayOptions, 'buildings' | 'deeds' | 'food' | 'streets' | 'keepsDaily' | 'dailyTotals'>> = {},
  // Most tests are about the ordinary rules: somebody who has done every kind of work before.
  done: JobKind[] = ['taxi', 'delivery', 'bus', 'race'],
) {
  let seed = 5;
  let ids = 0;
  const sent: PlayEvent[] = [];
  const inbox = new Map<number, PlayEvent[]>();
  const stored: Change[] = [];
  let now = start;
  const play = createPlay({
    streets,
    send: (id, events) => {
      if (id === 1) sent.push(...events);
      else (inbox.get(id) ?? sent).push(...events);
    },
    store: (c) => stored.push(c),
    random: () => (seed = (seed * 48271) % 2147483647) / 2147483647,
    newId: () => `job-${++ids}`,
    ...city,
  });
  const car: Car = { x: 0, z: 0, speed: 0, yaw: 0, moved: start };
  assert.equal(play.join(1, 'p', car, { balance: 0, progress: newProgress(), album, done }), true);
  const cars = [car];
  /** Another player, id 2, 3, ..., standing where the first one does. */
  const enter = () => {
    const id = cars.length + 1;
    const other: Car = { ...car };
    cars.push(other);
    inbox.set(id, []);
    assert.equal(play.join(id, `p${id}`, other, { balance: 0, progress: newProgress(), album, done }), true);
    return { id, car: other, sent: inbox.get(id)! };
  };
  /** A tenth of a second passes; with a live connection the car's position is accepted again. */
  const step = (connected = true) => {
    now += 100;
    if (connected) for (const c of cars) c.moved = now;
    play.tick(now);
  };
  const wait = (seconds: number) => {
    for (let i = 0; i < seconds * 10; i++) step();
  };
  /** Drives the streets to a point like a car, gathering speed and braking at 3 m/s2, then stands still. */
  const drive = (to: [number, number], metresPerSecond = 12, rest = 0, who = car) => {
    const way = streets.way([who.x, who.z], to)!;
    let left = way.metres + Math.hypot(way.line[0] - who.x, way.line[1] - who.z);
    let speed = 0;
    let i = 0;
    while (i < way.line.length) {
      // With `rest` the car does not brake: it rolls past at that speed or more.
      speed = Math.max(0.5, Math.min(metresPerSecond, speed + 0.3, rest ? 99 : Math.sqrt(6 * Math.max(0, left))));
      let travel = speed / 10;
      while (travel > 1e-9 && i < way.line.length) {
        const dx = way.line[i] - who.x;
        const dz = way.line[i + 1] - who.z;
        const far = Math.hypot(dx, dz);
        const part = Math.min(far, travel);
        if (far > 1e-6) {
          who.x += (dx / far) * part;
          who.z += (dz / far) * part;
        }
        travel -= part;
        left -= part;
        if (part >= far) i += 2;
      }
      who.speed = speed;
      step();
    }
    who.speed = rest;
    wait(1.2);
  };
  /** Drives about without getting anywhere, 5 m/s: time that counts against a limit, unlike standing in a jam. */
  const loiter = (seconds: number) => {
    car.speed = 5;
    for (let i = 0; i < seconds * 10; i++) {
      car.x += Math.floor(i / 300) % 2 ? -0.5 : 0.5;
      step();
    }
    car.speed = 0;
  };
  const command = (what: 'ask' | 'accept' | 'cancel', kind: JobKind = 'taxi') =>
    play.command(1, { type: 'job', kind, do: what }, now);
  const me = () => {
    play.command(1, { type: 'me' }, now);
    return sent.findLast((e) => e.type === 'me') as Extract<PlayEvent, { type: 'me' }>;
  };
  const job = () => sent.findLast((e) => e.type === 'job')!;
  const refusals = () => sent.flatMap((e) => (e.type === 'refused' ? [e.code] : []));
  /** Drives in jerks: two seconds at a brisk speed, two seconds stopped dead. */
  const jerk = (to: [number, number]) => {
    const way = streets.way([car.x, car.z], to)!;
    let ticks = 0;
    for (let i = 2; i < way.line.length; ) {
      const moving = ticks++ % 40 < 20;
      let travel = moving ? 1.8 : 0;
      while (travel > 1e-9 && i < way.line.length) {
        const dx = way.line[i] - car.x;
        const dz = way.line[i + 1] - car.z;
        const left = Math.hypot(dx, dz);
        const part = Math.min(left, travel);
        if (left > 1e-6) {
          car.x += (dx / left) * part;
          car.z += (dz / left) * part;
        }
        travel -= part;
        if (part >= left) i += 2;
      }
      car.speed = moving ? 18 : 0;
      step();
    }
    car.speed = 0;
    wait(1.2);
  };
  const at = () => now;
  return { play, car, enter, sent, stored, step, wait, drive, loiter, jerk, command, me, job, refusals, at };
}

/** Ask, accept, pick up and arrive. */
export function ride(t: ReturnType<typeof town>, speed = 12) {
  t.wait(5);
  t.command('ask');
  t.command('accept');
  t.drive(t.job().target);
  assert.equal(t.job().state, 'picked_up');
  t.drive(t.job().target, speed);
}
