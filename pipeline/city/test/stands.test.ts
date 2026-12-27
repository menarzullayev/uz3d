import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Road } from '../src/lift.ts';
import type { Building } from '../src/merge.ts';
import { type Ground, misplaced, STANDS, stands } from '../src/stands.ts';

const way = (kind: string, line: number[], width = 6) => ({ kind, line, width, drive: true }) as Road;
const house = (x: number, z: number) =>
  ({ id: `w${x}`, kind: 'house', rings: [[x, z, x + 8, z, x + 8, z + 8, x, z + 8]] }) as Building;
const nothing: Ground = {
  roads: [],
  buildings: [],
  walls: [],
  areas: [],
  spots: [],
  atms: [],
  choyxonas: [],
  playgrounds: [],
  markets: [],
  parks: [],
  stops: [],
  faces: [],
  centres: [],
};
const codes = (list: ReturnType<typeof stands>) => list.map((s) => STANDS[s.kind][0]);
const clear = (list: ReturnType<typeof stands>, half: number) =>
  list.every((s) => Math.abs(s.z) >= half + 0.8 + STANDS[s.kind][1]);

test('a side street with houses gets poles on one side and now and then a transformer', () => {
  const street = way('residential', [0, 0, 800, 0]);
  const list = stands({
    ...nothing,
    roads: [street],
    buildings: Array.from({ length: 66 }, (_, i) => house(i * 12, 10)),
  });
  const poles = list.filter((s) => STANDS[s.kind][0] === 'prop-power-2');
  assert.ok(poles.length > 8 && poles.length <= 24, `${poles.length}`);
  assert.ok(codes(list).includes('prop-power'));
  assert.ok(poles.every((s) => Math.abs(s.z - poles[0].z) < 0.01 && Math.abs(s.z) === 4.6));
});

test('what the map names stands by its place, clear of the street and facing it', () => {
  // A bank of flats' kind, its front wall along the street: the machine stands against it, at a joint of its bays.
  const bank = { id: 'b1', kind: 'panel', rings: [[40, 8, 70, 8, 70, 20, 40, 20]] } as Building;
  const list = stands({
    ...nothing,
    buildings: [bank],
    faces: [bank],
    roads: [way('primary', [0, 0, 300, 0], 10)],
    atms: [52, 14],
    choyxonas: [100, 14],
    playgrounds: [150, 20],
    markets: [[200, 30, 240, 30, 240, 60, 200, 60]],
  });
  assert.deepEqual(codes(list).sort(), [
    'prop-atm',
    'prop-melon',
    'prop-melon',
    'prop-melon-2',
    'prop-playground',
    'prop-tapchan',
    'prop-tapchan-2',
  ]);
  assert.ok(clear(list, 5) && list.every((s) => Math.abs(s.nz + 1) < 1e-9));
  const atm = list.find((s) => STANDS[s.kind][0] === 'prop-atm')!;
  assert.ok((atm.x - 40) % 3 === 0 && atm.z > 7.4 && atm.z < 7.6, `${atm.x} ${atm.z}`);
  assert.deepEqual(misplaced(list, [way('primary', [0, 0, 300, 0], 10)], [bank]), { onWay: 0, inBuilding: 0 });
});

test('no cash machine without a blank wall near, and none before glass', () => {
  const glass = { id: 'b2', kind: 'shop', rings: [[40, 8, 70, 8, 70, 20, 40, 20]] } as Building;
  const asked = { ...nothing, roads: [way('primary', [0, 0, 300, 0], 10)], atms: [51, 14] };
  assert.equal(stands(asked).length, 0);
  assert.equal(stands({ ...asked, buildings: [glass], faces: [glass] }).length, 0);
});

test('the largest centres have a charging point, its bay towards the street', () => {
  const centre = { id: 'b3', kind: 'shop', rings: [[40, 16, 70, 16, 70, 40, 40, 40]] } as Building;
  const list = stands({
    ...nothing,
    roads: [way('primary', [0, 0, 300, 0], 10)],
    buildings: [centre],
    centres: [centre.rings[0]],
  });
  assert.deepEqual(codes(list), ['prop-ev']);
  assert.deepEqual([list[0].x, list[0].z, list[0].nz], [55, 12.8, -1]);
});

test('a block of flats has a playground in its yard, clear of a wall; melons line a big road out of town', () => {
  const block = (id: number) =>
    ({
      id: `b${id}`,
      kind: 'panel',
      rings: [[id * 100, 0, id * 100 + 60, 0, id * 100 + 60, 12, id * 100, 12]],
    }) as Building;
  const yards = stands({ ...nothing, buildings: Array.from({ length: 40 }, (_, i) => block(i)) });
  assert.ok(yards.length > 2 && yards.every((s) => s.kind <= 1 && (s.z === 22 || s.z === -10)), `${yards.length}`);
  const out = stands({ ...nothing, roads: [way('trunk', [10_000, 0, 13_000, 0], 12)] });
  assert.ok(out.length >= 6 && out.every((s) => STANDS[s.kind][0].startsWith('prop-melon') && clear([s], 6)));
});

test('a park of some size has a playground inside it, and the gate by a stop gets its model facing the street', () => {
  const list = stands({
    ...nothing,
    roads: [way('residential', [0, 0, 300, 0])],
    walls: [{ line: [100, 5.4, 103, 5.4], height: 2.3, gate: true, tone: 0 }],
    stops: [96, -4],
    parks: [
      [200, 40, 280, 40, 280, 100, 200, 100],
      [0, 40, 20, 40, 20, 60, 0, 60],
    ],
  });
  assert.deepEqual(
    codes(list)
      .sort()
      .map((c) => c.replace('-2', '')),
    ['prop-gate', 'prop-playground'],
  );
  const [gate, play] = [list.find((s) => codes([s])[0] === 'prop-gate')!, list.find((s) => s.kind <= 1)!];
  assert.deepEqual([gate.x, gate.z, gate.nx, gate.nz], [101.5, 5.4, 0, -1]);
  assert.ok(play.x > 200 && play.x < 280 && play.z > 40 && play.z < 100);
});
