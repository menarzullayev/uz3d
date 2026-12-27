// Who drives by hand is watched: a red light, speeding and the wrong side are told once each.
import assert from 'node:assert/strict';
import test from 'node:test';
import { colour } from '@uz3d/core/physics/signals';
import { type Edge, Roads } from '../../src/traffic/roads.ts';
import { createWatch, type Offence } from '../../src/traffic/watch.ts';

const AT: Record<string, [number, number]> = {
  a: [-400, 0],
  b: [0, 0],
  c: [400, 0],
  d: [0, -200],
  e: [0, 200],
  f: [-200, 500],
  g: [200, 500],
};
const road = (a: string, b: string, lanes: [number, number]): Edge => ({
  id: `${a}-${b}`,
  a,
  b,
  line: [...AT[a], ...AT[b]],
  lanes,
  width: (lanes[0] + lanes[1]) * 3.5,
  speed: 60,
  kind: 'primary',
});
// An east-west avenue with a lit crossroads at b, and a one-way street to the east farther south.
const roads = new Roads(
  [
    road('a', 'b', [2, 2]),
    road('b', 'c', [2, 2]),
    road('d', 'b', [1, 1]),
    road('b', 'e', [1, 1]),
    road('f', 'g', [2, 0]),
  ],
  [],
  ['b'],
);

/** Drives one car straight for some seconds from `t`, looking where it goes, and gathers what is told. */
function drive(
  watch: ReturnType<typeof createWatch>,
  [x, z]: [number, number],
  [vx, vz]: [number, number],
  seconds: number,
  t: number,
  /** How often the car's place arrives, in looks. */
  every = 1,
) {
  const told: Offence[] = [];
  for (let i = 0; i <= seconds * 10; i++) {
    const seen = (i - (i % every)) / 10;
    told.push(...watch([[1, x + vx * seen, z + vz * seen, Math.atan2(vx, vz)]], t + i / 10));
  }
  return told;
}
const kinds = (told: Offence[]) => told.map((v) => v.kind);

test('speeding is told once while it lasts, and not as somebody appears', () => {
  const watch = createWatch(roads);
  // 25 m/s = 90 km/h on a 60 street, in the right lane eastbound.
  const told = drive(watch, [-390, 5], [25, 0], 12, 1000);
  assert.deepEqual(kinds(told), ['speed']);
  assert.deepEqual([told[0].speed, told[0].limit], [90, 60]);
  // At 75 km/h nothing: within the allowance.
  assert.deepEqual(drive(createWatch(roads), [-390, 5], [75 / 3.6, 0], 12, 0), []);
  // Put somewhere else: judged again only after a while.
  assert.deepEqual(drive(watch, [-390, 5], [25, 0], 4, 1013), []);
});

test('the wrong side of a two-way road and the wrong end of a one-way street', () => {
  // Eastbound on the north half: the oncoming side.
  assert.deepEqual(kinds(drive(createWatch(roads), [-390, -5], [12, 0], 15, 0)), ['wrong-way']);
  assert.deepEqual(drive(createWatch(roads), [-390, 5], [12, 0], 15, 0), []);
  assert.deepEqual(kinds(drive(createWatch(roads), [180, 500], [-12, 0], 15, 0)), ['wrong-way']);
  assert.deepEqual(drive(createWatch(roads), [-180, 500], [12, 0], 15, 0), []);
  // The car's place arrives only every third look.
  assert.deepEqual(kinds(drive(createWatch(roads), [-390, -5], [12, 0], 15, 0, 3)), ['wrong-way']);
  // In the right lane and looking a little off the road's line, far along it: still the right side.
  assert.deepEqual(drive(createWatch(roads), [-150, 2], [12, 0.2], 10, 0), []);
});

test('crossing the line at red is told, at green it is not', () => {
  const light = roads.lights.get('b')!,
    east = Math.PI / 2;
  // 10 m/s from 140 m short: the line is crossed after some 13 s.
  const over = (start: number) => drive(createWatch(roads), [-140, 5], [10, 0], 16, start);
  const cut = roads.cut('b', 400),
    crossing = (140 - cut) / 10;
  const times = Array.from({ length: 120 }, (_, i) => i);
  const red = times.find((t) => [-2, 0, 1].every((d) => colour(light, east, t + crossing + d) === 'red'))!,
    green = times.find((t) => [-1, 0, 1].every((d) => colour(light, east, t + crossing + d) === 'green'))!;
  assert.deepEqual(kinds(over(red)), ['red-light']);
  assert.deepEqual(over(green), []);
  // A nose over the line: the car stops one metre past it.
  const watch = createWatch(roads),
    until = crossing + 0.1;
  const nose = drive(watch, [-140, 5], [10, 0], until, red);
  nose.push(...drive(watch, [1 - cut, 5], [1e-9, 0], 3, red + until + 0.1));
  assert.deepEqual(nose, []);
});
