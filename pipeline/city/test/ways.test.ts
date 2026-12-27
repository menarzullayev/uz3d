import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Road } from '../src/lift.ts';
import { doorSteps, outlines } from '../src/tiles.ts';
import { clearWay, entranceRings, hull, type Ring } from '../src/ways.ts';

const way = (line: number[], y = line.filter((_, i) => i % 2 === 0).map(() => 0), width = 2) =>
  ({ id: '1:0', line, y, width, drive: false }) as Road;
const round = (pieces: Road[]) => pieces.map((p) => p.line.map((v) => Math.round(v * 10) / 10));
/** 8 x 8 m round a place. */
const box = (x: number, z: number): Ring => [
  [x - 4, z - 4],
  [x + 4, z - 4],
  [x + 4, z + 4],
  [x - 4, z + 4],
];

test('a way through an outline is cut at its edges, and the heights follow', () => {
  const pieces = clearWay(way([-20, 0, 20, 0], [0, 40]), [box(0, 0)]);
  assert.deepEqual(round(pieces), [
    [-20, 0, -4, 0],
    [4, 0, 20, 0],
  ]);
  assert.deepEqual(
    pieces.map((p) => p.y),
    [
      [0, 16],
      [24, 40],
    ],
  );
});

test('the paving counts, not the line: a way beside an outline is cut only if its width reaches it', () => {
  const beside = way([-20, 5.1, 20, 5.1]);
  assert.equal(clearWay(beside, [box(0, 0)])[0], beside);
  assert.equal(clearWay(way([-20, 4.5, 20, 4.5]), [box(0, 0)]).length, 2);
  // Just as wide as the outline: its corners lie on the edges of the paving.
  assert.equal(clearWay(way([-20, 0, 20, 0], [0, 0], 8), [box(0, 0)]).length, 2);
  // A wide way that comes head on stops at the edge, not half a width before it.
  assert.deepEqual(round(clearWay(way([-20, 0, 0, 0], [0, 0], 6), [box(0, 0)])), [[-20, 0, -4, 0]]);
});

test('a way that ends inside stops at the edge; bends outside stay in one piece', () => {
  assert.deepEqual(round(clearWay(way([-20, 0, -10, 0, 1, 0]), [box(0, 0)])), [[-20, 0, -10, 0, -4, 0]]);
  assert.deepEqual(clearWay(way([-2, 0, 2, 0]), [box(0, 0)]), []);
  assert.equal(clearWay(way([-20, 0, -10, 0, -10, 30]), [box(-10, 0)]).length, 2);
});

test('the hull of walls keeps the outer corners only, in order', () => {
  const corners = hull([...box(0, 0), [0, 0], [4, 0], [1, -2]]);
  assert.equal(corners.length, 4);
  assert.equal(clearWay(way([-20, 0, 20, 0]), [corners]).length, 2);
});

test('an entrance with a model of its own gets its outline, not the circle of the plain pavilion', () => {
  const named = box(0, 0);
  const rings = entranceRings([3, 1, 100, 0], [named]);
  assert.equal(rings.length, 2);
  assert.equal(rings[0], named);
  assert.equal(
    round(clearWay(way([80, 0, 120, 0]), rings))
      .map((l) => l.join())
      .join(' '),
    '80,0,96,0 104,0,120,0',
  );
});

test('the station entrances of assets/places give their outlines', () => {
  const rings = outlines(fileURLToPath(new URL('../../../assets/places/', import.meta.url)));
  assert.ok(rings.length > 0 && rings.every((ring) => ring.length >= 4));
});

test('every door of assets/places is a step no footway and no tree comes to', () => {
  const places = fileURLToPath(new URL('../../../assets/places/', import.meta.url));
  const steps = doorSteps(places);
  // Chorsu has two doors and no walls of its own on the street.
  assert.ok(steps.length >= 8 && steps.length % 2 === 0 && steps.every(Number.isFinite));
  assert.ok(steps.includes(-3733) && steps.includes(-1766.8));
});
