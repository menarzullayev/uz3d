// The pool of cars the player's car can hit.
import assert from 'node:assert/strict';
import test from 'node:test';
import { type Solid, solidCars } from '../../src/vehicles/solid.ts';

const car = (id: number, x: number, length = 2.2): Solid => {
  const at = new Float32Array(16);
  at[12] = x;
  return { id, at, half: [0.9, 1.5, length], speed: -id };
};

test('connected, the near cars of the server take the place of the painted ones and keep their slots', () => {
  const painted = { count: 2, matrices: new Float32Array(32) };
  painted.matrices[12] = 5;
  painted.matrices[28] = 7;
  const pool = solidCars(painted, new Float32Array([1, 1, 2, 1, 1, 2]));
  const near = () =>
    Array.from({ length: pool.count }, (_, k) => k)
      .filter((k) => pool.matrices[k * 16 + 12] < 1e8)
      .map((k) => [k, pool.matrices[k * 16 + 12], Math.round(pool.size[k * 3 + 2] * 10) / 10]);

  pool.alone();
  assert.deepEqual(near(), [
    [0, 5, 2],
    [1, 7, 2],
  ]);
  pool.connected([car(1, 10), car(2, 20, 5.8), car(3, 100)], 0, 0);
  assert.deepEqual(near(), [
    [0, 10, 2.2],
    [1, 20, 5.8],
  ]);
  // The first one leaves: the second stays where it was, and a newcomer takes the free slot.
  pool.connected([car(2, 19, 5.8), car(4, 12)], 0, 0);
  assert.deepEqual(near(), [
    [0, 12, 2.2],
    [1, 19, 5.8],
  ]);
  assert.equal(pool.hidden[12], 1e9);
  assert.deepEqual([...pool.ids.slice(0, 2)], [4, 2]);
  assert.deepEqual([...pool.speeds.slice(0, 2)], [-4, -2]);
  pool.alone();
  assert.deepEqual([...pool.speeds.slice(0, 2)], [0, 0]);
  assert.equal(near().length, 2);
});
