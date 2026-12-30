// Where a newcomer is put: on the street asked for, in their own lane, facing the way they will drive.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCENE_CARS } from '@uz3d/core';
import { isNew, sceneSpotsOn, spotOn } from '../../src/play/index.ts';

const street = (lanes: [number, number]) => [{ drive: true, lanes, line: [0, 0, 0, 100], y: [2, 4], width: 12 }];

test('the lane of the way one faces, a little above the road', () => {
  // Facing +z, the right hand is towards -x.
  assert.deepEqual(spotOn(street([1, 1]), { x: 1, z: 50, yaw: 0.1 })!.map(Math.round), [-3, 4, 50, 0]);
  assert.deepEqual(spotOn(street([1, 1]), { x: 1, z: 50, yaw: 3 })!.map(Math.round), [3, 4, 50, 3]);
});

test('never against a one-way street, and nothing where no street is near', () => {
  assert.equal(spotOn(street([1, 0]), { x: 0, z: 50, yaw: 3 }), undefined);
  assert.equal(spotOn(street([1, 1]), { x: 80, z: 50, yaw: 0 }), undefined);
});

test('at the place the visit opened at the car stands to the centimetre as in the picture, on the street under it', () => {
  const { x, z, yaw } = SCENE_CARS.tower;
  const under = { drive: true, lanes: [1, 1] as [number, number], line: [x + 3, z - 50, x + 3, z + 50], y: [30, 32] };
  assert.deepEqual(sceneSpotsOn([under]), { tower: [x, 31.7, z, yaw] }, 'and nothing where there is no street');
});

test('new until something has been earned or done', () => {
  assert.equal(isNew(undefined), true);
  assert.equal(isNew({ balance: 0 }), true);
  assert.equal(isNew({ done: ['taxi'] }), false);
});
