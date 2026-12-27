import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ribbon } from '../../src/play/ribbon.ts';

/** Heights of the strip by z, without the third of a metre it floats. */
function heights(line: number[], height: (x: number, z: number) => number | undefined, start?: number) {
  const p = ribbon(line, 2, height, start).getAttribute('position');
  return new Map(Array.from({ length: p.count }, (_, i) => [Math.round(p.getZ(i)), +(p.getY(i) - 0.3).toFixed(3)]));
}

test('the route follows the ground between the points of the line', () => {
  const at = heights([0, 0, 0, 64], (_x, z) => 5 + z / 10);
  assert.deepEqual(
    [...at.keys()].sort((a, b) => a - b),
    [0, 16, 32, 48, 64],
  );
  for (const [z, y] of at) assert.equal(y, 5 + z / 10);
});

test('where the ground is not known yet it goes on as high as it was', () => {
  const at = heights([0, 0, 0, 64], (_x, z) => (z > 20 ? undefined : 7), 3);
  assert.deepEqual([at.get(16), at.get(32), at.get(64)], [7, 7, 7]);
  assert.equal(heights([0, 0, 0, 10], () => undefined, 3).get(10), 3);
});

test('no route, no strip; doubled points do no harm', () => {
  assert.equal(ribbon([], 2, () => 0).getAttribute('position').count, 0);
  assert.equal(ribbon([1, 1, 1, 1, 5, 1], 2, () => 0).getAttribute('position').count, 6);
});
