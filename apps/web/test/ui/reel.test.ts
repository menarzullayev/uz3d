import assert from 'node:assert/strict';
import { test } from 'node:test';
import { size } from '../../src/ui/clip.ts';
import { at, createReel, LONG, mayShow, span, view } from '../../src/ui/reel.ts';
import type { CarState, Mine } from '../../src/vehicles/cars.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const own = (x: number, q = [0, 0, 0, 1]) =>
  ({
    me: true,
    flags: 0,
    pose: { p: [x, 0, 0], q, speed: x, steer: 0, spin: 0, susp: [0], damage: [0, 0, 0, 0] },
  }) as unknown as CarState;
const other = (id: number, x: number, yaw = 0) => ({ id, x, y: 0, z: 0, yaw, speed: 0 }) as unknown as CarState;

test('twenty samples a second are kept, the last fifteen seconds of them', () => {
  const reel = createReel();
  let asked = 0;
  for (let t = 0; t <= 20_000; t += 10) reel.roll(t, () => [own(asked++)]);
  const kept = reel.take();
  assert.equal(asked, 401);
  assert.equal(span(kept), LONG);
  reel.cut();
  assert.equal(reel.take().length, 0);
  assert.equal(span(reel.take()), 0);
  assert.equal(kept.length, 301); // what was taken stays
});

test('between two samples the cars move smoothly, turning the shorter way', () => {
  const moments = [
    { t: 100, states: [own(0), other(1, 0, 3.1)] },
    { t: 200, states: [own(10, [0, 0, 0, -1]), other(1, 4, -3.1), other(2, 7)] },
  ];
  const [mine, car, newcomer] = at(moments, 50) as [Mine, { x: number; yaw: number }, { x: number }];
  near(mine.pose.p[0], 5);
  near(mine.pose.speed, 5);
  near(mine.pose.q[3], 1);
  near(car.x, 2);
  near(Math.abs(car.yaw), Math.PI);
  assert.equal(newcomer.x, 7);
  near((at(moments, 9999)[0] as Mine).pose.p[0], 10);
});

test('the four cameras go with the car, wherever it heads', () => {
  const north = { p: [0, 0, 0] as [number, number, number], q: [0, 0, 0, 1] };
  near(view(0, north, 1.6).eye[0], 6.5); // beside it
  near(view(0.3, north, 1.6).eye[2], 6); // ahead of it
  near(view(0.6, north, 1.6).eye[1], 9); // above it
  near(view(0.99, north, 1.6).eye[1], 0.45); // by the wheel
  // turned a quarter: what was ahead is at +x
  const east = { p: [100, 0, 0] as [number, number, number], q: [0, Math.SQRT1_2, 0, Math.SQRT1_2] };
  near(view(0.3, east, 1.6).eye[0], 106);
  near(view(0, north, 0.35).eye[0], 13); // upright: twice as far
});

test('it waits for the car to stand, unless it crashed or the race ended', () => {
  assert.equal(mayShow(10, 0, 0, false), false);
  assert.ok(mayShow(1.3, 0, 0, false) && mayShow(10, 0.1, 0.3, false) && mayShow(10, 0, 0, true));
});

test('the video is at least 720 high, never more than 1080, and even', () => {
  assert.deepEqual(size(1280, 720, false), [1280, 720]);
  assert.deepEqual(size(3840, 2160, false), [1920, 1080]);
  assert.deepEqual(size(1170, 2532, true), [720, 1558]);
});
