import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kinds, size } from '../../src/ui/clip.ts';
import {
  at,
  canRecord,
  createReel,
  createStreetCamera,
  LONG,
  type Moment,
  mayShow,
  span,
  view,
} from '../../src/ui/reel.ts';
import type { CarState, Mine } from '../../src/vehicles/cars.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const own = (x: number, q = [0, 0, 0, 1], speed = x) =>
  ({
    me: true,
    flags: 0,
    pose: { p: [x, 0, 0], q, speed, steer: 0, spin: 0, susp: [0], damage: [0, 0, 0, 0] },
  }) as unknown as CarState;
const speedAtEnd = (moments: Moment[]) => (moments.at(-1)!.states[0] as Mine).pose.speed;
const other = (id: number, x: number, yaw = 0) => ({ id, x, y: 0, z: 0, yaw, speed: 0 }) as unknown as CarState;

test('twenty samples a second are kept, the last fifteen seconds of driving', () => {
  const reel = createReel();
  let asked = 0;
  const drive = (seconds: number, speed: number) => {
    for (let i = 0; i < seconds * 100; i++) reel.roll(0.01, speed, () => [own(asked++, undefined, speed)]);
  };
  drive(20, 10);
  const kept = reel.take();
  assert.ok(Math.abs(span(kept) - LONG) <= 50);
  // standing a minute adds only the first second of it, and a clip ends where the car was last on its way
  drive(60, 0);
  assert.equal(speedAtEnd(reel.take()), 0); // a second of standing: how the drive ended
  assert.ok(span(reel.take()) > LONG - 2000);
  drive(2, 0.5); // creeping in a jam is kept, but a clip ends a second after the car was last on its way
  assert.ok(reel.take().filter((m) => speedAtEnd([m]) < 1).length <= 21);
  assert.equal(speedAtEnd(reel.take()), 0);
  reel.cut();
  assert.equal(span(reel.take()), 0);
  drive(5, 2);
  assert.equal(reel.take().length, 0);
  assert.ok(kept.length > 280); // what was taken stays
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
  const spot = (): [number, number, number] => [1, 2.4, 14];
  const north = { p: [0, 0, 0] as [number, number, number], q: [0, 0, 0, 1] };
  near(view(0, north, 1.6, spot).eye[0], 6.5); // beside it
  near(view(0.3, north, 1.6, spot).eye[2], 6); // ahead of it
  assert.deepEqual(view(0.6, north, 1.6, spot).eye, [1, 2.4, 14]); // on the road ahead
  near(view(0.99, north, 1.6, spot).eye[1], 0.45); // by the wheel
  // turned a quarter: what was ahead is at +x
  const east = { p: [100, 0, 0] as [number, number, number], q: [0, Math.SQRT1_2, 0, Math.SQRT1_2] };
  near(view(0.3, east, 1.6, spot).eye[0], 106);
  near(view(0, north, 0.35, spot).eye[0], 13); // upright: twice as far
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

test("the street camera keeps to the middle of the road, ahead of the car on the car's own way", () => {
  // the car goes north (+z) in a lane 4 m east of the road's middle line
  const q = [0, 0, 0, 1];
  const moments = Array.from({ length: 41 }, (_, i) => ({
    t: i * 50,
    states: [{ me: true, flags: 0, pose: { p: [4, 0.6, i], q, speed: 20 } } as unknown as CarState],
  }));
  const car = { p: [4, 0.6, 0] as [number, number, number], q };
  const road = { p: [0, -50, 0, 100], width: 12 };
  const [x, y, z] = createStreetCamera(moments, () => [road])(0, car, 0.016);
  near(x, 0);
  near(y, 3);
  near(z, 12);
  // no road there: on the car's way, and straight on past the end of what was kept
  const late = createStreetCamera(moments, () => [])(1800, { p: [4, 0.6, 36], q }, 0.016);
  near(late[0], 4);
  near(late[2], 48);
});

test('a video with sound asks for a sound codec, one without does not', () => {
  assert.match(kinds(true)[0]!, /mp4a/);
  assert.ok(kinds(false).every((k) => !/mp4a|opus/.test(k)));
});

test('the clip is offered only where a video can be written and a canvas filmed', () => {
  assert.equal(canRecord(), false);
  Object.assign(globalThis, { MediaRecorder: class {}, HTMLCanvasElement: class {} });
  assert.equal(canRecord(), false);
  Object.assign(globalThis, {
    HTMLCanvasElement: class {
      captureStream() {}
    },
  });
  assert.equal(canRecord(), true);
});
