import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUS, TARIFF, TOUR } from '../../src/rules/index.ts';
import { town } from './town.ts';

/** Asks for a bus run, drives to the first stop and lets it begin. */
function depot(t: ReturnType<typeof town>) {
  t.wait(5);
  t.command('ask', 'bus');
  assert.equal(t.job().state, 'offered');
  t.command('accept');
  t.drive(t.job().target);
  t.wait(BUS.boardMs / 1000);
  assert.equal(t.job().state, 'picked_up');
}

/** Drives stop after stop, standing long enough at each. */
function run(t: ReturnType<typeof town>, speed: number, pause = 0) {
  while (t.job().state === 'picked_up') {
    const at = t.job().stop;
    t.loiter(pause); // about the streets: standing would be a jam, which the timetable waits for
    t.drive(t.job().target, speed);
    t.wait(BUS.boardMs / 1000);
    assert.ok(t.job().state !== 'picked_up' || t.job().stop === at! + 1, 'one stop further');
  }
}

test('a bus run takes its stops in order, carries people and pays once', () => {
  const t = town();
  depot(t);
  const first = t.job();
  assert.equal(first.stops, TOUR.legs);
  assert.equal(first.stop, 1);
  assert.ok(first.fare >= TARIFF.bus.minimum);
  run(t, 14);
  const done = t.job();
  assert.equal(done.state, 'done');
  assert.equal(done.fuel, undefined, "the city's bus burns the city's fuel");
  assert.ok(done.passengers! >= TOUR.legs - 1 && done.passengers! <= (TOUR.legs - 1) * BUS.crowd);
  assert.equal(done.rating, 5, 'on time at every stop');
  assert.equal(done.earned, done.fare + done.passengers! * BUS.ticket + done.tip!);
  t.wait(30);
  assert.equal(t.me().balance, done.earned);
});

test('a late bus is paid without the tip, and passing a stop is not stopping', () => {
  const t = town();
  depot(t);
  const before = t.job().target;
  t.drive(before, 12, 6);
  assert.equal(t.job().stop, 1, 'rolled past');
  run(t, 14, 100);
  const done = t.job();
  assert.equal(done.state, 'done');
  assert.equal(done.tip, 0);
  assert.equal(done.rating, 1);
});
