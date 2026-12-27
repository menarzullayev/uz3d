import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FRAGILE, fareFor, PARCEL, playEvent } from '../../src/rules/index.ts';
import { town } from './town.ts';

/** Orders until one with the wanted cargo comes, accepts it and loads the parcel. */
function load(fragile: boolean) {
  const t = town();
  for (;;) {
    t.wait(5);
    t.command('ask', 'delivery');
    if (t.job().fragile === fragile) break;
    t.command('cancel', 'delivery');
  }
  t.command('accept', 'delivery');
  t.drive(t.job().target);
  assert.equal(t.job().state, 'picked_up');
  return t;
}

test('a parcel carried well pays the fare and a bonus, once', () => {
  const t = load(false);
  t.drive(t.job().target);
  const done = t.job();
  assert.deepEqual([done.state, done.condition, done.rating], ['done', 100, undefined]);
  assert.equal(done.earned, done.fare + done.tip!);
  assert.ok(done.tip! > 0);
  const change = t.stored.at(-1)!;
  assert.equal(done.fare, fareFor('delivery', change.job!.routeM));
  assert.deepEqual(
    [change.rows[0].reason, change.rows[0].delta, change.xp!.rule],
    ['delivery', done.earned, 'delivery'],
  );
  t.wait(30);
  assert.equal(
    t.me().balance,
    t.stored.flatMap((c) => c.rows).reduce((sum, r) => sum + r.delta, 0),
  );
  for (const e of t.sent)
    assert.deepEqual(playEvent.parse(JSON.parse(JSON.stringify(e))), JSON.parse(JSON.stringify(e)));
});

test('fragile cargo pays more and loses its worth when thrown about', () => {
  const t = load(true);
  const offered = t.job().fare;
  t.jerk(t.job().target);
  const last = t.job();
  assert.ok(['done', 'failed'].includes(last.state), last.state);
  if (last.state === 'done') {
    assert.ok(last.condition! < 100);
    assert.equal(last.tip, 0);
    assert.ok(last.earned! < offered);
  } else assert.equal(last.why, 'broken');
});

test('fragile cargo pays by the multiplier', () => {
  const t = load(true);
  const offered = t.job().fare;
  t.command('cancel', 'delivery');
  const { routeM } = t.stored.at(-1)!.job!;
  assert.equal(offered, Math.round((fareFor('delivery', routeM) * FRAGILE.pay) / 500) * 500);
});

/** Holds 12 m/s along x, ten ticks a second; `connected` false keeps the positions from arriving. */
function cruise(t: ReturnType<typeof town>, seconds: number, connected: (tick: number) => boolean, speed = 12) {
  for (let i = 0; i < seconds * 10; i++) {
    t.car.speed = speed;
    if (connected(i)) t.car.x = start + ((i + 1) / 10) * speed;
    t.step(connected(i));
  }
}
let start = 0;

test('a stalled connection that catches up does not shake the parcel', () => {
  const t = load(true);
  t.drive([t.car.x, t.car.z]);
  start = t.car.x;
  // Gather speed gently, then cruise with two stalls of one and two seconds.
  for (let speed = 0, x = start; speed < 12; speed += 0.3) {
    x += speed / 10;
    t.car.x = x;
    t.car.speed = speed;
    t.step();
    start = x;
  }
  cruise(t, 12, (i) => !(i >= 30 && i < 40) && !(i >= 70 && i < 90));
  assert.deepEqual([t.job().state, t.job().condition], ['picked_up', 100]);
});

test('a dead stop from speed is punished whenever it happens', () => {
  for (let offset = 0; offset < 10; offset++) {
    const t = load(true);
    start = t.car.x;
    cruise(t, 3 + offset / 10, () => true);
    t.car.speed = 0;
    t.wait(3);
    assert.ok(t.job().condition! < 100, `stopped ${offset / 10} s into a second: ${t.job().condition}`);
  }
});

test('a broken parcel pays nothing', () => {
  const t = load(true);
  // Dart for a second and a half, stand dead for as long, again and again: each jolt takes a quarter.
  for (let i = 0; i < 20 && t.job().state === 'picked_up'; i++) {
    for (let tick = 0; tick < 15; tick++) {
      t.car.x += i % 4 < 2 ? 1.2 : -1.2;
      t.car.speed = 12;
      t.step();
    }
    t.car.speed = 0;
    t.wait(1.5);
  }
  assert.deepEqual([t.job().state, t.job().why, t.job().condition, t.me().balance], ['failed', 'broken', 0, 0]);
});

test('driving past the limit shakes fragile cargo', () => {
  const t = load(true);
  t.drive(t.job().target, 30);
  assert.ok(t.job().condition! < 100 || t.job().why === 'broken', `${t.job().condition}`);
});

test('a late parcel is delivered without the bonus', () => {
  const t = load(false);
  t.loiter(t.job().secondsLeft! - 200);
  t.drive(t.job().target);
  assert.equal(t.job().state, 'done');
  assert.equal(t.job().tip, Math.round((t.job().fare * PARCEL.whole) / 500) * 500, 'whole, but late');
});

test('one job at a time, of either kind', () => {
  const t = town();
  t.command('ask', 'delivery');
  t.command('ask', 'taxi');
  assert.deepEqual(t.refusals(), ['busy']);
});

/** A plain delivery long enough to have a second parcel on its way. */
function long() {
  for (;;) {
    const t = load(false);
    if (t.job().side) return t;
  }
}

test('the second parcel waits halfway: taken, it is paid with the first; passed, it is not', () => {
  const t = long();
  const side = t.job().side!;
  assert.equal(side.taken, false);
  assert.equal(side.fare, Math.round((t.job().fare * PARCEL.side) / 500) * 500);
  t.drive(side.at);
  assert.deepEqual([t.job().state, t.job().side!.taken], ['picked_up', true]);
  t.drive(t.job().target);
  assert.equal(t.job().state, 'done');
  assert.equal(t.job().earned, t.job().fare + t.job().tip! + side.fare);
  const without = long();
  without.drive(without.job().target);
  assert.equal(without.job().earned, without.job().fare + without.job().tip!);
});

test('a parcel without a dent is tipped on top of the bonus for time', () => {
  const t = load(false);
  t.drive(t.job().target);
  const { fare, tip } = t.job();
  const part = (share: number) => Math.round((fare * share) / 500) * 500;
  assert.equal(tip, part(0.15) + part(PARCEL.whole));
});
