import assert from 'node:assert/strict';
import test from 'node:test';
import type { Road } from '../src/lift.ts';
import { clearWay, entranceCircles, NAMED } from '../src/ways.ts';

const way = (line: number[], y = line.filter((_, i) => i % 2 === 0).map(() => 0), width = 2) =>
  ({ id: '1:0', line, y, width, drive: false }) as Road;
const round = (pieces: Road[]) => pieces.map((p) => p.line.map((v) => Math.round(v * 10) / 10));

test('a way through an entrance is cut in two, and the heights follow', () => {
  const pieces = clearWay(way([-20, 0, 20, 0], [0, 40]), [[0, 0, 4]]);
  assert.deepEqual(round(pieces), [
    [-20, 0, -4, 0],
    [4, 0, 20, 0],
  ]);
  assert.deepEqual(
    pieces.map((p) => p.y),
    [
      [0, 16],
      [24, 40],
    ],
  );
});

test('the paving counts, not the line: a way beside an entrance is cut only if its width reaches it', () => {
  const beside = way([-20, 5.1, 20, 5.1]);
  assert.equal(clearWay(beside, [[0, 0, 4]])[0], beside);
  assert.equal(clearWay(way([-20, 4.5, 20, 4.5]), [[0, 0, 4]]).length, 2);
});

test('a way that ends in an entrance stops before it; bends outside it stay in one piece', () => {
  assert.deepEqual(round(clearWay(way([-20, 0, -10, 0, 1, 0]), [[0, 0, 4]])), [[-20, 0, -10, 0, -4, 0]]);
  assert.deepEqual(clearWay(way([-2, 0, 2, 0]), [[0, 0, 4]]), []);
  assert.equal(clearWay(way([-20, 0, -10, 0, -10, 30]), [[-10, 0, 3]]).length, 2);
});

test('an entrance with a model of its own gets its outline, not the circle of the plain pavilion', () => {
  const circles = entranceCircles([-1310.6, 681.9, 0, 0]);
  assert.deepEqual(circles, [...NAMED, [0, 0, 3.9]]);
});
