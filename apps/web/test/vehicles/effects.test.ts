import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signs } from '../../src/vehicles/effects.ts';

/** A car heading along +z at `speed`, `dt` later going at `later`, and `left` m to the side. */
const step = (speed: number, later: number, braking = false, left = 0, dt = 0.12) =>
  signs({ x: 0, z: 0, yaw: 0, speed }, { x: left, z: ((speed + later) / 2) * dt, yaw: 0, speed: later }, dt, braking);

test('what the wheels do is read from how a car moved', () => {
  assert.deepEqual(step(15, 15), { slide: false, lock: false, launch: false, hit: false });
  assert.equal(step(20, 18.9, true).lock, true, 'braking hard at speed');
  assert.equal(step(20, 19.7, true).lock, false, 'braking gently, as the traffic does');
  assert.equal(step(1, 2, false).launch, true, 'away from standing with a jerk');
  assert.equal(step(15, 15, false, 0.6).slide, true, 'five metres a second sideways');
  assert.equal(step(20, 12).hit, true, 'no brakes stop a car so fast');
  // Put down somewhere else: nothing was done there.
  assert.deepEqual(step(15, 15, false, 300), { slide: false, lock: false, launch: false, hit: false });
});
