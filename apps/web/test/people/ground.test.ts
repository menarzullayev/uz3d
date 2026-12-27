import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TILE } from '@uz3d/core';
import { blocks } from '../../../game/src/life/walkers.ts';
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
  // The bridge and the footway have no pavements.
  assert.equal(ground.streets().length, 1);
  const [street] = ground.streets();
  assert.deepEqual(street.p, [TILE + 10, 100, TILE + 110, 100]);
  // The number of a road, and so of its passers-by, does not depend on what else is loaded.
  assert.equal(tiled().streets()[0].id, street.id);
  assert.equal(blocks([street])[0].id, street.id! * 1000);
  const before = ground.version;
  ground.remove('0/1_0');
  assert.ok(ground.version > before);
  assert.deepEqual(solids.push(TILE + 40.1, 50, 0.3), [TILE + 40.1, 50]);
  assert.equal(ground.streets().length, 0);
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
