// The first job of each kind cannot be lost, and a jam is not held against anybody.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FRAGILE, JOB, type JobKind, offerJob, RACE, streetsOf } from '../../src/rules/index.ts';
import { roads, streets, town } from './town.ts';

const HOUR = 3600;
const newcomer = () => town(undefined, undefined, undefined, []);
const accept = (t: ReturnType<typeof town>, kind: JobKind = 'taxi') => {
  t.wait(5);
  t.command('ask', kind);
  t.command('accept', kind);
  assert.equal(t.job().state, 'accepted');
};

test('a first order has no clock: it waits to be read, to be reached and to be finished', () => {
  const t = newcomer();
  t.command('ask');
  assert.equal(t.job().secondsLeft, undefined);
  t.wait(HOUR);
  assert.equal(t.job().state, 'offered');
  t.command('accept');
  t.loiter(HOUR);
  assert.equal(t.job().state, 'accepted');
  t.drive(t.job().target);
  assert.equal(t.job().secondsLeft, undefined);
  t.loiter(HOUR);
  t.drive(t.job().target);
  assert.equal(t.job().state, 'done');
  assert.ok(t.job().earned! >= t.job().fare);
});

test('the second of a kind has a clock, and another kind is still a first', () => {
  const t = newcomer();
  accept(t);
  t.drive(t.job().target);
  t.drive(t.job().target);
  accept(t);
  assert.equal(t.job().pace, JOB.pace);
  t.loiter(t.job().secondsLeft! + 10);
  assert.deepEqual([t.job().state, t.job().why], ['failed', 'too-late']);
  accept(t, 'delivery');
  assert.equal(t.job().secondsLeft, undefined);
});

test('a job given up or lost by cheating is still the first of its kind the next time', () => {
  const t = newcomer();
  accept(t);
  t.command('cancel');
  accept(t);
  assert.equal(t.job().secondsLeft, undefined);
});

test('a car that cannot move is not late, on a timed job too', () => {
  const t = town();
  accept(t);
  const before = t.job().secondsLeft!;
  t.wait(HOUR);
  assert.equal(t.job().state, 'accepted');
  t.drive(t.job().target);
  assert.ok(t.job().secondsLeft! > 0);
  t.wait(HOUR);
  t.drive(t.job().target);
  assert.equal(t.job().state, 'done');
  assert.equal(t.job().rating, 5, 'an hour in a jam costs no star');
  assert.ok(before > 0);
});

test('on foot nobody is held by traffic', () => {
  const t = town();
  accept(t);
  t.car.car = { x: t.car.x, z: t.car.z };
  t.wait(HOUR);
  assert.deepEqual([t.job().state, t.job().why], ['failed', 'too-late']);
});

test('a first parcel cannot be broken to nothing', () => {
  const t = newcomer();
  accept(t, 'delivery');
  t.drive(t.job().target);
  for (let i = 0; i < 12; i++) t.jerk(t.job().target);
  assert.equal(t.job().state, 'done');
  assert.ok(t.job().condition! >= 100 - 2 * FRAGILE.harsh, `${t.job().condition}`);
});

test('a first race is not lost: a missed start is made good, and a slow run wins bronze', () => {
  const t = newcomer();
  accept(t, 'race');
  t.drive(t.job().target);
  t.drive([t.car.x + 300, t.car.z]);
  t.wait(RACE.countdownMs / 1000 + 1);
  assert.equal(t.job().state, 'accepted');
  t.drive(t.job().target);
  assert.equal(t.job().state, 'picked_up');
  t.wait(HOUR);
  while (t.job().state === 'picked_up') t.drive(t.job().target, 8);
  assert.equal(t.job().state, 'done');
  assert.ok(t.job().earned! > 0);
});

test('a first race that is never finished does not leave the driver unfined for good', () => {
  const t = newcomer();
  accept(t, 'race');
  t.drive(t.job().target);
  t.wait(RACE.countdownMs / 1000 + 1);
  assert.equal(t.job().state, 'picked_up');
  const fines = () => t.sent.filter((e) => e.type === 'fine').length;
  const speed = () => t.play.fine(1, { kind: 'speed', speed: 100, limit: 60 }, t.at());
  speed();
  assert.equal(fines(), 0);
  t.loiter(HOUR);
  assert.equal(t.job().state, 'picked_up');
  speed();
  assert.equal(fines(), 1);
});

test('an offer to join a race that starts without you goes away, and blocks nothing', () => {
  const t = newcomer();
  accept(t, 'race');
  t.drive(t.job().target);
  const other = t.enter();
  const ask = () => t.play.command(other.id, { type: 'job', kind: 'race', do: 'ask' }, t.at());
  const last = () => other.sent.findLast((e) => e.type === 'job')!;
  ask();
  assert.equal(last().state, 'offered');
  t.wait(RACE.countdownMs / 1000 + 1);
  assert.deepEqual([last().state, last().why], ['cancelled', 'expired']);
  ask();
  assert.equal(last().state, 'offered');
});

test('somebody past the newcomer levels has the ordinary clock, even where the saves do not say what they did', () => {
  const t = town();
  t.play.leave(1);
  t.play.join(1, 'p', t.car, { progress: { xp: 1_000_000, day: 0, today: {} } });
  accept(t);
  assert.ok(t.job().secondsLeft! > 0);
});

/** The town again, with every third street wide. */
const roomy = roads.map((r, i) => (i % 6 < 2 ? { ...r, wide: true } : r));
const onWide = ([x, z]: number[]) => roomy.some((r) => r.wide && near(r.line, x, z));
const near = (line: number[], x: number, z: number) =>
  line.some((v, i) => i % 2 === 0 && Math.hypot(v - x, line[i + 1] - z) < 1);
const dice = () => {
  let seed = 3;
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
};

test('a first ride is short and begins and ends on wide streets', () => {
  const s = streetsOf(roomy);
  const random = dice();
  for (let i = 0; i < 40; i++) {
    const job = offerJob(i % 2 ? 'taxi' : 'delivery', `j${i}`, { x: 0, z: 0 }, s, random, 0, true)!;
    assert.ok(job.routeM >= JOB.rideShort && job.routeM <= JOB.firstLong, `${job.routeM} m`);
    assert.ok(onWide(job.pickup) && onWide(job.dropoff), `${job.pickup} to ${job.dropoff}`);
  }
});

test('where no street is wide there is still a first ride', () => {
  assert.ok(offerJob('taxi', 'j', { x: 0, z: 0 }, streets, dice(), 0, true));
});

test('the rules make the first ride of a newcomer the short one, and nobody else’s', () => {
  const city = streetsOf(roomy);
  const longest = (done: JobKind[]) => {
    const t = town(undefined, undefined, { streets: city }, done);
    let most = 0;
    for (let i = 0; i < 8; i++) {
      t.wait(10);
      accept(t);
      const from = t.job().target;
      t.drive(from);
      most = Math.max(most, city.way(from, t.job().target)!.metres);
      t.command('cancel');
    }
    return most;
  };
  assert.ok(longest([]) <= JOB.firstLong);
  assert.ok(longest(['taxi', 'delivery']) > JOB.firstLong);
});
