// Driving on the tiles of the city: slopes, a bridge, a cutting with a road across it, walls that come and go.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LIFT, surface } from '../src/physics/terrain.ts';
import { drivingPhysics, type Input, type Level, type Physics, type PhysicsTile } from '../src/physics.ts';

const DT = 1 / 120;
const go: Input = { gas: 0.6, brake: 0, steer: 0, hand: false };
const back: Input = { gas: 0, brake: 1, steer: 0, hand: false };
const full: Input = { gas: 1, brake: 0, steer: 0, hand: false };
const flat = () => 0;
const level = (x: number, z: number, yaw = 0): Level => ({
  world: { outlines: [], trunks: [] },
  terrain: true,
  start: { x, z, yaw },
  ramp: { x: 1e5, z: 1e5, yaw: 0, w: 5, l: 9, h: 1.5 },
  props: [],
  traffic: new Float32Array(),
  trafficCount: 0,
});
/** A tile whose ground is `height` of world x and z. */
const tile = (x0: number, z0: number, height: (x: number, z: number) => number): PhysicsTile => ({
  heights: Array.from({ length: 289 }, (_, k) => height(x0 + (k % 17) * 16, z0 + Math.floor(k / 17) * 16)),
  buildings: [],
  posts: [],
  roads: [],
});
/** A road along x = 128, a point every 8 metres, at the height `y` of z. */
const street = (y: (z: number) => number): PhysicsTile['roads'][number] => {
  const zs = Array.from({ length: 33 }, (_, i) => i * 8);
  return {
    id: 'r',
    nodes: ['a', 'b'],
    line: zs.flatMap((z) => [128, z]),
    y: zs.map(y),
    width: 8,
    lanes: [1, 1],
    kind: 'primary',
    speed: 60,
  };
};
function run(p: Physics, seconds: number, i: Input = go, each?: (x: number, road: number, z: number) => unknown) {
  for (let t = 0; t < seconds; t += DT) {
    p.step(DT, i);
    const [x, y, z] = p.pose().p;
    if (each?.(x, y - p.ride, z)) return;
  }
}

test('the car waits for its tile, then stands on the ground and climbs a slope', async () => {
  const p = await drivingPhysics(level(128, 20), 'cobalt');
  const hill = (_x: number, z: number) => 30 + 0.06 * z;
  run(p, 1);
  assert.deepEqual(p.pose().p[2], 20, 'no tile yet, no movement');
  assert.equal(p.ground(128, 20), undefined);
  p.add('a', 0, 0, tile(0, 0, hill));
  p.add('b', 0, 256, tile(0, 256, hill));
  assert.ok(Math.abs(p.ground(128, 20)!.y - (hill(0, 20) + LIFT)) < 1e-6);
  assert.ok(p.ground(128, 20)!.normal[2] < -0.05, 'the ground leans back');
  let worst = 0;
  run(p, 25, go, (x, road, z) => {
    if (z > 30) worst = Math.max(worst, Math.abs(road - p.ground(x, z)!.y));
    return z > 350;
  });
  assert.ok(p.pose().p[2] > 350, `drove to z = ${p.pose().p[2]}`);
  assert.ok(worst < 0.2, `left the ground by ${worst} m`);
});

const valley = (_x: number, z: number) => (z > 90 && z < 170 ? -8 : 0);

test('a bridge carries the car over a valley; without it the car goes down', async () => {
  for (const bridge of [true, false]) {
    const p = await drivingPhysics(level(128, 20), 'cobalt');
    const t = tile(0, 0, valley);
    if (bridge) t.roads = [street(() => 0)];
    p.add('a', 0, 0, t);
    p.add('b', 0, 256, tile(0, 256, valley));
    let lowest = 9;
    run(p, 30, go, (_x, road, z) => {
      lowest = Math.min(lowest, road);
      return z > 230;
    });
    if (bridge) assert.ok(p.pose().p[2] > 230 && lowest > -0.15, `z ${p.pose().p[2]}, lowest ${lowest}`);
    else assert.ok(lowest < -3, `lowest ${lowest}`);
  }
});

const dip = (z: number) => -6 * Math.min(1, Math.max(0, Math.min(z - 40, 216 - z) / 60));

test('a cutting leads under the ground, and a road across it stays on top', async () => {
  const t = tile(0, 0, () => 0);
  t.roads = [street(dip)];
  const down = await drivingPhysics(level(128, 20), 'cobalt');
  down.add('a', 0, 0, t);
  down.add(
    'b',
    0,
    256,
    tile(0, 256, () => 0),
  );
  let deepest = 0;
  run(down, 30, go, (_x, road, z) => {
    deepest = Math.min(deepest, road);
    return z > 240;
  });
  assert.ok(deepest < -5.5, `went down to ${deepest}`);
  const [, y, z] = down.pose().p;
  assert.ok(z > 240 && Math.abs(y - down.ride - LIFT) < 0.15, `came out at z ${z}, height ${y - down.ride}`);

  const across = await drivingPhysics(level(60, 128, Math.PI / 2), 'cobalt');
  across.add('a', 0, 0, t);
  let low = 9;
  run(across, 12, go, (x, road) => {
    low = Math.min(low, road);
    return x > 200;
  });
  assert.ok(across.pose().p[0] > 200 && low > 0, `x ${across.pose().p[0]}, lowest ${low}`);
});

