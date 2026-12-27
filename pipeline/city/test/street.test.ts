import assert from 'node:assert/strict';
import test from 'node:test';
import type { Point } from '../src/mesh.ts';
import { junctions, stripes, trim } from '../src/street.ts';

test('kerbs stop before a junction and not where a road merely goes on', () => {
  const road = (a: string, b: string, width: number, drive = true) => ({ a, b, width, drive });
  const stop = junctions([road('1', '2', 6), road('2', '3', 6), road('2', '4', 14), road('3', '5', 7)]);
  assert.deepEqual([...stop], [['2', 8]]);
  assert.equal(junctions([road('1', '2', 6), road('2', '3', 6), road('2', '4', 2, false)]).size, 0);
});

test('a line is shortened from both ends along its bends', () => {
  const line: Point[] = [
    [0, 0, 0],
    [10, 1, 0],
    [10, 2, 10],
  ];
  assert.deepEqual(trim(line, 4, 5), [
    [4, 0.4, 0],
    [10, 1, 0],
    [10, 1.5, 5],
  ]);
  assert.deepEqual(trim(line, 0, 0), line);
  assert.deepEqual(trim(line, 12, 8), []);
});

test('zebra bars fill the width of the road, lying along it', () => {
  const bars = stripes([100, 50, 1, 0, 7]);
  assert.equal(bars.length, 6);
  const xs = bars.flat().map((p) => p[0]);
  const zs = bars.flat().map((p) => p[2]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [98.5, 101.5]);
  assert.deepEqual([Math.min(...zs), Math.max(...zs)], [47.25, 52.75]);
  assert.deepEqual(stripes([0, 0, 0, 1, 1]), []);
});
