import assert from 'node:assert/strict';
import test from 'node:test';
import type { Areas } from '../src/areas.ts';
import type { Road } from '../src/lift.ts';
import { covered, plant, SPECIES, treeless } from '../src/plant.ts';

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
  assert.equal(trees.length, 2 * 8);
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
    8,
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
  assert.ok(park.length > 50 && park.length <= 100, `${park.length} trees on 3 ha`);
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

test('a many-cornered outline answers as every one of its edges would', () => {
  const ring = Array.from({ length: 200 }, (_, i) => {
    const [turn, far] = [(i / 200) * Math.PI * 2, 150 + 90 * Math.sin(i * 7)];
    return [Math.cos(turn) * far, Math.sin(turn) * far];
  });
  const at = covered([[ring.flat()]], 3);
  const slow = (x: number, z: number) => {
    let inside = false;
    let near = false;
    ring.forEach(([bx, bz], i) => {
      const [ax, az] = ring[(i + ring.length - 1) % ring.length];
      if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) inside = !inside;
      const t = Math.max(
        0,
        Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)),
      );
      near ||= Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t) < 3;
    });
    return inside || near;
  };
  for (let x = -260; x <= 260; x += 7)
    for (let z = -260; z <= 260; z += 7) assert.equal(at(x, z), slow(x, z), `${x} ${z}`);
});

test('no tree grows on water, a pitch or a car park, but trees stand on paved squares and lawns', () => {
  const kinds = ['water', 'pitch', 'parking', 'paved', 'grass', 'wood'] as const;
  const areas = kinds.map((kind, i) => ({ kind, rings: [square(i * 10, 0, 5)] }));
  assert.deepEqual(
    treeless(areas),
    areas.slice(0, 3).map((a) => a.rings),
  );
});

test('nothing is planted within four metres of a metro entrance', () => {
  const trees = [10, 10, 13, 10, 20, 10];
  const at = plant(
    [],
    { areas: [], trees, entrances: [11, 10] },
    () => false,
    () => true,
  ).map((t) => t.x);
  assert.deepEqual(at, [20]);
});
