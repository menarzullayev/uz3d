import assert from 'node:assert/strict';
import test from 'node:test';
import { Flag } from '@uz3d/core';
import { colour, junctions } from '@uz3d/core/physics/signals';
import { createStreet, lanesNear, pose, type Way } from '../../src/vehicles/street.ts';

/** A road of eight pieces from (x0, z0) to (x1, z1). */
const road = (
  id: string,
  [x0, z0]: [number, number],
  [x1, z1]: [number, number],
  lanes: [number, number] = [4, 0],
  width = 14,
): Way => ({
  id,
  nodes: [`${x0}:${z0}`, `${x1}:${z1}`],
  line: Array.from({ length: 9 }, (_, i) => [x0 + ((x1 - x0) * i) / 8, z0 + ((z1 - z0) * i) / 8]).flat(),
  y: Array(9).fill(0),
  width,
  lanes,
  speed: 50,
});
const anywhere = () => true;
const spot = { x: 0, z: 0 };
const avenue = [road('a', [0, -200], [0, 0]), road('b', [0, 0], [0, 200])];

test('lanes lie across the width, on the right of a two-way road', () => {
  // heading +z the right is -x
  const [two] = lanesNear([road('a', [0, -150], [0, 150], [1, 1], 8)], [], spot, anywhere);
  assert.equal(pose(two, 10).x, -2);
  const one = lanesNear(avenue, [], spot, anywhere).map((l) => +pose(l, 10).x.toFixed(2));
  assert.deepEqual(one, [5.25, 1.75, -1.75, -5.25]);
});

test('roads that share a node are one way through, and no lane passes the parked car', () => {
  const all = lanesNear(avenue, [], spot, anywhere);
  assert.equal(Math.round(all[0].length), 400);
  const free = lanesNear(avenue, [], spot, (x, z) => Math.hypot(x + 0.8, z) > 3.4);
  assert.deepEqual(
    free.map((l) => +pose(l, 200).x.toFixed(2)),
    [5.25, -5.25],
  );
});

const street = (ways: Way[], count: number, signals: string[] = []) => {
  const s = createStreet(spot, anywhere, [{ kind: 'cobalt', share: 1 }], count);
  s.tile('0', 0, 0, { roads: ways as never, signals });
  return s;
};
const run = (s: ReturnType<typeof street>, seconds: number, t0 = 0, player?: { x: number; z: number }) => {
  for (let i = 0; i < seconds * 30; i++) s.step(1 / 30, t0 + i / 30, player, false, anywhere);
};
const oneLane = [road('a', [0, -200], [0, 0], [1, 0]), road('b', [0, 0], [0, 200], [1, 0])];

test('cars set off once the streets have come, lit, and do not run into one another', () => {
  const s = street(oneLane, 6);
  s.step(0.1, 0, undefined, false, anywhere);
  assert.equal(s.cars().length, 0);
  run(s, 40);
  const cars = s.cars();
  assert.equal(cars.length, 6);
  for (const c of cars) assert.ok(c.flags & Flag.Lights);
  for (const a of cars) for (const b of cars) if (a !== b) assert.ok(Math.abs(a.z - b.z) > 5);
});

test('cars stop before a red light', () => {
  const ways = [...oneLane, road('c', [0, 0], [60, 0], [1, 1])];
  const j = junctions(ways, ['0:0']).get('0:0')!;
  // a time from which the light stays red for twenty seconds
  let t = 0;
  while (![0, 5, 10, 15, 20].every((d) => colour(j, 0, t + d) === 'red')) t++;
  const s = createStreet({ x: 0, z: -40 }, (x) => Math.abs(x) < 3, [{ kind: 'cobalt', share: 1 }], 3);
  s.tile('0', 0, 0, { roads: ways as never, signals: ['0:0'] });
  s.step(0.6, t, undefined, false, anywhere);
  const before = s.cars().filter((c) => c.z < -9);
  run(s, 18, t);
  // nobody who was short of the stop line, 9 m before the node, has passed it
  for (const c of s.cars()) if (before.some((b) => b.id === c.id && b.z < -25)) assert.ok(c.z < -8, `${c.z}`);
  assert.ok(s.cars().some((c) => c.speed < 0.3));
});

