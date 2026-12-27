import assert from 'node:assert/strict';
import test from 'node:test';
import type { Road } from '../src/lift.ts';
import { encodeRoads, readRoads } from '../src/roadfile.ts';

const road = (id: string, more: Partial<Road>) =>
  ({
    id,
    a: '1',
    b: '2',
    line: [0, 0, 10.5, -3],
    y: [1, 2],
    lanes: [1, 0],
    width: 6,
    speed: 60,
    kind: 'residential',
    drive: true,
    bridge: false,
    tunnel: false,
    ...more,
  }) as Road;

test('the drivable roads come back as they went in, the footpaths are left out', () => {
  const graph = {
    roads: [
      road('7:0', {}),
      road('8:0', { drive: false }),
      road('9:1', {
        a: '2',
        b: '12345678901',
        line: [10.5, -3, 20, -3, 30, 5],
        y: [2, 3, 4],
        lanes: [2, 2],
        width: 14,
        speed: 70,
        kind: 'primary',
        bridge: true,
      }),
    ],
    turns: [['7:0', '2', '9:1', 'no']] as [string, string, string, 'no'][],
    signals: ['2'],
  };
  const back = readRoads(encodeRoads(graph));
  assert.deepEqual(back.turns, graph.turns);
  assert.deepEqual(back.signals, graph.signals);
  const plain = back.roads.map((r) => ({ ...r, line: [...r.line], y: [...r.y] }));
  assert.deepEqual(plain, [graph.roads[0], graph.roads[2]]);
});

test('a file that is not whole or not ours is refused, and one that starts askew is read', () => {
  const bytes = encodeRoads({ roads: [road('7:0', {})], turns: [], signals: [] });
  assert.throws(() => readRoads(bytes.subarray(0, bytes.length - 1)), /cut short/);
  assert.throws(() => readRoads(new Uint8Array(12)), /not a road file/);
  const askew = new Uint8Array(bytes.length + 1);
  askew.set(bytes, 1);
  assert.equal(readRoads(askew.subarray(1)).roads[0].line[2], 10.5);
});
