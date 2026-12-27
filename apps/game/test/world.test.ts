import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Flag, MAX_SEEN, SIGHT } from '@uz3d/core';
import { plateFor } from '@uz3d/core/physics/plates';
import { type Body, PLAYERS, STRANGER, World } from '../src/world.ts';

test('near returns the nearest forty players and then the nearest of the rest, nearest first', () => {
  const w = new World();
  let s = 5;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const car = { name: '', kind: 'traffic' as const, model: 'car-cobalt' };
  for (let i = 0; i < 2000; i++) w.add((rnd() - 0.5) * 1600, 0, (rnd() - 0.5) * 1600, 0, rnd() < 0.3 ? STRANGER : car);
  // one spot so crowded that the search stops long before the edge of sight
  for (let i = 0; i < 300; i++) w.add(rnd() * 30, 0, rnd() * 30, 0, rnd() < 0.5 ? STRANGER : car);
  w.index();
  const all = [...w.bodies.values()];
  for (const me of [...all.slice(0, 60), ...all.slice(-60)]) {
    const d = (b: Body) => Math.hypot(b.x - me.x, b.z - me.z);
    const seen = all.filter((b) => b !== me && d(b) <= SIGHT).sort((a, b) => d(a) - d(b));
    const kept = seen.filter((b) => b.look.kind === 'player').slice(0, PLAYERS);
    const want = [...kept, ...seen.filter((b) => !kept.includes(b)).slice(0, MAX_SEEN - kept.length)];
    assert.deepEqual(
      w.near(me).map((b) => b.id),
      want.sort((a, b) => d(a) - d(b)).map((b) => b.id),
    );
  }
});

test('a crowd of cars does not push players out of sight', () => {
  const w = new World();
  const car = { name: '', kind: 'traffic' as const, model: 'car-cobalt' };
  const me = w.add(0, 0, 0, 0);
  const cars = Array.from({ length: 200 }, (_, i) => w.add(1 + i * 0.1, 0, 0, 0, car));
  const players = Array.from({ length: 50 }, (_, i) => w.add(100 + i, 0, 0, 0));
  w.index();
  // forty places for the players although every car is nearer, the other twenty for the nearest of the rest
  assert.deepEqual(w.near(me), [...cars.slice(0, MAX_SEEN - PLAYERS), ...players.slice(0, PLAYERS)]);
  for (const p of players.slice(5)) w.remove(p.id);
  w.index();
  assert.deepEqual(w.near(me), [...cars.slice(0, MAX_SEEN - 5), ...players.slice(0, 5)]);
});

test('movement: speed limit, city edge, old and wrapped sequence numbers', () => {
  const w = new World();
  const b = w.add(0, 0, 0, 0);
  const m = (seq: number, x: number, z = 0) => ({ seq, x, z, y: 0, yaw: Math.PI / 2, gas: 0, steer: 0, flags: 0 });
  assert.ok(w.apply(b, m(1, 20), 1000));
  assert.ok(Math.abs(b.speed - 20) < 0.01);
  assert.ok(!w.apply(b, m(1, 21), 1100), 'repeated number');
  assert.ok(!w.apply(b, m(2, 300), 1100), 'too fast');
  assert.ok(w.apply(b, m(3, 10), 2000));
  assert.ok(b.speed < 0, 'reverse');
  b.x = 25_990;
  assert.ok(!w.apply(b, m(4, 26_050), 3000), 'edge of the city');
  b.ack = 4294967295;
  b.x = 0;
  assert.ok(w.apply(b, m(0, 1), 4000), 'counter wrapped');
});

test('many small steps get no farther than one big one', () => {
  const w = new World();
  const b = w.add(0, 0, 0, 0);
  const go = (now: number, step: number) => {
    const from = b.ack;
    for (let i = 1; i <= 2000; i++)
      w.apply(b, { seq: from + i, x: b.x + step, y: b.y, z: 0, yaw: Math.PI / 2, gas: 1, steer: 0, flags: 0 }, now);
  };
  go(0, 2);
  assert.ok(b.x <= 5, `at once ${b.x}`);
  go(1000, 2);
  assert.ok(b.x > 60 && b.x <= 80, `after a second ${b.x}`);
  go(100_000, 2);
  assert.ok(b.x <= 230, `a long silence saves up two seconds only: ${b.x}`);
  assert.ok(Math.abs(b.speed) <= 75);
});

