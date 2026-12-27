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

test('on a bridge, a ramp and in a tunnel the strip keeps to the road, not to the terrain', () => {
  /** The height at z 16 of a way 32 m long with the road at `road` over terrain at `ground` (LIFT, 0.2, is the drawn road's). */
  const at = (ground: number, road: number) => {
    const p = ribbon([0, 0, 0, 32], 2, () => ground, 0, [road, road]).getAttribute('position');
    return +(p.getY(0) - 0.3).toFixed(2);
  };
  assert.equal(at(0, 6), 6.2, 'a bridge');
  assert.equal(at(0, 1.5), 1.7, 'a ramp, which terrain alone would hide it under');
  assert.equal(at(6, 0), 0.2, 'a tunnel');
  assert.equal(at(5, 4.5), 5, 'on the ground, where the samples are a little low, the terrain is followed');
});

test('where the terrain has not come yet the road still says how high the strip is', () => {
  const p = ribbon([0, 0, 0, 32], 2, () => undefined, 0, [8, 8]).getAttribute('position');
  assert.equal(+(p.getY(0) - 0.3).toFixed(2), 8.2);
});
