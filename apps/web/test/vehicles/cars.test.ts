import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Pose } from '@uz3d/core/physics';
import type { Remote } from '../../src/net/index.ts';
import { createCars, isMine } from '../../src/vehicles/cars.ts';

const pose = (x: number) => ({ p: [x, 0, 0] }) as unknown as Pose;
const other = (id: number, x: number) => ({ id, x }) as unknown as Remote;

test("the states are this frame's cars, one's own first, and do not change later", () => {
  const live = [other(1, 10)];
  const cars = createCars(() => live);
  assert.deepEqual(cars.service.states(), [other(1, 10)]); // before there is a car of one's own
  cars.mine(pose(5), 2);
  const kept = cars.service.states();
  live[0]!.x = 99;
  assert.equal(kept.length, 2);
  assert.ok(isMine(kept[0]!) && kept[0].pose.p[0] === 5 && kept[0].flags === 2);
  assert.equal((kept[1] as Remote).x, 10);
});

test('what is shown is drawn in place of the live cars until it is put away', () => {
  const cars = createCars(() => [other(1, 10)]);
  cars.mine(pose(5), 0);
  const then = cars.service.states();
  cars.service.show(then);
  assert.equal(cars.mine(pose(50), 1).pose.p[0], 5);
  assert.deepEqual(cars.shown?.others, [other(1, 10)]);
  cars.service.show();
  assert.equal(cars.mine(pose(51), 1).pose.p[0], 51);
  assert.equal(cars.shown, undefined);
});
