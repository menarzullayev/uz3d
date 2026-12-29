// A newcomer finds a passenger waiting straight ahead, and the next work comes after the first pay.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JOB, streetsOf, welcomeJob } from '../../src/rules/index.ts';
import { roads, START, town } from './town.ts';

const wide = streetsOf(roads.map((r) => ({ ...r, wide: true })));
const newcomer = () => town(undefined, undefined, { streets: wide }, []);
const north = { x: 0, z: 0, speed: 0, yaw: 0, moved: START };
const dice = () => {
  let seed = 7;
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
};

test('the passenger and where they go are both near and ahead', () => {
  const random = dice();
  for (let i = 0; i < 50; i++) {
    const job = welcomeJob('taxi', `w${i}`, north, wide, random, START)!;
    const [px, pz] = job.pickup;
    const [dx, dz] = job.dropoff;
    const reach = Math.hypot(px, pz);
    assert.ok(reach >= JOB.welcome.near && reach <= JOB.welcome.far && pz > 0.9 * reach, `${px} ${pz}`);
    const on = Math.hypot(dx - px, dz - pz);
    assert.ok(on >= JOB.welcome.short && on <= JOB.welcome.long && dz - pz > 0.9 * on, `${dx} ${dz}`);
    assert.ok(job.fare > 0);
  }
});

test('a look that finds no point is followed by another', () => {
  let looks = 0;
  const patchy = { ...wide, pick: (...a: Parameters<typeof wide.pick>) => (looks++ % 3 ? wide.pick(...a) : undefined) };
  assert.ok(welcomeJob('taxi', 'w', north, patchy, dice(), START));
});

test('nothing where no street goes on straight ahead', () => {
  const across = streetsOf(roads.filter((_, i) => i % 2 === 0));
  assert.equal(welcomeJob('taxi', 'w', north, across, dice(), START), undefined);
});

test('rolling slowly past the mark is enough, rushing past it is not', () => {
  const t = newcomer();
  t.play.welcome(1, START);
  t.drive(t.job().target, 12, 6);
  assert.equal(t.job().state, 'accepted', 'at 22 km/h');
  t.drive(t.job().target, 12, 2.5);
  assert.equal(t.job().state, 'picked_up', 'at 9 km/h');
});

test('it is there taken, without a clock, once; the next work is offered after the pay, and only once', () => {
  const t = newcomer();
  const way = t.play.welcome(1, START);
  assert.ok(way && way.length >= 4, 'the way of the ride is told');
  assert.deepEqual([t.job().state, t.job().kind, t.job().secondsLeft], ['accepted', 'taxi', undefined]);
  const first = t.sent.filter((e) => e.type === 'job').length;
  assert.equal(t.play.welcome(1, START), undefined);
  assert.equal(t.sent.filter((e) => e.type === 'job').length, first);
  t.drive(t.job().target);
  t.drive(t.job().target);
  assert.equal(t.job().state, 'done');
  assert.ok(t.job().earned! > 0);
  t.wait(2);
  assert.equal(t.job().state, 'done', 'the pay is read first');
  t.wait(3);
  assert.deepEqual([t.job().state, t.job().kind], ['offered', 'delivery']);
  t.command('accept', 'delivery');
  t.drive(t.job().target);
  t.drive(t.job().target);
  assert.equal(t.job().state, 'done');
  t.wait(10);
  assert.equal(t.job().state, 'done');
});

test('who has worked before is met by nothing', () => {
  const t = town(undefined, undefined, { streets: wide }, ['taxi']);
  t.play.welcome(1, START);
  assert.equal(t.sent.filter((e) => e.type === 'job').length, 0);
});
