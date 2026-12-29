import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Seen, Snapshot } from '@uz3d/core';
import { Claims, Disagreement, Smoother } from '../../src/net/smooth.ts';

const seen = (x: number, more: Partial<Seen> = {}): Seen => ({
  id: 1,
  x,
  y: 0,
  z: 0,
  yaw: Math.PI / 2,
  speed: 20,
  flags: 0,
  ...more,
});
const snap = (time: number, ...others: Seen[]): Snapshot => ({ time, ack: 0, me: seen(0, { id: 9 }), others });
const near = (a: number, b: number, e: number, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} / ${b}`);

test('uneven arrival, a lost snapshot and a late one still give an even movement', () => {
  const s = new Smoother();
  let rnd = 3;
  const jitter = () => (rnd = (rnd * 16807) % 2147483647) % 60;
  const arrivals: [number, Snapshot][] = [];
  for (let i = 0; i < 90; i++)
    if (i % 17 !== 5) arrivals.push([5000 + i * 66 + 40 + jitter(), snap(i * 66, seen((i * 66 * 20) / 1000))]);
  arrivals.sort((a, b) => a[0] - b[0]);
  let last: number | undefined;
  for (let at = 5000; at < 5000 + 80 * 66; at += 16) {
    while (arrivals.length && arrivals[0][0] <= at) {
      const [t, m] = arrivals.shift()!;
      s.push(m, t);
    }
    const x = s.sample(at)[0]?.x;
    if (at > 6500) {
      near(x - last!, 0.32, 0.16, `step at ${at}`);
      near(x, ((at - 5000 - 40 - 150) * 20) / 1000, 0.6, `place at ${at}`);
    }
    last = x;
  }
});

test('turning goes the short way round, a jump is not drawn as a flight', () => {
  const s = new Smoother();
  s.push(snap(1000, seen(0, { yaw: 3.1, speed: 0 }), seen(0, { id: 2 })), 1000);
  s.push(snap(1100, seen(0, { yaw: -3.1, speed: 0 }), seen(500, { id: 2 })), 1100);
  const [a, b] = s.sample(1200);
  near(Math.abs(a.yaw), Math.PI, 0.01);
  assert.equal(b.x, 500);
});

test('silence carries on for a quarter of a second, then stands still', () => {
  const s = new Smoother();
  s.push(snap(1000, seen(0)), 1000);
  near(s.sample(1250)[0].x, 2, 0.01);
  near(s.sample(9000)[0].x, 5, 0.01);
});

test('who has left is not drawn; a restarted server begins again', () => {
  const s = new Smoother();
  assert.deepEqual(s.sample(0), []);
  s.push(snap(100_000, seen(0), seen(3, { id: 2 })), 100);
  s.push(snap(100_066, seen(0)), 166);
  assert.deepEqual(
    s.sample(300).map((o) => o.id),
    [1],
  );
  s.push(snap(50, seen(7)), 400);
  assert.equal(s.sample(550)[0].x, 7);
});

test('a claim the server did not accept is noticed', () => {
  const c = new Claims();
  c.add(1, 10, 0);
  c.add(2, 200, 0);
  assert.equal(c.error(1, 10, 0), 0);
  assert.equal(c.error(2, 10, 0), 190);
  assert.equal(c.error(77, 0, 0), 0);
  for (let i = 3; i < 200; i++) c.add(i, 0, 0);
  assert.equal(c.error(2, 10, 0), 0, 'old claims are forgotten');
});

test('a disagreement about being on foot counts only when it lasts', () => {
  const d = new Disagreement(3000);
  assert.ok(!d.lasted(true, false, 0));
  assert.ok(!d.lasted(true, false, 2999));
  assert.ok(!d.lasted(true, true, 3500), 'agreed meanwhile');
  assert.ok(!d.lasted(false, true, 4000));
  assert.ok(d.lasted(false, true, 7001));
  assert.ok(!d.lasted(false, true, 7100), 'told once, then counted anew');
});

/** The jumps (changes of the step from one frame to the next, m) of a weaving, braking car seen over a real network. */
function jumps(every: (t: number) => number, late: number) {
  const car: Seen[] = [];
  for (let ms = 0, x = 0, z = 0; ms <= 121_000; ms++) {
    const yaw = 0.5 * Math.sin((ms / 5000) * 2 * Math.PI);
    const speed = 18 + 6 * Math.sin((ms / 8000) * 2 * Math.PI);
    car.push(seen(x, { z, yaw, speed }));
    x += (Math.sin(yaw) * speed) / 1000;
    z += (Math.cos(yaw) * speed) / 1000;
  }
  let r = 7;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const arrive: [number, number][] = [];
  // 80 ms away, up to 20 ms uneven; a late message is sent again by TCP, and what follows waits behind it
  for (let tick = 0, last = 0; tick < 120 * 15; tick++) {
    const t = Math.round((tick * 1000) / 15);
    if (tick % every(t)) continue;
    last = Math.max(last, t + 80 + rnd() * 20 + (rnd() < late ? 200 : 0));
    arrive.push([last, t]);
  }
  const s = new Smoother();
  const out: number[] = [];
  const drawn: Seen[] = [];
  for (let at = 100, n = 0; at < 120_000; at += 1000 / 60) {
    for (; n < arrive.length && arrive[n][0] <= at; n++) s.push(snap(arrive[n][1], car[arrive[n][1]]), arrive[n][0]);
    const p = s.sample(at)[0];
    if (!p) continue;
    drawn.push(p);
    const [c, b, a] = drawn.slice(-3).reverse();
    if (a && at > 3000) out.push(Math.hypot(c.x - 2 * b.x + a.x, c.z - 2 * b.z + a.z));
  }
  out.sort((a, b) => a - b);
  return { p95: out[Math.floor(out.length * 0.95)], most: out.at(-1)! };
}

test('half as many snapshots, 80 ms away and 2 % of them late: a car alongside jumps no more', () => {
  const full = jumps(() => 1, 0.02);
  const half = jumps(() => 2, 0.02);
  assert.ok(full.p95 < 0.015 && full.most < 0.2, JSON.stringify(full));
  assert.ok(half.p95 < 0.02 && half.most < 0.1, JSON.stringify(half));
});

test('a server changing its rate is not seen as a jump', () => {
  const swing = jumps((t) => (Math.floor(t / 10_000) % 2 ? 2 : 1), 0);
  assert.ok(swing.most < 0.06, JSON.stringify(swing));
});
