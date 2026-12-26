import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type Car,
  type Change,
  createPlay,
  fareFor,
  nearest,
  type PlayEvent,
  playEvent,
  type Road,
  roadGraph,
  TAXI,
  tipFor,
  wayBetween,
} from '../../src/rules/index.ts';

/** A town of 2 x 2 km: streets every 100 m, with a point at every crossing. */
const roads: Road[] = [];
for (let i = -10; i <= 10; i++) {
  const along = Array.from({ length: 21 }, (_, k) => (k - 10) * 100);
  roads.push({ line: along.flatMap((v) => [v, i * 100]) }, { line: along.flatMap((v) => [i * 100, v]) });
}
const graph = roadGraph(roads);
const START = Date.UTC(2027, 4, 3, 6);

function town() {
  let seed = 5;
  let ids = 0;
  const sent: PlayEvent[] = [];
  const stored: Change[] = [];
  let now = START;
  const play = createPlay({
    roads,
    send: (_, events) => sent.push(...events),
    store: (c) => stored.push(c),
    random: () => (seed = (seed * 48271) % 2147483647) / 2147483647,
    newId: () => `job-${++ids}`,
  });
  const car: Car = { x: 0, z: 0, speed: 0 };
  assert.equal(play.join(1, 'p', car), true);
  const wait = (seconds: number) => {
    for (let i = 0; i < seconds * 10; i++) play.tick((now += 100));
  };
  /** Drives the streets to a point at a steady speed, then stands still. */
  const drive = (to: [number, number], metresPerSecond = 12, rest = 0) => {
    const way = wayBetween(graph, nearest(graph, car.x, car.z), nearest(graph, ...to))!;
    for (let i = 2; i < way.line.length; i += 2) {
      for (;;) {
        const dx = way.line[i] - car.x;
        const dz = way.line[i + 1] - car.z;
        const left = Math.hypot(dx, dz);
        const step = Math.min(left, metresPerSecond / 10);
        if (left > 1e-6) {
          car.x += (dx / left) * step;
          car.z += (dz / left) * step;
        }
        car.speed = metresPerSecond;
        play.tick((now += 100));
        if (left <= step) break;
      }
    }
    car.speed = rest;
    wait(0.2);
  };
  const command = (what: 'ask' | 'accept' | 'cancel') => play.command(1, { type: 'job', kind: 'taxi', do: what }, now);
  const me = () => {
    play.command(1, { type: 'me' }, now);
    return sent.at(-1) as Extract<PlayEvent, { type: 'me' }>;
  };
  const job = () => sent.findLast((e) => e.type === 'job')!;
  const refusals = () => sent.flatMap((e) => (e.type === 'refused' ? [e.code] : []));
  /** Drives in jerks: two seconds at a brisk speed, two seconds stopped dead. */
  const jerk = (to: [number, number]) => {
    const way = wayBetween(graph, nearest(graph, car.x, car.z), nearest(graph, ...to))!;
    let ticks = 0;
    for (let i = 2; i < way.line.length; ) {
      const moving = ticks++ % 40 < 20;
      let step = moving ? 1.8 : 0;
      while (step > 1e-9 && i < way.line.length) {
        const dx = way.line[i] - car.x;
        const dz = way.line[i + 1] - car.z;
        const left = Math.hypot(dx, dz);
        const part = Math.min(left, step);
        if (left > 1e-6) {
          car.x += (dx / left) * part;
          car.z += (dz / left) * part;
        }
        step -= part;
        if (part >= left) i += 2;
      }
      car.speed = moving ? 18 : 0;
      play.tick((now += 100));
    }
    car.speed = 0;
    wait(0.2);
  };
  const at = () => now;
  return { play, car, sent, stored, wait, drive, jerk, command, me, job, refusals, at };
}

/** Ask, accept, pick up and arrive. */
function ride(t: ReturnType<typeof town>, speed = 12) {
  t.wait(5);
  t.command('ask');
  t.command('accept');
  t.drive(t.job().target);
  assert.equal(t.job().state, 'picked_up');
  t.drive(t.job().target, speed);
}

