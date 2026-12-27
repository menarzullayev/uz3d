import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fareFor, fuelFor, JOB, playEvent, TARIFF, tipFor } from '../../src/rules/index.ts';
import { ride, START, town } from './town.ts';

test('a ride from the order to the money, played to the end', () => {
  const t = town();
  t.command('ask');
  const offer = t.job();
  assert.equal(offer.state, 'offered');
  assert.equal(offer.secondsLeft, JOB.offerSeconds);
  assert.ok(offer.route.length >= 4, 'the way to the passenger is drawn');
  const away = Math.hypot(...offer.target);
  assert.ok(away >= JOB.pickupNear && away <= JOB.pickupFar, `${away}`);
  ride(t);
  const done = t.job();
  assert.equal(done.state, 'done');
  assert.equal(done.rating, 5);
  assert.equal(done.tip, tipFor(done.fare, 5));
  const earned = done.fare + done.tip!;
  const [change] = t.stored;
  const fuel = fuelFor({ kind: 'taxi', routeM: change.job!.routeM });
  assert.ok(fuel > 0 && fuel < done.fare / 3, `a ride must be worth its fuel: ${fuel} of ${done.fare}`);
  assert.equal(done.fuel, fuel);
  assert.deepEqual(
    change.rows.map((r) => [r.delta, r.reason]),
    [
      [earned, 'taxi'],
      [-fuel, 'refuel'],
    ],
  );
  assert.ok(change.job!.routeM >= JOB.rideShort && change.job!.routeM <= JOB.rideLong);
  assert.equal(done.fare, fareFor('taxi', change.job!.routeM));
  assert.equal(change.xp!.rule, 'taxi');
  assert.deepEqual([t.me().balance, t.me().xp], [earned - fuel, change.xp!.amount]);
  t.wait(60);
  assert.equal(t.me().balance, earned - fuel, 'paid once');
  assert.equal(t.stored.length, 1);
  for (const e of t.sent) {
    const wire = JSON.parse(JSON.stringify(e));
    assert.deepEqual(playEvent.parse(wire), wire);
  }
});

test('several rides raise the level and its prize is paid once', () => {
  const t = town();
  for (let i = 0; i < 4; i++) ride(t);
  assert.ok(t.me().level >= 2);
  const prizes = t.stored.flatMap((c) => c.rows.filter((r) => r.reason === 'reward'));
  assert.equal(prizes.length, t.me().level - 1);
  const rows = t.stored.flatMap((c) => c.rows);
  assert.equal(
    t.me().balance,
    rows.reduce((sum, r) => sum + r.delta, 0),
  );
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
});

test('a fast or rough ride costs stars and tip', () => {
  const t = town();
  ride(t, 30);
  assert.equal(t.job().state, 'done');
  assert.ok(t.job().rating! < 5, `${t.job().rating}`);
});

test('a crawl costs stars, and past the deadline the passenger leaves unpaid', () => {
  const slow = town();
  ride(slow, 4.5);
  assert.equal(slow.job().state, 'done');
  assert.equal(slow.job().rating, 3);
  assert.equal(slow.job().tip, 0);

  const late = town();
  late.command('ask');
  late.command('accept');
  late.drive(late.job().target);
  late.loiter(late.job().secondsLeft! + 10);
  assert.deepEqual([late.job().state, late.job().why, late.me().balance], ['failed', 'too-late', 0]);
});

test('jerking the passenger about costs stars even at a lawful speed', () => {
  const t = town();
  t.command('ask');
  t.command('accept');
  t.drive(t.job().target);
  t.jerk(t.job().target);
  assert.equal(t.job().state, 'done');
  assert.equal(t.job().rating, 3);
});

test('a jump to the passenger or to the drop-off is not paid, however long one waits first', () => {
  for (const waited of [0, 200]) {
    const t = town();
    t.command('ask');
    t.command('accept');
    t.drive(t.job().target);
    t.wait(waited);
    [t.car.x, t.car.z] = t.job().target;
    t.wait(2);
    assert.deepEqual([t.job().state, t.job().why, t.me().balance], ['failed', 'too-fast', 0], `after ${waited} s`);
  }
  const t = town();
  t.command('ask');
  t.command('accept');
  t.wait(30);
  t.car.x += 190;
  t.wait(0.1);
  assert.deepEqual([t.job().state, t.job().why], ['failed', 'too-fast']);
});

