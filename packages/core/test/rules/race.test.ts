import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FINE_KINDS,
  type FineKind,
  FREE_PAINTS,
  offerJob,
  PAINTS,
  type PlayEvent,
  PRIZES,
  RACE,
  sighting,
  stepJob,
} from '../../src/rules/index.ts';
import { streets, town } from './town.ts';

type Town = ReturnType<typeof town>;
type Driver = { id: number; car: Town['car']; sent: PlayEvent[] };
const jobOf = (d: Driver) => d.sent.findLast((e) => e.type === 'job')!;

/** Asks, accepts and drives to the start line. */
function line(t: Town, d: Driver) {
  const say = (what: 'ask' | 'accept') => t.play.command(d.id, { type: 'job', kind: 'race', do: what }, t.at());
  say('ask');
  assert.equal(jobOf(d).state, 'offered');
  say('accept');
  t.drive(jobOf(d).target, 12, 0, d.car);
}
/** Gate after gate without stopping. */
function lap(t: Town, d: Driver, speed: number) {
  while (jobOf(d).state === 'picked_up') t.drive(jobOf(d).target, speed, speed, d.car);
}
const one = (t: Town): Driver => ({ id: 1, car: t.car, sent: t.sent });

test('a race starts after the countdown, gates are passed at speed and a medal pays', () => {
  const t = town();
  t.wait(5);
  const d = one(t);
  line(t, d);
  assert.equal(jobOf(d).state, 'accepted');
  assert.ok(jobOf(d).secondsLeft! <= RACE.countdownMs / 1000);
  t.wait(RACE.countdownMs / 1000);
  assert.equal(jobOf(d).state, 'picked_up');
  lap(t, d, 30);
  const done = jobOf(d);
  assert.equal(done.state, 'done');
  assert.equal(done.rating, 3, 'gold');
  assert.equal(done.earned, done.fare);
  assert.equal(done.place, 1);
  // The database has no job kind for a race: only the money and experience are handed over.
  assert.ok(t.stored.every((c) => !c.job));
  assert.equal(t.stored.findLast((c) => c.rows.length)!.rows[0].reason, 'race');
  assert.equal(t.me().balance, done.earned! - done.fuel!);
});

test('a slow race wins nothing, and driving off before the start ends it', () => {
  const t = town();
  t.wait(5);
  const d = one(t);
  line(t, d);
  t.wait(RACE.countdownMs / 1000);
  lap(t, d, 9);
  assert.equal(jobOf(d).state, 'done');
  assert.equal(jobOf(d).earned, 0);
  assert.equal(t.me().balance, 0);
  assert.ok(!d.sent.some((e) => e.type === 'prize'), 'no gold, no prize');
  t.wait(30);
  line(t, d);
  d.car.x += 100;
  t.wait(RACE.countdownMs / 1000);
  assert.equal(jobOf(d).state, 'failed');
  assert.equal(jobOf(d).why, 'missed-start');
});

test('two at the line race the same gates; only the first gets the winner bonus', () => {
  const t = town();
  const second = t.enter();
  t.wait(5);
  const d = one(t);
  line(t, d);
  second.car.x = d.car.x;
  second.car.z = d.car.z;
  line(t, second);
  assert.deepEqual(jobOf(second).target, jobOf(d).target);
  t.wait(RACE.countdownMs / 1000);
  assert.equal(jobOf(d).state, 'picked_up');
  assert.equal(jobOf(second).state, 'picked_up');
  lap(t, d, 30);
  lap(t, second, 30);
  const [a, b] = [jobOf(d), jobOf(second)];
  assert.deepEqual([a.place, b.place], [1, 2]);
  assert.equal(a.earned, a.fare + a.tip!);
  assert.ok(a.tip! > 0);
  assert.equal(b.tip, 0);
});

test('a race that has started is not joined', () => {
  const t = town();
  const late = t.enter();
  t.wait(5);
  const d = one(t);
  line(t, d);
  t.wait(RACE.countdownMs / 1000 + 1);
  assert.equal(jobOf(d).state, 'picked_up');
  late.car.x = d.car.x;
  late.car.z = d.car.z;
  line(t, late);
  // A race of its own, with its own countdown still to run out.
  t.wait(RACE.countdownMs / 1000);
  lap(t, late, 30);
  assert.equal(jobOf(late).place, 1);
  assert.equal(jobOf(late).tip, 0);
});

