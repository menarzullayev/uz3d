import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Road } from '../src/lift.ts';
import type { Building } from '../src/merge.ts';
import { logicWall, startPoint } from '../src/tiles.ts';
import { atGate, posts, trespass, type Wall, yardWalls } from '../src/walls.ts';

const way = (kind: string, line: number[], width: number, drive = true) => ({ kind, line, width, drive }) as Road;
const street = way('residential', [0, 0, 300, 0], 6);
// Houses south of the street, standing back from it.
const house = (i: number) =>
  ({ id: `w${i}`, kind: 'house', rings: [[i * 12, 10, i * 12 + 8, 10, i * 12 + 8, 18, i * 12, 18]] }) as Building;
const houses = Array.from({ length: 25 }, (_, i) => house(i));
const nothing = { areas: [], spots: [] };
const span = (w: Wall) => [Math.min(w.line[0], w.line.at(-2)!), Math.max(w.line[0], w.line.at(-2)!)];

test('most houses of a side street have a wall before them, some with a gate, of several heights and colours', () => {
  const walls = yardWalls([street], houses, [], nothing);
  // Along the street at 5.4; where a wall ends it turns back towards its house, 4 to 6 m.
  assert.ok(walls.every((w) => w.line.every((v, i) => !(i % 2) || (v >= 5.4 && v <= 11.4))));
  const returns = walls.filter((w) => w.line[1] !== w.line.at(-1));
  assert.ok(returns.length > 5 && returns.every((w) => w.line.at(-1)! - w.line[1] >= 2));
  const metres = walls.reduce((sum, w) => sum + span(w)[1] - span(w)[0], 0);
  assert.ok(metres > 150 && metres < 260, `${metres} m of 300`);
  assert.ok(walls.some((w) => w.gate) && new Set(walls.map((w) => w.tone)).size > 3);
  assert.ok(new Set(walls.filter((w) => !w.gate).map((w) => w.height)).size > 2);
  assert.equal(trespass(walls, [street]), 0);
});

test('no wall on a main street; none across a footway, water, a stop or a door', () => {
  assert.equal(yardWalls([way('primary', street.line, 6)], houses, [], nothing).length, 0);
  const path = way('footway', [60, -20, 60, 20], 2, false);
  const water = [[[90, 2, 110, 2, 110, 8, 90, 8]]];
  const walls = yardWalls([street, path], houses, [], { areas: water, spots: [[150, 4, 6]] });
  for (const [from, to] of walls.map(span)) {
    assert.ok(to <= 58.4 || from >= 61.6, `over the path: ${from}-${to}`);
    assert.ok(to <= 89.5 || from >= 110.5, `in the water: ${from}-${to}`);
    assert.ok(to <= 144.5 || from >= 155.5, `on the stop: ${from}-${to}`);
  }
  assert.equal(trespass(walls, [street, path]), 0);
});

test('a wall of the map stays, opens where a road runs and here and there, and ours keep away from it', () => {
  const barriers = [{ line: [0, 7, 300, 7], height: 1.2, kind: 1 }];
  const crossroad = way('service', [120, -30, 120, 30], 4);
  const walls = yardWalls([street, crossroad], houses, barriers, nothing);
  assert.ok(
    walls.every((w) => w.kind === 1 && w.line.every((v, i) => !(i % 2) || v === 7)),
    'ours would be at 5.4',
  );
  assert.ok(walls.length >= 5 && walls.every((w) => span(w)[1] <= 116 || span(w)[0] >= 124));
  assert.equal(trespass(walls, [street, crossroad]), 0);
});

test('a wall through a carriageway or nearer than a metre to it is counted', () => {
  const at = (line: number[]) => trespass([{ line, height: 2, tone: 0 }], [street]);
  assert.equal(at([100, -10, 100, 10]), 1);
  assert.equal(at([0, 3.9, 200, 3.9]), 1);
  assert.equal(at([0, 4.1, 200, 4.1]), 0);
});

test('the logic tells a gate from a wall and a fence', () => {
  const wall = { line: [260, 4, 263.004, 4], height: 2, tone: 0 };
  assert.deepEqual(logicWall(wall, 256, 0), { line: [4, 4, 7, 4], height: 2, kind: undefined });
  assert.equal(logicWall({ ...wall, gate: true }, 256, 0).kind, 2);
  assert.equal(logicWall({ ...wall, kind: 1 }, 256, 0).kind, 1);
});

test('the ground before a gate is kept clear, beside a plain wall it is not', () => {
  const before = atGate([
    { line: [0, 0, 3, 0], height: 2, gate: true, tone: 0 },
    { line: [20, 0, 23, 0], height: 2, tone: 0 },
  ]);
  assert.ok(before(1.5, -2) && before(1.5, 2) && before(5, 0));
  assert.ok(!before(1.5, -3) && !before(6, 0) && !before(21.5, -0.8));
});

test('posts stand at the open ends and corners of yard walls, not where a wall goes on nor on fences', () => {
  const found = posts([
    { line: [0, 0, 5, 0], height: 2, tone: 0 },
    { line: [5, 0, 9, 0], height: 2.3, gate: true, tone: 0 },
    { line: [9, 0, 9, 4], height: 2, tone: 0 },
    { line: [20, 0, 25, 0], height: 1, kind: 1, tone: 0 },
  ]);
  assert.deepEqual(
    found.map(([x, z, , , height]) => [x, z, height]).sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    [
      [0, 0, 2], // an open end
      [9, 0, 2.3], // a corner, as high as the higher wall
      [9, 4, 2], // the other open end
    ],
  );
});

test('a drive starts on a long wide street near the centre, not on a narrow or a far one', () => {
  const found = startPoint([
    { p: [10, 0, 10, 300], width: 4 },
    { p: [950, 0, 950, 300], width: 20 },
    { p: [100, 0, 100, 40], width: 12 },
    { p: [0, 50, 200, 50], width: 14 },
  ]);
  assert.deepEqual(found, { x: 6, z: 50, yaw: 1.57 });
  assert.equal(startPoint([]), undefined);
});
