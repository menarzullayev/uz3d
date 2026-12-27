import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Building } from '../src/merge.ts';
import { hang } from '../src/signs.ts';

const house = (ring: number[]) => ({ id: 'w1', base: 0, height: 9, from: 0, rings: [ring] }) as unknown as Building;
// 20 m along the street, 10 m deep; the street runs along its south side (z grows southwards).
const shop = house([0, 0, 20, 0, 20, 10, 0, 10]);
const street = [-10, 16, 30, 16];

test('a sign hangs on the wall that looks at the street, faces it, and keeps clear of its neighbour', () => {
  const [first, second] = hang(
    [
      [10, 5, 'Korzinka', 0],
      [10, 5, 'Safia', 1],
    ],
    [shop],
    [street],
    () => 0,
  );
  assert.deepEqual(first, [10, 3, 10, 0, 1, 3.6, 'Korzinka', 0]);
  assert.equal(second[2], 10);
  assert.ok(Math.abs(second[0] - first[0]) >= (first[5] + second[5]) / 2);
});

test('the same outline drawn the other way round hangs the sign on the same wall', () => {
  const other = house([0, 10, 20, 10, 20, 0, 0, 0]);
  assert.deepEqual(hang([[10, 5, 'Safia', 0]], [other], [street], () => 0)[0].slice(2, 5), [10, 0, 1]);
});

test('no sign on a wall another house stands against, nor far from every house', () => {
  const annexe = house([0, 10, 20, 10, 20, 14, 0, 14]);
  const [sign] = hang([[10, 8, 'Safia', 0]], [shop, annexe], [street], () => 0);
  assert.equal(sign[2], 14);
  assert.deepEqual(
    hang([[200, 200, 'Safia', 0]], [shop], [street], () => 0),
    [],
  );
});