test('a message that comes late does not skip a gate', () => {
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const job = offerJob('race', 'r', { x: 0, z: 0 }, streets, random, 0)!;
  const [x, z] = job.dropoff;
  const car = { x: x - 60, z, speed: 40, yaw: 0, moved: 0 };
  Object.assign(job, { state: 'picked_up', deadline: 60_000, seen: sighting(car, 0) });
  assert.equal(stepJob(job, car, 100), false);
  car.x = x + 60;
  assert.equal(stepJob(job, car, 3000), true);
  assert.equal(job.leg, 1);
});

test('somebody passing does not start the countdown of a race whose owner is still away', () => {
  const t = town();
  const other = t.enter();
  t.wait(5);
  const d = one(t);
  const say = (who: Driver, what: 'ask' | 'accept') =>
    t.play.command(who.id, { type: 'job', kind: 'race', do: what }, t.at());
  say(d, 'ask');
  say(d, 'accept');
  const start = jobOf(d).target;
  [other.car.x, other.car.z] = start;
  line(t, other);
  t.wait(RACE.countdownMs / 1000 + 1);
  t.drive(jobOf(d).target, 12, 0, d.car);
  t.wait(RACE.countdownMs / 1000);
  assert.equal(jobOf(d).state, 'picked_up');
});

test('an offer to join is worthless once the race has started', () => {
  const t = town();
  const late = t.enter();
  t.wait(5);
  const d = one(t);
  line(t, d);
  late.car.x = d.car.x;
  late.car.z = d.car.z;
  t.play.command(late.id, { type: 'job', kind: 'race', do: 'ask' }, t.at());
  assert.deepEqual(jobOf(late).target, jobOf(d).target);
  t.wait(RACE.countdownMs / 1000 + 1);
  t.play.command(late.id, { type: 'job', kind: 'race', do: 'accept' }, t.at());
  t.wait(2);
  assert.equal(late.sent.at(-1)!.type, 'refused');
  lap(t, d, 30);
  assert.equal(jobOf(d).tip, 0);
});

test('a gold medal brings a colour that is sold nowhere, once', () => {
  const t = town();
  t.wait(5);
  const d = one(t);
  const gold = () => {
    line(t, d);
    t.wait(RACE.countdownMs / 1000);
    lap(t, d, 30);
    assert.equal(jobOf(d).rating, 3);
  };
  const prizes = () => d.sent.filter((e) => e.type === 'prize');
  assert.equal(t.play.mayPaint(1, PRIZES.chempion.color), false);
  gold();
  assert.deepEqual(prizes(), [{ type: 'prize', code: 'chempion' }]);
  assert.equal(t.play.mayPaint(1, PRIZES.chempion.color), true);
  assert.deepEqual(
    t.stored.filter((c) => c.item),
    [{ player: 'p', rows: [], item: 'chempion' }],
  );
  t.wait(30);
  gold();
  assert.equal(prizes().length, 1);
  const sold = [...FREE_PAINTS, ...Object.values(PAINTS).map((p) => p.color)];
  assert.ok(!sold.includes(PRIZES.chempion.color), 'a colour of its own');
});

test('nobody is fined or told while racing; waiting for the start and after the finish as everybody', () => {
  const t = town();
  t.wait(5);
  const d = one(t);
  line(t, d);
  const told = () => d.sent.flatMap((e) => (e.type === 'fine' ? [e.kind] : []));
  const offend = (kind: FineKind) => t.play.fine(1, { kind, speed: 100, limit: 60 }, t.at());
  offend('speed');
  assert.deepEqual(told(), ['speed'], 'waiting for the start');
  t.wait(RACE.countdownMs / 1000);
  assert.equal(jobOf(d).state, 'picked_up');
  for (const kind of FINE_KINDS) offend(kind);
  assert.deepEqual(told(), ['speed']);
  lap(t, d, 30);
  assert.equal(jobOf(d).state, 'done');
  offend('red-light');
  assert.deepEqual(told(), ['speed', 'red-light']);
});
