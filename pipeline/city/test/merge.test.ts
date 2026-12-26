import assert from 'node:assert/strict';
import test from 'node:test';
import { toWorld } from '@uz3d/core';
import { type Footprint, fromOsmium, fromWkt, merge } from '../src/merge.ts';
import { area, boxiness, centroid, contains } from '../src/shapes.ts';

const square = (x: number, z: number, side: number) => [x, z, x + side, z, x + side, z + side, x, z + side];
const house = (id: string, x: number, z: number, side: number, tags: Record<string, string> = {}): Footprint => ({
  id,
  tags: { building: 'yes', ...tags },
  rings: [square(x, z, side)],
});

test('outline measures', () => {
  const ring = square(10_000, -10_000, 10);
  assert.equal(Math.abs(area(ring)), 100);
  assert.deepEqual(centroid(ring), [10_005, -9995]);
  assert.ok(contains([ring, square(10_002, -9998, 2)], 10_008, -9992));
  assert.ok(!contains([ring, square(10_002, -9998, 2)], 10_003, -9997));
  assert.ok(boxiness(ring) > 0.99);
  assert.ok(boxiness([0, 0, 10, 0, 0, 10]) < 0.6);
});

test('source geometry becomes rings in world metres with OSM ids', () => {
  const ring = [
    [69.2797, 41.3113],
    [69.2798, 41.3113],
    [69.2798, 41.3114],
    [69.2797, 41.3113],
  ];
  const line = (id: string) =>
    JSON.stringify({ id, properties: { building: 'yes' }, geometry: { type: 'Polygon', coordinates: [ring] } });
  assert.equal(fromOsmium(line('a2468'))[0].id, 'w1234');
  assert.equal(fromOsmium(line('a2469'))[0].id, 'r1234');
  const [f] = fromOsmium(line('a2'));
  assert.equal(f.rings[0].length, 6);
  const { x } = toWorld(69.2798, 41.3113);
  assert.ok(Math.abs(f.rings[0][2] - x) < 0.01);
  const two = '((69.28 41.31, 69.281 41.31, 69.281 41.311, 69.28 41.31))';
  assert.deepEqual(
    fromWkt('o1', `MULTIPOLYGON (${two}, ${two})`).map((p) => p.id),
    ['o1.0', 'o1.1'],
  );
  assert.equal(fromWkt('o2', `POLYGON ${two}`)[0].rings[0].length, 6);
});

test('other footprints only where the map has none, parts instead of their outline', () => {
  const osm = [
    house('w1', 0, 0, 20),
    house('w2', 100, 0, 30),
    { ...house('w3', 100, 0, 10), tags: { 'building:part': 'yes', height: '30', min_height: '3' } },
  ];
  const others = [house('o1', 2, 2, 20), house('o2', 200, 0, 10), house('o3', -5, -5, 40)];
  const result = merge(osm, others, (x) => x / 100);
  assert.deepEqual(result.buildings.map((b) => b.id).sort(), ['o2', 'w1', 'w3']);
  assert.equal(result.added, 1);
  assert.equal(result.dropped, 2);
  const part = result.buildings.find((b) => b.id === 'w3');
  assert.equal(part?.from, 3);
  assert.equal(part?.base, 1); // the lowest corner
});

test('floors are borrowed from two similar neighbours', () => {
  const osm = [
    house('w1', 0, 0, 20, { 'building:levels': '5' }),
    house('w2', 40, 0, 20, { 'building:levels': '5' }),
    house('w3', 80, 0, 20),
    house('w4', 2000, 0, 20),
    house('w5', 120, 0, 3),
  ];
  const by = Object.fromEntries(merge(osm, [], () => 0).buildings.map((b) => [b.id, b]));
  assert.deepEqual([by.w3.levels, by.w3.source], [5, 'near']);
  assert.equal(by.w4.source, 'default');
  assert.equal(by.w5.source, 'default'); // far too small to be like them
});

test('member ways that are no buildings and outlines drawn twice are left out', () => {
  const line = JSON.stringify({
    id: 'a2',
    properties: { 'addr:street': 'x' },
    geometry: { type: 'Polygon', coordinates: [] },
  });
  assert.deepEqual(fromOsmium(line), []);
  const twice = [house('r1', 0, 0, 20), house('w1', 0, 0, 20)];
  assert.equal(merge(twice, [], () => 0).buildings.length, 1);
});
