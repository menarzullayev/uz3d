// Yard walls (the tile's `walls`) for people: they stop a walker as a house does, a gate lets through, nobody is shut
// in, and nothing of the mahalla stands on them or in water.
import assert from 'node:assert/strict';
import test from 'node:test';
import { homesOf } from '../../src/people/animals.ts';
import { enclosed, type Keys, type Solids, walk, walker } from '../../src/people/foot.ts';
import { createGround } from '../../src/people/ground.ts';
import { clear, type Spot } from '../../src/people/mahalla.ts';

/** How near the middle of a walker comes to the line of a wall: their own radius and half the wall. */
const NEAR = 0.45;
const AHEAD: Keys = { forward: true, back: false, left: false, right: false, run: false, jump: false };

/** The walking ground of one tile that has these walls; a line of kind 2 is a gate. */
function solidsOf(walls: { line: number[]; kind?: number }[]): Solids {
  const ground = createGround();
  ground.add('t', 0, 0, {
    heights: new Array(289).fill(0),
    buildings: [],
    posts: [],
    roads: [],
    walls: walls.map((w) => ({ height: 2, ...w })),
  });
  return ground.solids(() => {});
}

function go(solids: Solids, seconds: number, yaw: number, keys: Keys = AHEAD, from = [0, 0]) {
  const w = walker(from[0], 0, from[1], yaw);
  const path: [number, number][] = [];
  for (let t = 0; t < seconds; t += 1 / 60) {
    walk(w, keys, solids, 1 / 60);
    path.push([w.x, w.z]);
  }
  return { w, path };
}

test('a walk along a street of walls: never through, sliding on, and no jump gets over', () => {
  const street = solidsOf([{ line: [-2, -5, -2, 100] }, { line: [2, -5, 2, 100] }]);
  for (const keys of [AHEAD, { ...AHEAD, jump: true, run: true }]) {
    // Askew, into one wall all the way.
    const { w, path } = go(street, 20, 0.6, keys);
    assert.ok(
      path.every(([x]) => Math.abs(x) <= 2 - NEAR + 1e-6),
      'through a wall',
    );
    assert.ok(w.z > 15, `stuck to the wall at ${w.z}`);
    assert.equal(w.through, false);
  }
});

const YARD = [-5, -5, 5, -5, 5, 5, -5, 5, -5, -5];
/** The same yard with a gate of two metres in its west side. */
const GATED = [{ line: [-5, 1, -5, 5, 5, 5, 5, -5, -5, -5, -5, -1] }, { line: [-5, -1, -5, 1], kind: 2 }];

test('shut in a yard with no gate, one is let through; then the wall is a wall again', () => {
  const solids = solidsOf([{ line: YARD }]);
  const { w } = go(solids, 10, 0);
  assert.ok(w.z > 6, `still inside at ${w.z}`);
  assert.equal(w.through, false);
  const back = go(solids, 1.5, Math.PI, AHEAD, [w.x, 6]);
  assert.ok(back.w.z >= 5 + NEAR - 1e-6, 'back through without having pushed');
});

test('a yard with a gate keeps its walls, and the gate lets out', () => {
  const solids = solidsOf(GATED);
  assert.ok(go(solids, 10, 0).w.z <= 5 - NEAR + 1e-6, 'through the wall of a yard that has a gate');
  assert.ok(go(solids, 6, -Math.PI / 2).w.x < -6, 'the gate is shut');
});

test('the camera stays on this side of a yard wall', () => {
  const solids = solidsOf([{ line: [-10, -2, 10, -2] }]);
  const [x, z] = solids.sight!(0, 0, 0, -4);
  assert.ok(x === 0 && z > -2 + 0.15 && z < -1.5, `behind the wall: ${z}`);
  assert.deepEqual(solids.sight!(0, 0, 0, 4), [0, 4]);
});

/** The stretches of a yard wall's line, as near as a person's middle comes to each. */
const stretches = (line: number[]) =>
  Array.from({ length: line.length / 2 - 1 }, (_, i) => [...line.slice(2 * i, 2 * i + 4), NEAR]);
/** A yard with a way out of `wide` metres in its west side. */
const open = (wide: number) => [-5, wide / 2, -5, 5, 5, 5, 5, -5, -5, -5, -5, -wide / 2];

test('shut in only where there is no way out for a person', () => {
  assert.equal(enclosed(stretches(YARD), 0.3, 0.2), true);
  assert.equal(enclosed(stretches(open(2)), 0.3, 0.2), false);
  // Cracks that nobody gets through are not ways out, however they look on a map.
  for (const wide of [0.4, 0.7]) assert.equal(enclosed(stretches(open(wide)), 0.3, 0.2), true, `${wide} m`);
  // Nor is a gate with a tree in the middle of it.
  assert.equal(enclosed([...stretches(open(1.6)), [-5, 0, -5, 0, 0.48]], 0.3, 0.2), true);
  assert.equal(enclosed(stretches(open(1.6)), 0.3, 0.2), false);
  // A yard wider than any mahalla's, and a street.
  assert.equal(enclosed(stretches([-70, -70, 70, -70, 70, 70, -70, 70, -70, -70]), 1, 1), true);
  const street = [
    [-2, -200, -2, 200, NEAR],
    [2, -200, 2, 200, NEAR],
  ];
  assert.equal(enclosed(street, 0, 0), false);
});

test('a car beside a wall does not put anyone through it', () => {
  const ground = createGround();
  ground.add('t', 0, 0, {
    heights: new Array(289).fill(0),
    buildings: [],
    posts: [],
    roads: [],
    walls: [{ line: [0, -5, 0, 5], height: 2 }],
  });
  // The car is over where one stands against the wall, its nearest side beyond it.
  const solids = ground.solids((near) => near({ x: 1.1, z: 0, yaw: 0, halfWidth: 0.9, halfLength: 2 }));
  const [x] = solids.push(NEAR + 0.02, 0, 0.3);
  assert.ok(x >= NEAR - 1e-6, `through the wall: ${x}`);
});

test('tables and animals keep off walls and water', () => {
  const s: Spot = { id: 1, kind: 'choyxona', x: 100, z: 100, yaw: 0 };
  const bare = { roads: [], homes: [], outlines: [], trunks: [] };
  assert.equal(clear(s, bare), true);
  assert.equal(clear(s, { ...bare, walls: [[90, 100.3, 110, 100.3]] }), false, 'a wall through the spot');
  assert.equal(clear(s, { ...bare, walls: [[90, 101.6, 110, 101.6]] }), false, 'a wall at its edge');
  assert.equal(clear(s, { ...bare, walls: [[90, 104, 110, 104]] }), true);
  assert.equal(clear(s, { ...bare, water: [[50, 50, 150, 50, 150, 150, 50, 150]] }), false, 'in the water');

  const road = { id: 'a', kind: 'residential', width: 6, line: [0, 0, 600, 0], lanes: [1, 1] };
  assert.ok(homesOf(road, []).length > 0);
  const walls = [
    [0, 4.2, 600, 4.2],
    [0, -4.2, 600, -4.2],
  ];
  assert.deepEqual(homesOf(road, [], [], { walls }), []);
});
