import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARROW_CORNERS, ARROWS, chevrons, ribbon } from '../../src/play/ribbon.ts';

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

test('arrows lie ahead of the car, fade out in the distance and flow on', () => {
  const position = new Float32Array(ARROW_CORNERS * 3);
  const colour = new Float32Array(ARROW_CORNERS * 4);
  /** How far along a straight way (up z) each arrow's tip is, and how strong it is drawn. */
  const arrows = (z: number, seconds: number, end = 500) => {
    const n = chevrons([0, 0, 0, end], { x: 2, z }, seconds, () => 0, 0, undefined, position, colour);
    assert.equal(n % 12, 0);
    return Array.from({ length: n / 12 }, (_, i) => ({ z: position[i * 36 + 2], alpha: colour[i * 48 + 3] }));
  };
  const still = arrows(100, 0);
  assert.equal(still[0].alpha, 0, 'comes in under the bonnet');
  assert.ok(still.every((a) => a.z >= 100 && a.z <= 100 + ARROWS.far + ARROWS.width));
  assert.equal(still[1].alpha, 1);
  assert.ok(still.at(-1)!.alpha < 0.2, 'the farthest is almost gone');
  const later = arrows(100, 0.2);
  assert.ok(Math.abs(later[0].z - still[0].z - 0.2 * ARROWS.speed) < 1e-3, 'they move on');
  assert.ok(arrows(100, 1000).length <= ARROW_CORNERS / 12);
  assert.ok(
    arrows(100, 0, 110).every((a) => a.z <= 110 + ARROWS.width),
    'none past the end of the way',
  );
  assert.equal(
    chevrons([], { x: 0, z: 0 }, 0, () => 0, 0, undefined, position, colour),
    0,
  );
});