test('a connection that stalls and catches up is not called a jump', () => {
  const t = town();
  t.command('ask');
  t.command('accept');
  t.wait(3);
  t.car.x += 100;
  t.wait(5);
  t.car.x += 100;
  t.wait(1);
  assert.equal(t.job().state, 'accepted');
});

test('passing the passenger without stopping picks nobody up', () => {
  const t = town();
  t.command('ask');
  t.command('accept');
  t.drive(t.job().target, 12, JOB.stopped);
  t.wait(3);
  assert.equal(t.job().state, 'accepted');
  t.car.speed = 0;
  t.car.x += JOB.reach + 0.1;
  t.wait(3);
  assert.equal(t.job().state, 'accepted');
  t.car.x -= 0.2;
  t.wait(JOB.standMs / 1000 - 0.2);
  assert.equal(t.job().state, 'accepted', 'not yet standing long enough');
  t.wait(0.4);
  assert.equal(t.job().state, 'picked_up');
});

test('orders cannot be stacked, spammed or accepted late', () => {
  const t = town();
  t.command('accept');
  t.command('cancel');
  t.command('ask');
  t.command('ask');
  t.wait(JOB.offerSeconds);
  assert.deepEqual([t.job().state, t.job().why], ['cancelled', 'expired']);
  t.command('accept');
  t.command('ask');
  t.command('cancel');
  assert.equal(t.job().state, 'cancelled');
  t.command('ask');
  assert.deepEqual(t.refusals(), ['no-offer', 'no-job', 'busy', 'no-offer', 'wait']);
  t.play.leave(1);
  t.play.join(1, 'p', t.car, { done: ['taxi'] });
  t.command('ask');
  assert.equal(t.refusals().at(-1), 'wait', 'coming back does not skip the wait');
});

test('asking who I am repeats a running job, so a client that reconnects finds it', () => {
  const t = town();
  t.command('ask');
  t.command('accept');
  t.sent.length = 0;
  t.play.command(1, { type: 'me' }, t.at());
  assert.deepEqual(
    t.sent.map((e) => e.type),
    ['me', 'album', 'estate', 'goal', 'job'],
  );
});

test('one player sits once; leaving mid ride pays nothing and frees the wallet', () => {
  const t = town();
  assert.equal(t.play.join(2, 'p', t.car), false, 'the same player twice');
  assert.equal(t.play.join(1, 'q', t.car), false, 'the same seat twice');
  t.command('ask');
  t.command('accept');
  t.play.leave(1);
  assert.equal(t.stored.at(-1)!.job!.state, 'cancelled');
  assert.equal(t.stored.at(-1)!.rows.length, 0);
  assert.equal(t.play.join(2, 'p', t.car, { balance: 777, progress: { xp: 120, day: 0, today: {} } }), true);
  t.play.command(2, { type: 'me' }, START);
  assert.deepEqual(
    t.sent.findLast((e) => e.type === 'me'),
    { type: 'me', balance: 777, xp: 120, level: 2 },
  );
});

test('where there is no street there is no order', () => {
  const t = town();
  t.car.x = 20_000;
  t.command('ask');
  assert.deepEqual(t.refusals(), ['no-ride-here']);
});

test('the fare grows with the road and has a floor', () => {
  assert.equal(fareFor('taxi', 0), TARIFF.taxi.minimum);
  assert.equal(fareFor('taxi', 2000), 12_000);
  assert.equal(fareFor('taxi', 5000), 21_000);
  assert.equal(fareFor('delivery', 5000), 17_500);
  assert.equal(tipFor(21_000, 5), 4000);
  assert.equal(tipFor(21_000, 3), 0);
});

test('a car at its full speed is not taken for a cheat', () => {
  const t = town();
  t.wait(5);
  t.command('ask');
  t.command('accept');
  t.drive(t.job().target);
  // The game's car tops out near 50 m/s; 52 leaves a little for a slope.
  t.drive(t.job().target, 52);
  assert.equal(t.job().state, 'done');
});

test('an order never taken leaves nothing to store, a taken one does', () => {
  const t = town();
  t.command('ask');
  t.command('cancel');
  t.wait(10);
  t.command('ask');
  t.wait(JOB.offerSeconds + 1);
  assert.equal(t.job().why, 'expired');
  assert.equal(t.stored.length, 0);
  t.command('ask');
  t.command('accept');
  t.command('cancel');
  assert.equal(t.stored.at(-1)!.job!.state, 'cancelled');
});
