import assert from 'node:assert/strict';
import test from 'node:test';
import { bang, firing, motorOf, revs } from '../../src/audio/engine.ts';

test('the motor climbs through the gears and drops a little at each shift', () => {
  assert.deepEqual(revs(0, 'petrol'), { rpm: 850, gear: 1 });
  let before = revs(0, 'petrol');
  for (let v = 0.5; v <= 60; v += 0.5) {
    const now = revs(v, 'petrol');
    assert.ok(now.gear >= before.gear);
    assert.ok(now.gear === before.gear ? now.rpm >= before.rpm : now.rpm < before.rpm, `at ${v} m/s`);
    before = now;
  }
  assert.equal(revs(99, 'petrol').rpm, 5800);
  assert.deepEqual(revs(-4, 'petrol'), revs(4, 'petrol'));
});

test('a diesel turns slower than petrol and an electric motor follows the wheels', () => {
  for (const v of [0, 8, 20, 35]) assert.ok(revs(v, 'diesel').rpm < revs(v, 'petrol').rpm);
  assert.equal(revs(0, 'electric').rpm, 0);
  assert.equal(revs(20, 'electric').rpm, 2 * revs(10, 'electric').rpm);
  assert.deepEqual([motorOf('cobalt'), motorOf('man'), motorOf('songplus')], ['petrol', 'diesel', 'electric']);
  assert.equal(firing(3000), 100);
  assert.equal(motorOf('solenne'), 'v12');
  assert.equal(firing(3000, 'v12'), 300);
  assert.ok(revs(18, 'v12').rpm > revs(18, 'petrol').rpm);
});

test('only a hit bangs, braking does not', () => {
  const frame = 1 / 60;
  assert.equal(bang(20, 20 - 11 * frame, frame), 0);
  assert.equal(bang(10, 12, frame), 0);
  assert.equal(bang(20, 5, 0), 0);
  assert.equal(bang(20, 14, frame), 0.4);
  assert.equal(bang(40, 0, frame), 1);
});