test('walls and trunks come and go with their tiles, a building shared by two is one', async () => {
  const house = { id: 'w1', outline: [100, 60, 156, 60, 156, 80, 100, 80], height: 9, base: 0 };
  const p = await drivingPhysics(level(128, 20), 'cobalt');
  const flat = () => 0;
  const near: PhysicsTile = { ...tile(0, 0, flat), buildings: [house] };
  // The neighbour holds the same building, in its own metres.
  const far: PhysicsTile = {
    ...tile(-256, 0, flat),
    buildings: [{ ...house, outline: house.outline.map((v, i) => (i % 2 ? v : v + 256)) }],
  };
  const drive = () => {
    p.reset();
    run(p, 9);
    return p.pose().p[2];
  };
  p.add('near', 0, 0, near);
  p.add('far', -256, 0, far);
  assert.ok(drive() < 60, 'stopped by the wall');
  p.remove('far');
  assert.ok(drive() < 60, 'the near tile still holds it');
  p.add('far', -256, 0, far);
  p.remove('near');
  p.add('near', 0, 0, tile(0, 0, flat));
  assert.ok(drive() < 60, 'the far tile still holds it');
  p.remove('far');
  assert.ok(drive() > 85, 'gone with the last tile');
  p.add('near', 0, 0, { ...tile(0, 0, flat), posts: [128, 60, 0.3] });
  assert.ok(drive() < 60, 'stopped by the trunk');
});

test('a yard wall stops the fastest run at it, and goes with its tile', async () => {
  const flat = () => 0;
  const p = await drivingPhysics(level(128, 20), 'malibu');
  // Two kilometres of flat ground: the car needs most of it to pass 150 km/h.
  for (let iz = 0; iz < 8; iz++) p.add(`t${iz}`, 0, iz * 256, tile(0, iz * 256, flat));
  const walled = { ...tile(0, 1536, flat), walls: [{ line: [60, 1900 - 1536, 196, 1900 - 1536], height: 1.2 }] };
  p.add('t6', 0, 1536, walled);
  let fastest = 0;
  run(p, 60, go, () => {
    fastest = Math.max(fastest, p.pose().speed);
  });
  assert.ok(fastest > 150 / 3.6, `it came at ${fastest * 3.6} km/h`);
  assert.ok(p.pose().p[2] < 1900, `stopped before the wall, at z ${p.pose().p[2]}`);
  p.add('t6', 0, 1536, tile(0, 1536, flat));
  p.reset();
  run(p, 60);
  assert.ok(p.pose().p[2] > 1900, 'gone with its tile');
});

test('the terrain height follows the two triangles a cell is drawn with', () => {
  const heights = new Array(289).fill(0);
  heights[17 + 1] = 4; // the far corner of the first cell
  // On the diagonal from the near corner to the far one the height is half, not the quarter of a bilinear blend.
  assert.equal(surface(heights, 8, 8).y, 2);
  assert.equal(surface(heights, 8, 4).y, 1);
});

test('a road cut where the cutting begins still carries the car in', async () => {
  const whole = street(dip);
  const piece = (from: number, to: number) => ({
    ...whole,
    line: whole.line.slice(from * 2, to * 2 + 2),
    y: whole.y.slice(from, to + 1),
  });
  const t = tile(0, 0, () => 0);
  t.roads = [piece(0, 5), piece(5, 32)];
  const p = await drivingPhysics(level(128, 20), 'cobalt');
  p.add('a', 0, 0, t);
  p.add(
    'b',
    0,
    256,
    tile(0, 256, () => 0),
  );
  let under = 9;
  run(p, 30, go, (_x, road, z) => {
    under = Math.min(under, road - dip(Math.min(z, 256)));
    return z > 240;
  });
  assert.ok(p.pose().p[2] > 240 && under > -0.5, `z ${p.pose().p[2]}, ${under} m below the road`);
});

test('the car stops where the city ends and goes on when the next tile comes', async () => {
  const p = await drivingPhysics(level(128, 200), 'cobalt');
  p.add(
    'a',
    0,
    0,
    tile(0, 0, () => 0),
  );
  run(p, 12);
  assert.ok(p.pose().p[2] < 257 && Math.abs(p.pose().speed) < 0.5, `z ${p.pose().p[2]}, ${p.pose().speed} m/s`);
  p.add(
    'b',
    0,
    256,
    tile(0, 256, () => 0),
  );
  run(p, 12);
  assert.ok(p.pose().p[2] > 280, `z ${p.pose().p[2]}`);
});

