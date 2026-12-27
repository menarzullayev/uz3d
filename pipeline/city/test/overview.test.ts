import assert from 'node:assert/strict';
import test from 'node:test';
import { overview } from '../src/overview.ts';

const road = (kind: string, ...line: number[]) => ({ kind, line, drive: true });

test('pieces that only continue each other are one line of steps, without the points on a straight', () => {
  const out = overview([road('primary', 0, 0, 40, 0, 80, 0), road('primary_link', 80, 80, 80, 0)]);
  assert.equal(out.unit, 4);
  assert.equal(out.roads.length, 1);
  const [rank, x, z, ...steps] = out.roads[0];
  assert.equal(rank, 0);
  // Either way round: two ends, one corner.
  const points = [[x, z]];
  for (let i = 0; i < steps.length; i += 2) points.push([points[i / 2][0] + steps[i], points[i / 2][1] + steps[i + 1]]);
  assert.deepEqual([...points].sort(), [
    [0, 0],
    [20, 0],
    [20, 20],
  ]);
});

test('a junction stays a point, classes do not mix, small streets and footpaths are left out', () => {
  const out = overview([
    road('secondary', 0, 0, 100, 0),
    road('secondary', 100, 0, 200, 0),
    road('secondary', 100, 0, 100, 100),
    road('tertiary', 200, 0, 300, 0),
    road('residential', 0, 0, 0, 500),
    { ...road('primary', 0, 0, 0, 900), drive: false },
  ]);
  assert.deepEqual(out.roads.map((r) => r[0]).sort(), [1, 1, 1, 2]);
});

test('a street that doubles back on itself keeps its far end', () => {
  assert.deepEqual(overview([road('primary', 0, 0, 400, 0, 200, 0)]).roads[0].length, 1 + 3 * 2);
});
