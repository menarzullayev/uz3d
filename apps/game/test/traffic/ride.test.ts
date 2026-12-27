// Riding a bus: the server decides who is on it, carries them, and never leaves anybody caught.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Flag, type InputMsg, type SlowFromClient, type SlowFromServer } from '@uz3d/core';
import type { GameCtx, Player } from '../../src/feature.ts';
import { trafficFeature } from '../../src/traffic/index.ts';
import { createRides } from '../../src/traffic/ride.ts';
import { World } from '../../src/world.ts';

const OPEN = Flag.Left | Flag.Right;

/** A world with one bus standing with its doors open, heading east, and a way to put players beside its front door. */
function city() {
  const world = new World();
  const heard = new Map<number, SlowFromServer[]>();
  let now = 1000;
  let deaf = false;
  const feature = trafficFeature(undefined, 0);
  feature.start!({
    world,
    now: () => now,
    provide: () => {},
    say: (id: number, m: SlowFromServer) => !deaf && !!heard.set(id, [...(heard.get(id) ?? []), m]),
  } as unknown as GameCtx);
  const vehicle = (model: string, x: number, z: number) => {
    const b = world.add(x, 1, z, now, { name: '', kind: 'traffic', model });
    b.yaw = Math.PI / 2;
    b.flags = OPEN;
    return b;
  };
  const bus = vehicle('bus-man', 100, 100);
  let seq = 0;
  const input = (x: number, z: number, flags: number = Flag.OnFoot): InputMsg => ({
    seq: ++seq,
    gas: 0,
    steer: 0,
    flags,
    x,
    y: 0,
    z,
    yaw: 0,
  });
  /** Somebody who has got out of their car beside the front door (heading east, the kerb side is +z). */
  function walker(dx = 4.6, dz = 2.8) {
    const body = world.add(100 + dx, 0.5, 100 + dz, now);
    const p = { account: `guest:${body.id}`, body } as Player;
    feature.join!(p);
    now += 2000;
    world.apply(body, input(body.x, body.z), now);
    assert.ok(body.car, 'on foot, the car left behind');
    return p;
  }
  return {
    world,
    feature,
    bus,
    walker,
    vehicle,
    input,
    now: () => now,
    pass: (ms: number) => {
      now += ms;
      feature.tick!(1 / 15);
    },
    deaf: (on: boolean) => {
      deaf = on;
    },
    ride: (p: Player, to: number | null) => feature.message!(p, { type: 'ride', bus: to } as SlowFromClient),
    last: (p: Player) => heard.get(p.body.id)?.at(-1) as Extract<SlowFromServer, { type: 'ride' }> | undefined,
  };
}

test('one gets on only an open bus of the traffic, from beside a door', () => {
  const c = city();
  const p = c.walker();
  const refused = (id: number, code: string) => {
    assert.equal(c.ride(p, id), true);
    assert.deepEqual(c.last(p), { type: 'ride', bus: null, code });
    assert.equal(p.body.held, undefined);
  };
  refused(54321, 'not-a-bus'); // nobody has this number
  refused(c.vehicle('car-cobalt', 104.6, 104).id, 'not-a-bus');
  refused(p.body.car!.id, 'not-a-bus');
  c.bus.flags = 0; // driving
  refused(c.bus.id, 'doors-closed');
  c.bus.flags = OPEN;
  const far = c.walker(4.6, 50);
  c.ride(far, c.bus.id);
  assert.equal(c.last(far)!.code, 'too-far');
  // The other side of the bus has no door.
  const behind = c.walker(4.6, -6);
  c.ride(behind, c.bus.id);
  assert.equal(c.last(behind)!.code, 'too-far');
  // In a car one does not get on.
  const driver = { account: 'guest:d', body: c.world.add(104.6, 0.5, 102.8, c.now()) } as Player;
  c.ride(driver, c.bus.id);
  assert.equal(c.last(driver)!.code, 'in-car');

  c.ride(p, c.bus.id);
  assert.deepEqual(c.last(p), { type: 'ride', bus: c.bus.id });
  c.ride(p, c.bus.id); // twice in one tick
  assert.deepEqual(c.last(p), { type: 'ride', bus: c.bus.id, code: 'riding' });
});

test('a rider is carried, cannot move by themselves, and is not seen but heard', () => {
  const c = city();
  const p = c.walker(),
    q = c.walker(3, 3);
  c.ride(p, c.bus.id);
  c.bus.flags = 0;
  Object.assign(c.bus, { x: 400, z: 120, speed: 9 });
  c.pass(100);
  assert.deepEqual([p.body.x, p.body.z, p.body.speed, p.body.flags], [400, 120, 9, Flag.OnFoot]);
  // Neither walking, nor the car door, nor a gesture.
  const car = p.body.car!;
  assert.equal(c.world.apply(p.body, c.input(401, 120, 1), c.now() + 2000), false);
  assert.deepEqual([p.body.x, p.body.flags, p.body.car], [400, Flag.OnFoot, car]);

  c.world.index();
  assert.ok(!c.world.near(q.body).includes(p.body), 'inside the bus, not in the street');
  assert.ok(c.world.near(q.body, true).includes(p.body), 'but there to talk with');
  // Two riders do not see each other as bodies either, and do hear each other.
  c.bus.flags = OPEN;
  Object.assign(q.body, { x: c.bus.x + 4.6, z: c.bus.z + 2.8 });
  c.ride(q, c.bus.id);
  c.pass(100);
  c.world.index();
  assert.ok(!c.world.near(q.body).includes(p.body));
  assert.ok(c.world.near(q.body, true).includes(p.body));
});

