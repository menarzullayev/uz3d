import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Road } from '../src/lift.ts';
import type { Building } from '../src/merge.ts';
import { counterWalls, type Ground, misplaced, STANDS, solids, stands } from '../src/stands.ts';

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
  green: [],
  roofs: [],
  parks: [],
  stops: [],
  faces: [],
  centres: [],
  landmarks: [],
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
  assert.deepEqual(
    codes(list)
      .filter((c) => !c.startsWith('prop-bazaar'))
      .sort(),
    ['prop-atm', 'prop-melon', 'prop-melon', 'prop-melon-2', 'prop-playground', 'prop-tapchan', 'prop-tapchan-2'],
  );
  const alone = list.filter((s) => !codes([s])[0].startsWith('prop-bazaar'));
  assert.ok(clear(alone, 5) && alone.every((s) => Math.abs(s.nz + 1) < 1e-9));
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
      .map((c) => c.replace(/-[23]$/, '')),
    ['prop-gate', 'prop-playground'],
  );
  const [gate, play] = [list.find((s) => codes([s])[0].startsWith('prop-gate'))!, list.find((s) => s.kind <= 1)!];
  assert.deepEqual([gate.x, gate.z, gate.nx, gate.nz], [101.5, 5.4, 0, -1]);
  assert.ok(play.x > 200 && play.x < 280 && play.z > 40 && play.z < 100);
});

test('a bazaar has rows of counters over its square, a kind of goods a row, clear of the street beside it', () => {
  const street = way('primary', [0, 0, 300, 0], 10);
  const ring = [100, 2, 160, 2, 160, 44, 100, 44];
  const list = stands({ ...nothing, roads: [street], markets: [ring] }).filter((s) =>
    codes([s])[0].startsWith('prop-bazaar'),
  );
  assert.ok(list.length > 20, `${list.length}`);
  assert.ok(list.every((s) => s.x >= 70 && s.x <= 190 && s.z - 1.8 >= 5 && s.z <= 74 && Math.abs(s.nx) < 1e-9));
  const rows = new Map<number, Set<number>>();
  for (const s of list) rows.set(s.z, (rows.get(s.z) ?? new Set()).add(s.kind));
  assert.ok(rows.size > 3 && [...rows.values()].every((kinds) => kinds.size === 1));
  assert.ok(new Set(list.map((s) => s.kind)).size === 4);
  assert.deepEqual(misplaced(list, [street], []), { onWay: 0, inBuilding: 0 });
});

test('a playground is solid in three circles and a pole in one; by a landmark there is no playground', () => {
  const park = { ...nothing, parks: [[200, 40, 280, 40, 280, 100, 200, 100]] };
  const [play] = stands(park);
  const circles = solids([play]);
  assert.equal(circles.length, 3);
  assert.ok(circles.every(([x, z, r]) => Math.hypot(x - play.x, z - play.z) + r <= 3.8));
  assert.equal(stands({ ...park, landmarks: [[play.x + 50, play.z, 60]] }).length, 0);
  assert.equal(stands({ ...park, landmarks: [[play.x + 70, play.z, 60]] }).length, 1);
  const pole = { kind: STANDS.findIndex(([c]) => c === 'prop-power-2'), x: 3, z: 4, nx: 1, nz: 0 };
  assert.deepEqual(solids([pole]), [[3, 4, 0.2]]);
});

test('two lines a row of counters stop who comes at them, and leave the aisle open at its ends', () => {
  const module = (x: number) => ({ kind: 0, x, z: 10, nx: 0, nz: 1, row: 'a' });
  const walls = counterWalls([module(12), module(0), module(6), module(24)]);
  // From one end of each run to the other, a metre and a third either side of the aisle's middle.
  assert.deepEqual(
    walls.map((w) => w.line.map((v) => Math.round(v * 100) / 100)),
    [
      [27, 8.65, 21, 8.65],
      [27, 11.35, 21, 11.35],
      [15, 8.65, -3, 8.65],
      [15, 11.35, -3, 11.35],
    ],
  );
  assert.ok(walls.every((w) => w.height === 1 && !w.kind && !w.gate));
});

test('the counters of a bazaar go under a canopy, a playground does not', () => {
  const ring = [0, 20, 120, 20, 120, 80, 0, 80];
  const roofs = [[ring]];
  const under = stands({ ...nothing, markets: [ring], roofs, playgrounds: [60, 50] });
  assert.ok(codes(under).some((c) => c.startsWith('prop-bazaar-row')));
  assert.ok(!codes(under).some((c) => c.startsWith('prop-playground')));
});

test('counters spill over unused land beside a bazaar, not onto its lawns, and not far', () => {
  const ring = [0, 0, 60, 0, 60, 40, 0, 40];
  const lawn = [[[-40, -10, -2, -10, -2, 50, -40, 50]]];
  const list = stands({ ...nothing, markets: [ring], green: lawn }).filter((s) => s.row);
  assert.ok(list.some((s) => s.x > 62)); // past the outline
  assert.ok(!list.some((s) => s.x > -40 && s.x < -2 && s.z > -10 && s.z < 50)); // never on the lawn to its west
  assert.ok(list.every((s) => s.x > -31 && s.x < 91 && s.z > -31 && s.z < 71));
});

test('the spill neither crosses a street beside the bazaar nor takes another bazaar', () => {
  const ring = [0, 0, 60, 0, 60, 40, 0, 40];
  const next = [62, 0, 100, 0, 100, 40, 62, 40];
  const lane = way('residential', [-100, 43, 200, 43], 4);
  const list = stands({ ...nothing, markets: [ring, next], roads: [lane] }).filter((s) => s.row?.startsWith('0,40,')); // the first bazaar's own
  assert.ok(list.length > 0);
  assert.ok(list.every((s) => s.z < 41)); // the lane south of it
  assert.ok(list.every((s) => s.x < 63 || s.z < 0)); // the bazaar east of it
});
