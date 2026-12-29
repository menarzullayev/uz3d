import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VEHICLES } from '@uz3d/core/physics/vehicles';
import { firstCar } from '../../src/vehicles/drive.ts';

test('a stored car is taken only if there is such a car; the address comes first', () => {
  assert.equal(firstCar(VEHICLES, null, null), 'cobalt');
  assert.equal(firstCar(VEHICLES, null, 'matiz'), 'matiz');
  assert.equal(firstCar(VEHICLES, 'damas', 'matiz'), 'damas');
  for (const junk of ['', 'tank', 'constructor', '__proto__', '{"a":1}'])
    assert.equal(firstCar(VEHICLES, junk, junk), 'cobalt', junk);
});