test('a car in view stops behind the player, one out of view does not queue there', () => {
  const player = { x: -0.5, z: 100 };
  const seen = street(oneLane, 3);
  run(seen, 60, 0, player);
  const behind = seen.cars().filter((c) => c.z < 100);
  assert.ok(behind.some((c) => c.speed < 0.3));
  for (const c of behind) assert.ok(100 - c.z > 6, `${c.z}`);
  const unseen = street(oneLane, 3);
  for (let i = 0; i < 1800; i++) unseen.step(1 / 30, i / 30, player, false, () => false);
  assert.equal(unseen.cars().length, 3);
  for (const c of unseen.cars()) assert.ok(c.speed > 1, `${c.z} ${c.speed}`);
});

test('cars of two ways into one road do not stand in one another', () => {
  const ways = [road('a', [-20, -150], [0, 0], [1, 0]), road('b', [20, -150], [0, 0], [1, 0])];
  for (const w of ways) w.nodes[1] = '0:0';
  // a red light at the far end of the shared road holds both ways' cars
  ways.push(road('c', [0, 0], [0, 150], [1, 0]));
  const s = street(ways, 8);
  run(s, 40);
  for (let k = 0; k < 600; k++) {
    s.step(1 / 30, 40 + k / 30, undefined, false, anywhere);
    const cars = s.cars();
    for (const a of cars)
      for (const b of cars) if (a.id < b.id) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 3, `${a.z} ${b.z}`);
  }
});

test('one that finds the player close ahead stops short of them', () => {
  const s = street(oneLane, 1);
  s.step(0.6, 0, undefined, false, anywhere);
  run(s, 1);
  const [c] = s.cars();
  assert.ok(c.speed > 8);
  // nearer than it can brake in
  const player = { x: c.x, z: c.z + 8 };
  run(s, 5, 1, player);
  assert.ok(player.z - s.cars()[0].z > 5, `${player.z - s.cars()[0].z}`);
});

test('a car standing beside a bend stops nobody', () => {
  const s = street([road('a', [0, -200], [0, 0], [1, 0]), road('b', [0, 0], [100, 170], [1, 0])], 4);
  s.step(0.6, 0, undefined, false, anywhere);
  for (let i = 0; i < 900; i++) {
    // straight on from the first road, 7 m off the second
    s.step(1 / 30, i / 30, { x: 0, z: 15 }, false, anywhere);
    for (const c of s.cars()) assert.ok(c.speed > 8, `${c.x} ${c.z} ${c.speed}`);
  }
});

test('none sets off again on top of the player', () => {
  const s = street(oneLane, 3);
  const player = { x: 0, z: -199 };
  s.step(0.6, 0, player, false, anywhere);
  for (let i = 0; i < 1800; i++) {
    s.step(1 / 30, i / 30, player, false, anywhere);
    for (const c of s.cars()) assert.ok(Math.hypot(c.x - player.x, c.z - player.z) > 5, `${c.z}`);
  }
});

test('streets that come late still get their cars', () => {
  const s = street([], 3);
  s.step(0.6, 0, undefined, false, anywhere);
  s.tile('1', 0, 0, { roads: oneLane as never, signals: [] });
  s.step(0.6, 1, undefined, false, anywhere);
  assert.equal(s.cars().length, 3);
});

test("the server's car in the way is stopped behind", () => {
  const s = street(oneLane, 1);
  s.step(0.6, 0, undefined, false, anywhere);
  const [c] = s.cars();
  const theirs = [{ x: c.x, z: c.z + 30, yaw: 0 }];
  for (let i = 0; i < 300; i++) s.step(1 / 30, i / 30, undefined, false, anywhere, theirs);
  const gap = theirs[0].z - s.cars()[0].z;
  assert.ok(gap > 5 && gap < 12, `${gap}`);
});

test('once the server has its own, the unseen go and none set off again', () => {
  const s = street(oneLane, 4);
  run(s, 2);
  assert.equal(s.cars().length, 4);
  s.step(1 / 30, 3, undefined, true, () => false);
  assert.equal(s.cars().length, 0);
  run(s, 2);
  assert.equal(s.cars().length, 0);
});