test('a ride from the order to the money, played to the end', () => {
  const t = town();
  t.command('ask');
  const offer = t.job();
  assert.equal(offer.state, 'offered');
  assert.equal(offer.secondsLeft, TAXI.offerSeconds);
  assert.ok(offer.route.length >= 4, 'the way to the passenger is drawn');
  const away = Math.hypot(...offer.target);
  assert.ok(away >= TAXI.pickupNear && away <= TAXI.pickupFar, `${away}`);
  ride(t);
  const done = t.job();
  assert.equal(done.state, 'done');
  assert.equal(done.rating, 5);
  assert.equal(done.tip, tipFor(done.fare, 5));
  const earned = done.fare + done.tip!;
  const [change] = t.stored;
  assert.deepEqual([change.rows.length, change.rows[0].delta, change.rows[0].reason], [1, earned, 'taxi']);
  assert.ok(change.job.routeM >= TAXI.rideShort && change.job.routeM <= TAXI.rideLong);
  assert.equal(done.fare, fareFor(change.job.routeM));
  assert.equal(change.xp!.rule, 'taxi');
  assert.deepEqual([t.me().balance, t.me().xp], [earned, change.xp!.amount]);
  t.wait(60);
  assert.equal(t.me().balance, earned, 'paid once');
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
  late.wait(late.job().secondsLeft + 1);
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
  t.car.x += 140;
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
  t.drive(t.job().target, 12, TAXI.stopped);
  t.wait(3);
  assert.equal(t.job().state, 'accepted');
  t.car.speed = 0;
  t.car.x += TAXI.reach + 0.1;
  t.wait(3);
  assert.equal(t.job().state, 'accepted');
  t.car.x -= 0.2;
  t.wait(0.2);
  assert.equal(t.job().state, 'picked_up');
});

test('orders cannot be stacked, spammed or accepted late', () => {
  const t = town();
  t.command('accept');
  t.command('cancel');
  t.command('ask');
  t.command('ask');
  t.wait(TAXI.offerSeconds);
  assert.deepEqual([t.job().state, t.job().why], ['cancelled', 'expired']);
  t.command('accept');
  t.command('ask');
  t.command('cancel');
  assert.equal(t.job().state, 'cancelled');
  t.command('ask');
  assert.deepEqual(t.refusals(), ['no-offer', 'no-job', 'busy', 'no-offer', 'wait']);
  t.play.leave(1);
  t.play.join(1, 'p', t.car);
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
    ['me', 'job'],
  );
});

test('one player sits once; leaving mid ride pays nothing and frees the wallet', () => {
  const t = town();
  assert.equal(t.play.join(2, 'p', t.car), false, 'the same player twice');
  assert.equal(t.play.join(1, 'q', t.car), false, 'the same seat twice');
  t.command('ask');
  t.command('accept');
  t.play.leave(1);
  assert.equal(t.stored.at(-1)!.job.state, 'cancelled');
  assert.equal(t.stored.at(-1)!.rows.length, 0);
  assert.equal(t.play.join(2, 'p', t.car, { balance: 777, progress: { xp: 120, day: 0, today: {} } }), true);
  t.play.command(2, { type: 'me' }, START);
  assert.deepEqual(t.sent.at(-1), { type: 'me', balance: 777, xp: 120, level: 2 });
});

test('where there is no street there is no order', () => {
  const t = town();
  t.car.x = 20_000;
  t.command('ask');
  assert.deepEqual(t.refusals(), ['no-ride-here']);
});

test('the fare grows with the road and has a floor', () => {
  assert.equal(fareFor(0), TAXI.minimum);
  assert.equal(fareFor(2000), 12_000);
  assert.equal(fareFor(5000), 21_000);
  assert.equal(tipFor(21_000, 5), 4000);
  assert.equal(tipFor(21_000, 3), 0);
});