// At an angle the car slides along the edge into the corner, so there the tile to the east lets it on.
for (const [model, yaw, east] of [
  ['cobalt', 0, 0],
  ['cobalt', 0.6, 1],
  ['yutong', 0, 0],
] as const)
  test(`half a minute of full gas against a missing tile does not tip the ${model} (${yaw} rad)`, async () => {
    const p = await drivingPhysics(level(100, 200, yaw), model);
    p.add('a', 0, 0, tile(0, 0, flat));
    const along = () => p.pose().p[east ? 0 : 2];
    /** How far the car's own up points away from up, as 1 - cosine. */
    const tilt = () => {
      const [x, , z] = p.pose().q;
      return 2 * (x * x + z * z);
    };
    let worst = 0;
    run(p, 6);
    run(p, 30, full, () => void (worst = Math.max(worst, tilt())));
    assert.ok(worst < 0.01, `tilt ${worst}`);
    const held = along();
    assert.ok(held > 245 && held < 256, `held at ${held}`);
    run(p, 6, back);
    assert.ok(along() < held - 3, 'it can back away from the edge');
    run(p, 6, full);
    p.add('b', east * 256, (1 - east) * 256, tile(east * 256, (1 - east) * 256, flat));
    run(p, 12, full);
    assert.ok(along() > 275 && tilt() < 0.01, `${along()}, tilt ${tilt()}`);
  });

test('beside a missing tile a car changes, starts and lands without getting stuck', async () => {
  // changing: a bus does not fit there, a small car does, and both ways the car drives on
  const p = await drivingPhysics(level(100, 200), 'cobalt');
  p.add('a', 0, 0, tile(0, 0, flat));
  run(p, 12, full);
  assert.equal(p.use('yutong'), false, 'no room for a bus in front of the edge');
  assert.ok(p.use('matiz'));
  const at = p.pose().p[2];
  run(p, 5, back);
  assert.ok(p.pose().p[2] < at - 3, `backs away after the change: ${p.pose().p[2]}`);

  // put down with the nose over the edge
  const q = await drivingPhysics(level(100, 254.5), 'cobalt');
  q.add('a', 0, 0, tile(0, 0, flat));
  run(q, 3, { ...back, brake: 0 });
  assert.ok(q.pose().p[2] < 254.5 && Math.abs(q.pose().q[0]) < 0.05, `pushed back upright: ${q.pose().p[2]}`);
  run(q, 5, back);
  assert.ok(q.pose().p[2] < 250);

  // falling off a ledge right in front of the edge
  const r = await drivingPhysics(level(100, 190), 'cobalt');
  r.add(
    'a',
    0,
    0,
    tile(0, 0, (_x, z) => (z > 224 ? 0 : 6)),
  );
  run(r, 15, full);
  const held = r.pose().p[2];
  assert.ok(held < 256, `z ${held}`);
  run(r, 5, back);
  assert.ok(r.pose().p[2] < held - 2, `backs away after the fall: ${held} -> ${r.pose().p[2]}`);
});

const idle: Input = { gas: 0, brake: 0, steer: 0, hand: false };

test('with no key pressed a car stands on a slope, whichever way it faces', async () => {
  for (const slope of [0.05, 0.2])
    for (const yaw of [0, Math.PI, Math.PI / 2, 2.4]) {
      const p = await drivingPhysics(level(128, 128, yaw), 'cobalt');
      p.add(
        'a',
        0,
        0,
        tile(0, 0, (_x, z) => slope * z),
      );
      run(p, 3, idle);
      const [x, , z] = p.pose().p;
      run(p, 30, idle);
      const [x1, , z1] = p.pose().p;
      const moved = Math.hypot(x1 - x, z1 - z);
      assert.ok(moved < 0.3, `${slope} at yaw ${yaw}: crept ${moved} m in 30 s`);
      assert.ok(Math.abs(p.pose().speed) < 0.05, `${slope} at yaw ${yaw}: ${p.pose().speed} m/s`);
    }
});

test('keys let go at walking pace stop the car gently, and gas still moves it off the hold', async () => {
  const p = await drivingPhysics(level(128, 20), 'cobalt');
  const hill = (_x: number, z: number) => 0.2 * z;
  p.add('a', 0, 0, tile(0, 0, hill));
  run(p, 2, idle);
  run(p, 5, full);
  assert.ok(p.pose().speed > 3, `drove off uphill at ${p.pose().speed} m/s`);
  // Gravity takes the speed off; under 2 m/s the brakes take the rest.
  run(p, 8, idle);
  assert.ok(Math.abs(p.pose().speed) < 0.05, `stands: ${p.pose().speed}`);
  const z = p.pose().p[2];
  run(p, 10, idle);
  assert.ok(Math.abs(p.pose().p[2] - z) < 0.1);
});

test('the unseen fence round a tile that has not come stops the car and dents nothing', async () => {
  const p = await drivingPhysics(level(128, 20), 'cobalt');
  p.add('a', 0, 0, tile(0, 0, flat));
  run(p, 20, full);
  assert.ok(p.pose().p[2] < 256 && p.pose().p[2] > 240, `stopped at ${p.pose().p[2]}`);
  assert.deepEqual(p.pose().damage, [0, 0, 0, 0]);
});
