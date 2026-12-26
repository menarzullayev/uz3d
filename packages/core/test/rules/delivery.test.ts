import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FRAGILE, fareFor, playEvent, TARIFF } from '../../src/rules/index.ts';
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
  assert.equal(done.fare, fareFor('delivery', change.job.routeM));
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
  assert.ok(offered >= Math.round((TARIFF.delivery.minimum * FRAGILE.pay) / 500) * 500);
});

test('a broken parcel pays nothing', () => {
  const t = load(true);
  // A dart forward, a dead stop, a dart back: each second throws the parcel about.
  for (let i = 0; i < 12 && t.job().state === 'picked_up'; i++) {
    if (i % 2 === 0) t.car.x += i % 4 === 0 ? 12 : -12;
    t.car.speed = 12;
    t.wait(1);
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
  t.wait(t.job().secondsLeft - 200);
  t.drive(t.job().target);
  assert.equal(t.job().state, 'done');
  assert.equal(t.job().tip, 0);
});

test('one job at a time, of either kind', () => {
  const t = town();
  t.command('ask', 'delivery');
  t.command('ask', 'taxi');
  assert.deepEqual(t.refusals(), ['busy']);
});
