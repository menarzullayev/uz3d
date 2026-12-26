// Walking: walls, steps, jumping, cars and the car door.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  type Box,
  city,
  doorSpot,
  FOOT,
  type Keys,
  reachable,
  type Solids,
  walk,
  walker,
} from '../../../apps/web/src/people/foot.ts';
import { clipFor } from '../../../apps/web/src/people/motion.ts';

const none: Keys = { forward: false, back: false, left: false, right: false, run: false, jump: false };
const forward = { ...none, forward: true };
const run = (w: ReturnType<typeof walker>, keys: Keys, solids: Solids, seconds: number, dt = 1 / 60) => {
  for (let t = 0; t < seconds - 1e-9; t += dt) walk(w, keys, solids, dt);
};
const open = city([], [], () => {}, 0);

test('walking and running cover the ground, standing still does not', () => {
  const a = walker(0, 0, 0, 0);
  run(a, forward, open, 3);
  assert.ok(Math.abs(a.z - 3 * FOOT.walk) < 0.3 && Math.abs(a.x) < 1e-6, `${a.z}`);
  const b = walker(0, 0, 0, 0);
  run(b, { ...forward, run: true }, open, 3);
  assert.ok(Math.abs(b.pace - FOOT.run) < 0.01 && b.z > 2 * a.z, `${b.pace} ${b.z}`);
  run(b, none, open, 2);
  assert.equal(b.pace, 0);
});

test('left turns left and back turns the body round, not the view', () => {
  const w = walker(0, 0, 0, 0);
  run(w, { ...none, left: true }, open, 0.5);
  assert.ok(w.look > 1 && w.yaw === 0);
  const back = walker(0, 0, 0, 0);
  run(back, { ...none, back: true }, open, 1);
  assert.ok(back.z < -1 && back.look === 0);
});

test('a wall stops, even at a run in slow frames, and the legs stop with it', () => {
  const house = city([[-5, 4, 5, 4, 5, 9, -5, 9]], [], () => {}, 0);
  const w = walker(0, 0, 0, 0);
  run(w, { ...forward, run: true }, house, 4, 0.1);
  assert.ok(Math.abs(w.z - (4 - FOOT.radius)) < 0.02, `${w.z}`);
  assert.ok(w.pace < 0.1, `${w.pace}`);
  // At an angle one slides along it.
  const s = walker(0, 0, 3.5, 0.5);
  run(s, forward, house, 1);
  assert.ok(s.x > 0.4 && s.z <= 4 - FOOT.radius + 1e-6);
});

test('trunks and cars are walked round', () => {
  const tree = city([], [0.05, 3], () => {}, 0);
  const w = walker(0, 0, 0, 0);
  run(w, forward, tree, 4);
  assert.ok(Math.hypot(w.x - 0.05, w.z - 3) >= FOOT.radius + 0.18 - 1e-6 && w.x < -0.2);
  const car: Box = { x: 0, z: 5, yaw: Math.PI / 2, halfWidth: 0.9, halfLength: 2.2 };
  const parked = city([], [], (near) => near(car), 0);
  const p = walker(0.5, 0, 0, 0);
  run(p, forward, parked, 6);
  assert.ok(p.z <= 5 - 0.9 - FOOT.radius + 1e-6, `${p.z}`);
});

test('a low step is climbed, a high ledge is not, and one falls off it', () => {
  const stairs: Solids = { floor: (_, z) => (z < 2 ? 0 : z < 3 ? 0.3 : z < 4 ? 0.6 : 1.8), push: (x, z) => [x, z] };
  const w = walker(0, 0, 0, 0);
  run(w, forward, stairs, 5);
  assert.ok(w.z < 4 && w.z > 3.8 && Math.abs(w.y - 0.6) < 0.01, `${w.z} ${w.y}`);
  w.look = w.yaw = Math.PI;
  const down = { floor: (_: number, z: number) => (z > 3 ? 0.6 : -2), push: stairs.push };
  run(w, forward, down, 3);
  assert.equal(w.y, -2);
  assert.equal(w.grounded, true);
});

test('a jump goes up about a metre, lands, and cannot be repeated in the air', () => {
  const w = walker(0, 0, 0, 0);
  let top = 0;
  for (let i = 0; i < 90; i++) {
    walk(w, { ...none, jump: i < 30 }, open, 1 / 60);
    top = Math.max(top, w.y);
  }
  assert.ok(top > 0.75 && top < 1, `${top}`);
  assert.deepEqual([w.y, w.grounded], [0, true]);
  assert.equal(clipFor(3, false, 'run', undefined, false, true), 'jump');
});

test('the door spot is beside the left door for every heading', () => {
  for (const yaw of [0, 1, Math.PI, -2]) {
    const s = doorSpot(10, 20, yaw);
    const [dx, dz] = [s.x - 10, s.z - 20];
    assert.ok(Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) < 1e-9, 'level with the middle of the car');
    assert.ok(dx * Math.cos(yaw) - dz * Math.sin(yaw) > 1, 'on the left');
    assert.equal(s.yaw, yaw);
  }
  assert.ok(doorSpot(0, 0, 0, 1.3).x > 1.3 + FOOT.radius, 'clear of a wide van');
});

test('a wall between the car and the spot keeps the door shut, also a thin one', () => {
  const spot = doorSpot(0, 0, 0);
  assert.equal(reachable(open, 0, 0, spot), true);
  for (const at of [0.4, 0.87, 1.2]) {
    const fence = city([[at, -5, at, 5]], [], () => {}, 0);
    assert.equal(reachable(fence, 0, 0, spot), false, `${at}`);
  }
});
