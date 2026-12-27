import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TILE } from '@uz3d/core';
import { junctions, walk as signal } from '@uz3d/core/physics/signals';
import { walkerAt, walkers } from '../../../game/src/life/walkers.ts';
import { walk, walker } from '../../src/people/foot.ts';
import { createGround } from '../../src/people/ground.ts';

const road = (id: string, line: number[], y: number[], lanes: [number, number] = [1, 1], width = 10) => ({
  id,
  nodes: ['a', 'b'] as [string, string],
  line,
  y,
  width,
  lanes,
  kind: 'primary',
  speed: 50,
});

/** Ground that rises 1 m every 16 m eastward. */
const heights = Array.from({ length: 289 }, (_, k) => k % 17);
const up = (x: number) => (x - TILE) / 16;

function tiled() {
  const ground = createGround();
  // The tile starts at x = TILE, z = 0, to see that its corner is counted.
  ground.add('0/1_0', TILE, 0, {
    heights,
    buildings: [{ id: 'w1', outline: [40, 40, 60, 40, 60, 60, 40, 60], height: 9, base: 2 }],
    posts: [],
    roads: [
      road('street', [10, 100, 110, 100], [10 / 16, 110 / 16]),
      // A bridge 6 m above the ground, over z = 200.
      road('bridge', [10, 200, 60, 200, 110, 200], [10 / 16, 60 / 16 + 6, 110 / 16]),
      road('footway', [10, 130, 110, 130], [10 / 16, 110 / 16], [0, 0], 2),
    ],
  });
  return ground;
}

test('one stands on the terrain, a little higher on a road, and on a bridge only when up there', () => {
  const ground = tiled();
  const x = TILE + 80;
  assert.ok(Math.abs(ground.floor(x, 80) - up(x)) < 0.01);
  assert.ok(Math.abs(ground.floor(x, 100) - (up(x) + 0.2)) < 0.01);
  const under = ground.floor(TILE + 60, 200, up(TILE + 60) + 0.2);
  const on = ground.floor(TILE + 60, 200, 60 / 16 + 6.3);
  assert.ok(Math.abs(under - (up(TILE + 60) + 0.2)) < 0.05, `under ${under}`);
  assert.ok(Math.abs(on - (60 / 16 + 6.2)) < 0.3, `on ${on}`);
  // Without a height, the ground itself: passers-by do not end up on the bridge.
  assert.ok(ground.floor(TILE + 60, 200) < up(TILE + 60) + 0.3);
});

test('a walker follows the slope and stops at a wall of the tile', () => {
  const ground = tiled();
  const solids = ground.solids(() => {});
  const w = walker(TILE + 20, up(TILE + 20), 50, Math.PI / 2);
  const keys = { forward: true, back: false, left: false, right: false, run: true, jump: false };
  walk(w, keys, solids, 8);
  assert.ok(w.x < TILE + 40, `stopped before the wall, x ${w.x - TILE}`);
  assert.ok(w.x > TILE + 39, `reached the wall, x ${w.x - TILE}`);
  assert.ok(Math.abs(w.y - up(w.x)) < 0.05, `on the slope, y ${w.y}`);
});

test('tiles come and go: walls, streets and heights with them', () => {
  const ground = tiled();
  const solids = ground.solids(() => {});
  assert.notDeepEqual(solids.push(TILE + 40.1, 50, 0.3), [TILE + 40.1, 50]);
  // The bridge has no pavements; the road has two, and the footway is walked on itself.
  const usual = ground.blocks();
  assert.deepEqual(
    usual.map((block) => !!block.street.path),
    [false, true],
  );
  assert.deepEqual(usual[0].street.p, [TILE + 10, 100, TILE + 110, 100]);
  assert.ok(walkers(usual[1]).every((w) => Math.abs(walkerAt(w, 0).z - 130) <= 0.5));
  // The number of a road, and so of its passers-by, does not depend on what else is loaded.
  assert.deepEqual(
    tiled()
      .blocks()
      .map((block) => block.id),
    usual.map((block) => block.id),
  );
  const before = ground.version;
  ground.remove('0/1_0');
  assert.ok(ground.version > before);
  assert.deepEqual(solids.push(TILE + 40.1, 50, 0.3), [TILE + 40.1, 50]);
  assert.equal(ground.blocks().length, 0);
  // Over a tile that is not there, one stays at the height one has.
  assert.equal(ground.floor(TILE + 80, 80, 7), 7);
});

test('a deck that reaches across a tile border holds on both sides of it', () => {
  const ground = createGround();
  const flat = { heights: Array(289).fill(0), buildings: [], posts: [] };
  // A bridge 6 m up, 3 m south of the border between two tiles, 10 m wide.
  ground.add('0/0_0', 0, 0, { ...flat, roads: [road('high', [20, TILE - 3, 60, TILE - 3, 100, TILE - 3], [0, 6, 0])] });
  ground.add('0/0_1', 0, TILE, { ...flat, roads: [] });
  assert.ok(ground.floor(60, TILE - 0.5, 6.3) > 5.5);
  assert.ok(ground.floor(60, TILE + 0.5, 6.3) > 5.5);
});

/** A street west to east in two pieces that meet at a light, and a side road there. */
function crossroad(signals: string[], zebras?: [number, number, number, number, number][]) {
  const ground = createGround();
  const roads = [
    { ...road('west', [20, 100, 100, 100], [0, 0]), nodes: ['a', 'n'] as [string, string] },
    { ...road('east', [100, 100, 200, 100], [0, 0]), nodes: ['n', 'b'] as [string, string] },
    { ...road('side', [100, 100, 100, 180], [0, 0], [1, 1], 5), nodes: ['n', 'c'] as [string, string] },
  ];
  ground.add('0/0_0', 0, 0, { heights: Array(289).fill(0), buildings: [], posts: [], roads, signals, zebras });
  return { ground, roads };
}