test('on foot: the car stays behind for everybody, walking is slow, getting in works only beside the car', () => {
  const w = new World();
  const b = w.add(0, 0, 0, 0, { name: 'A', kind: 'player', model: 'car-damas', paint: 3, plate: '01A' });
  let seq = 0;
  const go = (now: number, x: number, flags: number = Flag.OnFoot) =>
    w.apply(b, { seq: ++seq, x, y: 0, z: 0, yaw: 1, gas: 0, steer: 0, flags }, now);
  go(1000, 4, 0);
  assert.equal(w.bodies.size, 1);

  assert.ok(go(2000, 5, Flag.OnFoot | Flag.Horn));
  const car = b.car!;
  assert.deepEqual(car.look, { name: '', kind: 'parked', model: 'car-damas', paint: 3, plate: '01A' });
  const other = w.add(20, 0, 0, 2000);
  w.index();
  assert.deepEqual(w.near(b), [other], 'its own car takes no place in the list');
  assert.deepEqual(w.near(other), [b, car]);
  w.remove(other.id);
  assert.deepEqual([car.x, car.yaw, b.flags], [4, 1, Flag.OnFoot | Flag.Horn]);

  assert.ok(!go(3000, 60), 'no car speed on foot, and nothing saved up from the drive');
  assert.ok(go(4000, 12));
  assert.ok(b.speed <= 9);
  go(5000, 12, 0);
  assert.ok(b.car && b.flags & Flag.OnFoot, 'the car is 8 m away: still on foot, whatever the client says');
  assert.ok(!go(6000, 90, 0), 'and still slow');

  assert.ok(go(7000, 9));
  assert.ok(go(7100, 4, 0));
  assert.deepEqual([w.bodies.size, b.car, b.flags], [1, undefined, 0]);
  go(7200, 4);
  assert.equal(b.car, undefined, 'the door is not a drum');
  go(8200, 4);
  assert.equal(w.bodies.size, 2);
  w.remove(b.id);
  assert.equal(w.bodies.size, 0, 'the car leaves with its owner');
});

test('a car left behind keeps the number it was seen with', () => {
  const w = new World();
  const b = w.add(0, 0, 0, 0, { name: 'A', kind: 'player', model: 'car-damas' });
  w.apply(b, { seq: 1, x: 0, y: 0, z: 0, yaw: 0, gas: 0, steer: 0, flags: Flag.OnFoot }, 1000);
  assert.equal(b.car!.look.plate, plateFor(b.id));
});

test('a client that sits while its car is out of reach is sat in it, where it was left', () => {
  const w = new World();
  const b = w.add(0, 0, 0, 0, { name: 'A', kind: 'player', model: 'car-damas' });
  let seq = 0;
  const go = (now: number, x: number, flags: number) =>
    w.apply(b, { seq: ++seq, x, y: 0, z: 0, yaw: 1, gas: 0, steer: 0, flags }, now);
  go(1000, 4, 0);
  go(2000, 5, Flag.OnFoot); // the car stays at 4
  go(4000, 15, Flag.OnFoot);
  go(5000, 15, 0);
  go(6000, 15, 0);
  assert.ok(b.car, 'not at once: the answer to getting in may only be late');
  assert.ok(!go(6600, 15, 0), 'the place claimed is not the place of the car');
  assert.deepEqual([b.car, b.x, b.flags, w.bodies.size], [undefined, 4, 0, 1]);
  assert.ok(go(6700, 4, 0), 'corrected, it drives on');
  // a long walk from the car is not undone by saying one sits in it
  go(9000, 5, Flag.OnFoot);
  b.x += 200;
  for (const now of [11_000, 13_000, 15_000]) go(now, b.x, 0);
  assert.ok(b.car && b.x > 200, 'still walking, far from the car');
});

test('a car on a bridge above somebody is not beside them, however long they say they sit in it', () => {
  const w = new World();
  const b = w.add(0, 6, 0, 0, { name: 'A', kind: 'player', model: 'car-damas' });
  let seq = 0;
  const go = (now: number, y: number, flags: number) =>
    w.apply(b, { seq: ++seq, x: 0, y, z: 0, yaw: 0, gas: 0, steer: 0, flags }, now);
  go(1000, 6, Flag.OnFoot); // the car stays on the deck
  go(3000, 0, Flag.OnFoot); // down the stairs
  for (const now of [5000, 7000, 9000]) go(now, 0, 0);
  assert.ok(b.car && b.flags & Flag.OnFoot, 'still on foot under the bridge');
});
