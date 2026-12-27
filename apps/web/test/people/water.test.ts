// Water for who walks: deep water stops one at the bank, an ariq is waded slowly, a road leads over both, and who
// is between walls and water is not shut in there.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FOOT, type Keys, walk, walker } from '../../src/people/foot.ts';
import { createGround } from '../../src/people/ground.ts';

const AHEAD: Keys = { forward: true, back: false, left: false, right: false, run: false, jump: false };
const EAST = Math.PI / 2;

/** A strip of water from x0 to x1, long from north to south. */
const strip = (x0: number, x1: number) => [x0, -50, x1, -50, x1, 50, x0, 50];

type Way = { line: number[]; lanes: [number, number]; y?: number[] };

function cityWith(water: number[][], roads: Way[] = [], walls: number[][] = []) {
  const ground = createGround();
  ground.add('t', 0, 0, {
    heights: new Array(289).fill(0),
    buildings: [],
    posts: [],
    roads: roads.map((r, i) => ({
      id: `r${i}`,
      kind: 'footway',
      width: 3,
      y: [0, 0],
      nodes: ['a', 'b'],
      speed: 5,
      ...r,
    })),
    walls: walls.map((line) => ({ line, height: 2 })),
    water,
  });
  return ground.solids(() => {});
}

function go(solids: ReturnType<typeof cityWith>, seconds: number, yaw: number, keys = AHEAD, from = [0, 0]) {
  const w = walker(from[0], 0, from[1], yaw);
  let fast = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    const waded = solids.water!(w.x, w.z, w.y) === 'shallow';
    walk(w, keys, solids, 1 / 60);
    // The pace of the steps taken from the water.
    if (waded) fast = Math.max(fast, w.pace);
  }
  return { w, fast };
}

test('a canal stops a walker at its bank, who slides along it; no jump gets into it', () => {
  const canal = cityWith([strip(3, 13)]);
  for (const keys of [AHEAD, { ...AHEAD, run: true, jump: true }]) {
    const { w } = go(canal, 6, EAST - 0.5, keys);
    assert.ok(w.x > 2.5 && w.x <= 3, `${w.x}`);
    assert.ok(w.z > 2, `slid on: ${w.z}`);
  }
  // Who is in it already (put there by the server) walks out.
  assert.ok(go(canal, 9, EAST + Math.PI, AHEAD, [8, 0]).w.x < 3);
});

test('an ariq is waded, slowly', () => {
  const ariq = cityWith([strip(3, 4.5)]);
  const run = go(ariq, 6, EAST, { ...AHEAD, run: true });
  assert.ok(run.w.x > 10, `${run.w.x}`);
  assert.ok(run.fast > 0 && run.fast <= FOOT.wade + 1e-6, `${run.fast}`);
});

test('a road and a footpath lead over the water', () => {
  for (const lanes of [
    [1, 1],
    [0, 0],
  ] as [number, number][]) {
    const bridged = cityWith([strip(3, 13)], [{ line: [-5, 0, 20, 0], lanes }]);
    const { w } = go(bridged, 4, EAST, { ...AHEAD, run: true });
    assert.ok(w.x > 13, `${lanes}: ${w.x}`);
  }
});

test('walls on three sides and a canal on the fourth shut one in, an ariq there does not', () => {
  const yard = [
    [-6, -6, 3, -6],
    [-6, -6, -6, 6],
    [-6, 6, 3, 6],
  ];
  assert.equal(cityWith([strip(3, 13)], [], yard).shutIn!(0, 0), true);
  assert.equal(cityWith([strip(3, 4.5)], [], yard).shutIn!(0, 0), false);
});

test('a tunnel under the water and a high bridge over it lead nobody across at the ground', () => {
  for (const y of [
    [-6, -6],
    [8, 8],
  ]) {
    const solids = cityWith([strip(3, 13)], [{ line: [-5, 0, 20, 0], lanes: [1, 1], y }]);
    const { w } = go(solids, 4, EAST, { ...AHEAD, run: true });
    assert.ok(w.x <= 3, `${y}: ${w.x}`);
  }
});

test('a footway over a canal opens the way out of a yard, wherever along the bank it crosses', () => {
  const yard = [
    [-12, -30, 3, -30],
    [-12, -30, -12, 30],
    [-12, 30, 3, 30],
  ];
  // The canal runs on far past the yard's walls; its sides are one long stretch each.
  const canal = [[3, -200, 13, -200, 13, 200, 3, 200]];
  for (const at of [-21, 4, 27])
    assert.equal(cityWith(canal, [{ line: [-2, at, 18, at], lanes: [0, 0] }], yard).shutIn!(0, 0), false, `${at}`);
  assert.equal(cityWith(canal, [], yard).shutIn!(0, 0), true);
});
