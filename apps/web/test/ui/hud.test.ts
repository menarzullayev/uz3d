import assert from 'node:assert/strict';
import test from 'node:test';
import { clockText, toEdge, toMap } from '../../src/ui/minimap.ts';
import { thumbKeys } from '../../src/ui/stick.ts';

test('one thumb: hold is gas, slide steers, pull down brakes', () => {
  assert.deepEqual(thumbKeys(0, 0), ['w']);
  assert.deepEqual(thumbKeys(10, -30), ['w']);
  assert.deepEqual(thumbKeys(-40, 0), ['w', 'a']);
  assert.deepEqual(thumbKeys(40, 20), ['w', 'd']);
  assert.deepEqual(thumbKeys(0, 80), ['s']);
  assert.deepEqual(thumbKeys(-40, 80), ['s', 'a']);
});

test('the map has forward at the top and the left side on the left', () => {
  const near = (got: number[], want: number[]) =>
    assert.deepEqual(
      got.map((v) => Math.round(v) + 0),
      want,
    );
  near(toMap(0, 10, 0, 1), [0, -10]); // ahead
  near(toMap(10, 0, 0, 1), [-10, 0]); // to the left, where a growing yaw turns
  near(toMap(10, 0, Math.PI / 2, 2), [0, -20]); // ahead again, after turning left
  near(toEdge([300, -150], 60), [60, -30]);
  near(toEdge([5, 5], 60), [5, 5]);
});

test("the city's hour reads as a clock", () => {
  assert.deepEqual([0, 6, 21 + 40 / 60, 23.9999, 24].map(clockText), ['00:00', '06:00', '21:40', '23:59', '00:00']);
});
