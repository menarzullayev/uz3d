import assert from 'node:assert/strict';
import test from 'node:test';
import type { Areas } from '../src/areas.ts';
import type { Road } from '../src/lift.ts';
import { covered, plant, SPECIES } from '../src/plant.ts';

const square = (w: number, n: number, size: number) => [w, n, w + size, n, w + size, n + size, w, n + size];

test('a place is covered inside an outline or near its edge, not in its hole', () => {
  const at = covered([[square(0, 0, 100), square(40, 40, 20)]], 1.5);
  assert.ok(at(10, 10) && at(-1, 10) && !at(-3, 10) && !at(50, 50) && at(41, 50) && !at(500, 500));
});

test('a street gets two rows of one kind, clear of its ends, houses and carriageways', () => {
  const road = {
    id: '7:0',
    kind: 'residential',
    drive: true,
    width: 8,
    line: [0, 0, 50, 0, 100, 0],
  } as unknown as Road;
  const none: Areas = { areas: [], trees: [] };
  const trees = plant(
    [road],
    none,
    () => false,
    () => true,
  );
  assert.equal(trees.length, 2 * 10);
  assert.ok(trees.every((t) => Math.abs(Math.abs(t.z) - 6) < 1e-9 && t.x >= 8 && t.x <= 92));
  assert.equal(new Set(trees.map((t) => t.species)).size, 1);
  assert.equal(SPECIES.length > trees[0].species, true);
  assert.equal(
    plant(
      [road],
      none,
      (_, z) => z > 0,
      () => true,
    ).length,
    10,
  );
  assert.equal(
    plant(
      [road],
      none,
      () => false,
      () => false,
    ).length,
    0,
  );
  assert.equal(
    plant(
      [{ ...road, bridge: true }],
      none,
      () => false,
      () => true,
    ).length,
    0,
  );
});

test('parks are scattered over, mapped trees stay, and nothing crowds', () => {
  const areas: Areas = { areas: [{ kind: 'grass', rings: [square(0, 0, 180)] }], trees: [500, 500, 501, 500] };
  const trees = plant(
    [],
    areas,
    () => false,
    () => true,
  );
  assert.equal(trees.filter((t) => t.x >= 500).length, 1, 'two mapped trees a metre apart are one');
  const park = trees.filter((t) => t.x < 500);
  assert.ok(park.length > 60 && park.length <= 121, `${park.length} trees on 3 ha`);
  assert.ok(park.every((t) => t.x >= 0 && t.x <= 180 && t.z >= 0 && t.z <= 180));
  assert.deepEqual(
    plant(
      [],
      areas,
      () => false,
      () => true,
    ),
    trees,
    'the same city every time',
  );
});

test('a tree does not forget the others of its square metres', () => {
  const none = () => false;
  const trees = plant([], { areas: [], trees: [0.1, 0.1, 3.9, 3.9, 0.2, 0.2] }, none, () => true);
  assert.equal(trees.length, 2);
});
