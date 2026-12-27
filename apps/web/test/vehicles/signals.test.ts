// Where the poles of the traffic lights stand.
import assert from 'node:assert/strict';
import test from 'node:test';
import { heads, type LightTile } from '../../src/vehicles/signals.ts';

const road = (a: string, b: string, line: number[], lanes: [number, number]) => ({
  id: `${a}:${b}`,
  nodes: [a, b] as [string, string],
  line,
  y: [1, 2],
  width: 7,
  lanes,
  kind: 'primary',
  speed: 60,
});

test('a pole at the right-hand kerb of each road that leads through a light into the crossing', () => {
  const tile: LightTile = {
    // West of the crossing a two-way street with a stop line, north and south plain streets, east a one-way going out.
    roads: [
      road('w', 'line', [0, 100, 80, 100], [1, 1]),
      road('line', 'c', [80, 100, 100, 100], [1, 1]),
      road('c', 'n', [100, 100, 100, 0], [1, 1]),
      road('c', 's', [100, 100, 100, 200], [1, 1]),
      road('c', 'e', [100, 100, 200, 100], [2, 0]),
    ],
    signals: ['line', 'c'],
  };
  const out = heads([{ x: 1000, z: 0, tile }]);
  const at = out.map((h) => `${Math.round(h.x)},${Math.round(h.z)} ${Math.round((h.yaw * 180) / Math.PI)}`).sort();
  assert.deepEqual(
    at,
    [
      // At the crossing: from the stop line's side (heading east), from the north and from the south.
      '1096,100 0',
      '1100,104 90',
      '1104,100 180',
      // At the stop line, heading east: right of travel is south. Nothing for who leaves westwards.
      '1080,104 90',
    ].sort(),
  );
  assert.ok(out.every((h) => h.y === 2.2 || h.y === 1.2));
});
