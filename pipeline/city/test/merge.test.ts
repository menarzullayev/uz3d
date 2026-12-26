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
    { ...house('w3', 100, 0, 25), tags: { 'building:part': 'yes', height: '30', min_height: '3' } },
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

const shape = (id: string, rings: number[][], tags: Record<string, string> = {}): Footprint => ({
  id,
  tags: { building: 'yes', ...tags },
  rings,
});
const ids = (osm: Footprint[], others: Footprint[] = []) =>
  merge(osm, others, () => 0)
    .buildings.map((b) => b.id)
    .sort();

test('overlap is measured by area, also where the middle lies outside the shape', () => {
  const corner = [0, 0, 40, 0, 40, 8, 8, 8, 8, 40, 0, 40];
  assert.deepEqual(ids([shape('w1', [corner])], [shape('o1', [corner])]), ['w1']);
  assert.deepEqual(ids([house('w1', 0, 0, 20)], [house('o1', 11, 0, 20)]), ['w1']);
  assert.deepEqual(ids([house('w1', 0, 0, 20)], [house('o1', 19, 0, 20)]), ['o1', 'w1']);
});

test('a small part does not remove the building, and of twin outlines the courtyard stays', () => {
  const stair = shape('w2', [square(1, 1, 5)], { 'building:part': 'yes' });
  assert.deepEqual(ids([house('w1', 0, 0, 40), stair]), ['w1', 'w2']);
  const block = [square(0, 0, 40), square(10, 10, 20)];
  assert.deepEqual(ids([shape('w1', [block[0]]), shape('r1', block)]), ['r1']);
});

test('floors are not borrowed across unlike uses', () => {
  const flats = { 'building:levels': '9' };
  const osm = [
    house('w1', 0, 0, 30, flats),
    house('w2', 50, 0, 30, flats),
    house('w3', 100, 0, 30, { building: 'industrial' }),
  ];
  const by = Object.fromEntries(merge(osm, [], () => 0).buildings.map((b) => [b.id, b]));
  assert.equal(by.w3.source, 'default');
});

test('a part that starts higher keeps its start, in the floor height of its kind', () => {
  const part = (id: string, x: number, tags: Record<string, string>) =>
    shape(id, [square(x, 0, 20)], { building: 'office', ...tags });
  const osm = [
    part('w1', 0, { 'building:min_level': '10', 'building:levels': '12' }),
    part('w2', 100, { 'building:min_level': '10' }),
    part('w3', 200, { min_height: '3,5', height: '20' }),
    part('w4', 300, { min_height: '-2' }),
  ];
  const by = Object.fromEntries(merge(osm, [], () => 0).buildings.map((b) => [b.id, b]));
  assert.deepEqual([by.w1.from, by.w1.height], [36, 43.2]);
  assert.deepEqual([by.w2.from, by.w2.height, by.w2.levels], [36, 46.8, 13]);
  assert.equal(by.w3.from, 3.5);
  assert.equal(by.w4.from, 0);
});

test('a part tag saying no is no part', () => {
  const ring = [
    [69.2797, 41.3113],
    [69.2798, 41.3113],
    [69.2798, 41.3114],
    [69.2797, 41.3113],
  ];
  const line = JSON.stringify({
    id: 'a2',
    properties: { 'building:part': 'no' },
    geometry: { type: 'Polygon', coordinates: [ring] },
  });
  assert.deepEqual(fromOsmium(line), []);
});