test('pieces that go straight on are one street, crossed at its light only when the signal lets one', () => {
  const { ground, roads } = crossroad(['n']);
  const blocks = ground.blocks();
  const main = blocks.filter((block) => block.street.width === 10);
  assert.equal(main[0].street.p[0], 20);
  assert.equal(main[0].street.p.at(-2), 200);
  // Two blocks that meet at the light, clear of the side road.
  assert.equal(main.length, 2);
  assert.ok(main[0].may[1] && main[1].may[0] && !main[0].may[0]);
  const j = junctions(roads, ['n']).get('n')!;
  // Whoever starts across at the lit crossing has the signal to walk.
  let crossed = 0;
  for (const w of walkers(main[0])) {
    let begin = 0;
    for (const leg of w.legs) {
      if (leg.d0 === leg.d1 && leg.d0 === main[0].to && leg.s0 !== leg.s1) {
        crossed++;
        assert.equal(signal(j, Math.PI, begin - w.phase), 'walk', `at ${begin - w.phase}`);
      }
      begin = leg.end;
    }
  }
  assert.ok(crossed > 0);
  // Without a light the same street has no signal to ask.
  assert.ok(
    crossroad([])
      .ground.blocks()
      .every((block) => !block.may[0] && !block.may[1]),
  );
});

test('a footway that ends in the middle of a road keeps its people off the carriageway', () => {
  const ground = createGround();
  const roads = [road('street', [0, 100, 200, 100], [0, 0]), road('path', [100, 100, 100, 180], [0, 0], [0, 0], 2)];
  roads[1].kind = 'footway';
  ground.add('0/0_0', 0, 0, { heights: Array(289).fill(0), buildings: [], posts: [], roads });
  const path = ground.blocks().find((block) => block.street.path)!;
  for (const w of walkers(path))
    for (let t = 0; t < w.period; t += 1) assert.ok(walkerAt(w, t).z > 105, `at ${walkerAt(w, t).z}`);
});

test('a footway that runs across a road is walked on both sides of it, never over it', () => {
  const ground = createGround();
  const roads = [road('street', [0, 100, 200, 100], [0, 0]), road('path', [100, 40, 100, 160], [0, 0], [0, 0], 2)];
  roads[1].kind = 'footway';
  ground.add('0/0_0', 0, 0, { heights: Array(289).fill(0), buildings: [], posts: [], roads });
  const paths = ground.blocks().filter((block) => block.street.path);
  assert.equal(paths.length, 2);
  assert.notEqual(paths[0].id, paths[1].id);
  for (const w of paths.flatMap((block) => walkers(block)))
    for (let t = 0; t < w.period; t += 1) assert.ok(Math.abs(walkerAt(w, t).z - 100) > 5, `at ${walkerAt(w, t).z}`);
});

test('a light on a tile border takes its shape from the roads of both tiles', () => {
  const ground = createGround();
  const flat = { heights: Array(289).fill(0), buildings: [], posts: [] };
  const west = { ...road('west', [20, 100, TILE, 100], [0, 0]), nodes: ['a', 'n'] as [string, string] };
  ground.add('0/0_0', 0, 0, { ...flat, roads: [west], signals: ['n'] });
  const alone = ground.blocks();
  assert.equal(ground.blocks()[0], alone[0]);
  // The next tile brings two streets that cross at the light at a slant: its direction turns, so the tile is read anew.
  const arm = (id: string, line: number[]) => ({ ...road(id, line, [0, 0]), nodes: ['n', id] as [string, string] });
  ground.add('0/1_0', TILE, 0, { ...flat, roads: [arm('b', [0, 100, 60, 160]), arm('c', [0, 100, 60, 40])] });
  assert.notEqual(ground.blocks()[0], alone[0]);
});

test('in a city that says where its zebras are painted, people cross there and nowhere else', () => {
  const crossed = (zebras: [number, number, number, number, number][]) => {
    const ground = createGround();
    const roads = [road('street', [0, 100, 200, 100], [0, 0])];
    ground.add('0/0_0', 0, 0, { heights: Array(289).fill(0), buildings: [], posts: [], roads, zebras });
    const people = ground.blocks().flatMap((block) => walkers(block));
    const at: number[] = [];
    for (const w of people)
      for (let t = 0; t < w.period; t += 0.5) {
        const step = walkerAt(w, t);
        if (Math.abs(step.z - 100) < 5) at.push(step.x);
      }
    // Both pavements have their people.
    assert.equal(new Set(people.map((w) => Math.sign(walkerAt(w, 0).z - 100))).size, 2);
    return at;
  };
  const over = crossed([[60, 100, 1, 0, 10]]);
  assert.ok(over.length > 0 && over.every((x) => Math.abs(x - 60) < 0.5), `${over.slice(0, 5)}`);
  assert.deepEqual(crossed([]), []);
  // A zebra of the road that crosses here is not this street's.
  assert.deepEqual(crossed([[60, 100, 0, 1, 10]]), []);
});

test('a painted crossing by a light is that light’s, and people start on it only when it lets them', () => {
  const main = crossroad(['n'], [[112, 100, 1, 0, 10]])
    .ground.blocks()
    .filter((block) => block.street.width === 10);
  // The street starts at x = 20, so the paint is 92 m along it; no other crossing is made at the junction.
  assert.equal(main.length, 2);
  assert.equal(main[0].to, 92);
  assert.ok(main[0].cross[1] && main[1].cross[0] && !main[0].cross[0]);
  assert.ok(main[0].may[1] && main[1].may[0]);
});