test('getting off a moving bus waits for the next stop, and the server checks the speed again at once', () => {
  const c = city();
  const p = c.walker();
  c.ride(p, c.bus.id);
  c.bus.flags = 0;
  c.ride(p, null);
  assert.deepEqual(c.last(p), { type: 'ride', bus: c.bus.id, code: 'next-stop' });
  Object.assign(c.bus, { x: 500 });
  c.pass(100);
  assert.ok(p.body.held, 'still aboard');
  c.bus.flags = OPEN;
  c.pass(100);
  assert.equal(p.body.held, undefined);
  // Beside the front door of the bus where it stands now, past the kerb.
  const at = c.last(p)!.at!;
  assert.ok(Math.abs(at[0] - 504.6) < 0.5 && Math.abs(at[2] - 102.8) < 0.5, `${at}`);
  assert.equal(c.last(p)!.bus, null);
  assert.equal(c.world.apply(p.body, c.input(560, 103), c.now()), false, 'no jump out of the bus');
  assert.equal(c.world.apply(p.body, c.input(at[0], at[2]), c.now() + 100), true);
});

test('nobody is caught: bus gone, doors that never open, at most forty aboard', () => {
  const c = city();
  const p = c.walker();
  c.ride(p, c.bus.id);
  c.bus.flags = 0;
  Object.assign(c.bus, { x: 900 });
  c.pass(100);
  c.deaf(true); // the word of being let down is not lost on a slow reader
  c.world.remove(c.bus.id);
  c.pass(100);
  c.deaf(false);
  c.pass(100);
  assert.equal(p.body.held, undefined);
  assert.equal(c.last(p)!.bus, null);
  assert.ok(Math.abs(p.body.x - 104.6) < 0.5, 'at the last stop, not on the road where the bus was');

  const bus = c.vehicle('bus-yutong', 100, 100);
  const riders = Array.from({ length: 41 }, () => c.walker(4.6, 2.8));
  for (const r of riders) c.ride(r, bus.id);
  assert.equal(c.last(riders[39])!.bus, bus.id);
  assert.equal(c.last(riders[40])!.code, 'full');
  bus.flags = 0;
  c.pass(170_000);
  assert.ok(riders[0].body.held);
  c.pass(20_000);
  assert.equal(riders[0].body.held, undefined);
});

test('who leaves while riding is kept at the last stop', () => {
  const c = city();
  const p = c.walker(9, 9);
  Object.assign(p.body, { x: 104.6, z: 102.8 });
  const car = p.body.car!;
  c.ride(p, c.bus.id);
  c.bus.flags = 0;
  Object.assign(c.bus, { x: 900 });
  c.pass(100);
  c.world.remove(p.body.id);
  c.feature.leave!(p);
  // What the saving reads: the car if there is one, else the body.
  const kept = p.body.car ?? p.body;
  assert.deepEqual([kept.x, kept.z], [100, 100]);
  assert.ok(!c.world.bodies.has(car.id), 'the car left behind goes with its owner');
});

test('put off between two stops, one is beside the bus there, not back at the last stop', () => {
  const world = new World();
  let now = 1000;
  const rides = createRides(
    { world, now: () => now, say: () => true } as unknown as GameCtx,
    (bus) => bus.y - 0.5,
    (bus) => [bus.x, bus.z + 6],
  );
  const bus = world.add(100, 1, 100, now, { name: '', kind: 'traffic', model: 'bus-man' });
  bus.yaw = Math.PI / 2;
  bus.flags = OPEN;
  const body = world.add(104.6, 0.5, 102.8, now);
  body.car = world.add(104.6, 0.5, 104, now);
  const p = { account: 'guest:a', body } as Player;
  rides.message(p, { type: 'ride', bus: bus.id } as SlowFromClient);
  Object.assign(bus, { x: 900, flags: 0 });
  for (const ms of [100, 190_000]) {
    now += ms;
    rides.tick();
  }
  assert.equal(body.held, undefined);
  assert.deepEqual([body.x, body.z], [900, 106]);
});

test('the three minutes count only while the bus gets nowhere, and a waiting rider asks it to pull in', () => {
  const world = new World();
  let now = 1000;
  const rides = createRides({ world, now: () => now, say: () => true } as unknown as GameCtx, (bus) => bus.y - 0.5);
  const bus = world.add(100, 1, 100, now, { name: '', kind: 'traffic', model: 'bus-man' });
  bus.yaw = Math.PI / 2;
  bus.flags = OPEN;
  const body = world.add(104.6, 0.5, 102.8, now);
  body.car = world.add(104.6, 0.5, 104, now);
  const p = { account: 'guest:a', body } as Player;
  rides.message(p, { type: 'ride', bus: bus.id } as SlowFromClient);
  bus.flags = 0;
  const run = (seconds: number, speed: number) => {
    for (let t = 0; t < seconds; t++) {
      now += 1000;
      bus.x += speed;
      rides.tick();
    }
  };
  run(600, 2); // ten minutes between stops at 7 km/h
  assert.ok(body.held, 'a bus that gets on keeps its riders');
  assert.deepEqual(rides.waiting(), []);
  rides.message(p, { type: 'ride', bus: null } as SlowFromClient);
  assert.deepEqual(rides.waiting(), [bus], 'no door has opened for over a minute');
  run(170, 0.5); // 30 m a minute is getting nowhere
  assert.ok(body.held);
  run(70, 0.5);
  assert.equal(body.held, undefined);
});
