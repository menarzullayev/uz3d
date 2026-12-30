import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VEHICLES } from '@uz3d/core/physics/vehicles';
import { firstCar, picker } from '../../src/vehicles/drive.ts';

test('a stored car is taken only if there is such a car; the address comes first', () => {
  assert.equal(firstCar(VEHICLES, null, null), 'cobalt');
  assert.equal(firstCar(VEHICLES, null, 'matiz'), 'matiz');
  assert.equal(firstCar(VEHICLES, 'damas', 'matiz'), 'damas');
  for (const junk of ['', 'tank', 'constructor', '__proto__', '{"a":1}'])
    assert.equal(firstCar(VEHICLES, junk, junk), 'cobalt', junk);
});

test('no other car is taken or remembered before one drives', () => {
  const taken: string[] = [],
    kept: string[] = [];
  let phase = 'still';
  const pick = picker(
    { damas: {}, cobalt: {} },
    () => phase,
    (k) => taken.push(k) > 0,
    (k) => kept.push(k),
  );
  for (phase of ['still', 'living', 'asking', 'boarding', 'flying']) assert.equal(pick('damas'), false);
  assert.deepEqual([taken, kept], [[], []]);
  phase = 'driving';
  assert.equal(pick('damas'), true);
  assert.deepEqual([taken, kept], [['damas'], ['damas']]);
});
