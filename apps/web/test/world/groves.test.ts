import assert from 'node:assert/strict';
import test from 'node:test';
import { arrange, spot } from '../../src/world/groves.ts';

const grove = (...x: number[]) => new Map([['plant-elm', new Float32Array(x.flatMap((v) => [v, 0, 0]))]]);

test('near trees get the detail, what does not fit drops a level, and far ones are left out', () => {
  const put: [number, number, number][] = [];
  const counts = arrange([grove(1, 2, 3, 30), grove(90, 500)], 0, 0, [10, 50, 100], [2, 1, 5], (_, level, index, x) =>
    put.push([x, level, index]),
  );
  assert.deepEqual(put, [
    [1, 0, 0],
    [2, 0, 1],
    [3, 1, 0],
    [30, 2, 0],
    [90, 2, 1],
  ]);
  assert.deepEqual(counts.get('plant-elm'), [2, 1, 2]);
});

test('a place always gives the same number between 0 and 1', () => {
  assert.equal(spot(12.3, -45.6), spot(12.3, -45.6));
  assert.ok(Array.from({ length: 100 }, (_, i) => spot(i * 7.3, -i)).every((v) => v >= 0 && v < 1));
});
