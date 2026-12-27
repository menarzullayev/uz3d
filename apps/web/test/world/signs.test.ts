import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choose, type Sign, seat } from '../../src/world/signs.ts';

// Signs on the north side of a street, looking south (z grows southwards).
const sign = (x: number, name: string): Sign => [x, 3, 0, 0, 1, 3, name, 0];
const signs = [sign(0, 'a'), sign(10, 'b'), sign(20, 'c'), sign(500, 'd')];

test('the nearest signs that look at the eye are chosen', () => {
  const names = (z: number, most: number) => choose(signs, 19, z, 70, most).map((s) => s[6]);
  assert.deepEqual(names(10, 2), ['c', 'b']);
  assert.deepEqual(names(10, 9), ['c', 'b', 'a']);
  assert.deepEqual(names(-10, 9), []);
});

test('a sign that stays keeps its slot, and only changed slots are lettered again', () => {
  const slots: (Sign | undefined)[] = new Array(3);
  assert.deepEqual(seat(slots, [signs[0], signs[1]]), [0, 1]);
  assert.deepEqual(seat(slots, [signs[1], signs[2]]), [0]);
  assert.deepEqual(
    [...slots].map((s) => s?.[6]),
    ['c', 'b', undefined],
  );
  assert.deepEqual(seat(slots, [signs[2]]), [1]);
});
