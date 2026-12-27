// Every vehicle of the table is driven: it must do what its specification says and never go through anything.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { VEHICLES, type VehicleKey } from '../src/physics/vehicles.ts';
import { drivingPhysics, type Input, type Level, type Physics } from '../src/physics.ts';

const box = (x0: number, z0: number, x1: number, z1: number) => [x0, z0, x1, z0, x1, z1, x0, z1];
const level = (outlines: number[][] = [], trunks: number[] = []): Level => ({
  world: { outlines, trunks },
  start: { x: 0, z: 0, yaw: 0 },
  ramp: { x: 200, z: 40, yaw: 0, w: 5, l: 9, h: 1.5 },
  props: [],
  traffic: new Float32Array(0),
  trafficCount: 0,
});
const idle: Input = { gas: 0, brake: 0, steer: 0, hand: false },
  go = { ...idle, gas: 1 },
  stop = { ...idle, brake: 1 },
  DT = 1 / 120;
/** Drives for `seconds`, or until `each` says stop. Returns the time used. */
function run(p: Physics, seconds: number, i: Input | (() => Input), each?: () => unknown) {
  for (let t = 0; t < seconds; t += DT) {
    p.step(DT, typeof i === 'function' ? i() : i);
    if (each?.()) return t;
  }
  return seconds;
}
async function ready(kind: VehicleKey, l = level()) {
  const p = await drivingPhysics(l, kind);
  run(p, 1.5, idle);
  return p;
}
const up = (q: number[]) => 1 - 2 * (q[0] ** 2 + q[2] ** 2);
const yaw = (q: number[]) => Math.atan2(2 * (q[0] * q[2] + q[3] * q[1]), 1 - 2 * (q[0] ** 2 + q[1] ** 2));
/** How far the drawn wheel centres are from where a wheel on the road would be, m (as the client draws them). */
function wheelGap(p: Physics, spec: (typeof VEHICLES)[VehicleKey]) {
  const {
    p: at,
    q: [x, y, z, w],
    susp,
  } = p.pose();
  return Math.max(
    ...susp.map((s, k) => {
      const vx = (k % 2 ? -1 : 1) * (spec.track / 2),
        vy = spec.wheel - p.ride - s,
        vz = spec.axles[k < 2 ? 0 : 1];
      const high = at[1] + 2 * (x * y + w * z) * vx + (1 - 2 * (x * x + z * z)) * vy + 2 * (y * z - w * x) * vz;
      return Math.abs(high - spec.wheel);
    }),
  );
}
const within = (value: number, low: number, high: number, what: string) =>
  assert.ok(
    value >= low && value <= high,
    `${what}: ${value.toFixed(2)}, expected ${low.toFixed(2)}..${high.toFixed(2)}`,
  );

test('every vehicle of the fleet has its physics, at the same length and width', () => {
  const file = path.join(import.meta.dirname, '../../../pipeline/cars/cars.json');
  const fleet: Record<string, { size: number[] }> = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(VEHICLES).sort(), Object.keys(fleet).sort());
  for (const [kind, spec] of Object.entries(VEHICLES))
    assert.deepEqual(spec.size.slice(0, 2), fleet[kind].size.slice(0, 2), kind);
});

const table: Record<string, Record<string, number>> = {};
for (const [kind, spec] of Object.entries(VEHICLES) as [VehicleKey, (typeof VEHICLES)[VehicleKey]][]) {
  test(`${kind} stands, accelerates, brakes and turns like the real one`, async () => {
    const [kmh, seconds] = spec.accel;
    const p = await ready(kind);
    within(p.pose().p[1], p.ride - 0.02, p.ride + 0.02, 'standing height');
    within(wheelGap(p, spec), 0, 0.006, 'wheels on the road, m');
    within(Math.abs(p.pose().speed), 0, 0.05, 'standing speed');

    const t = run(p, 60, go, () => p.pose().speed > kmh / 3.6);
    within(t, seconds * 0.9, seconds * 1.1, `0-${kmh} km/h, s`);
    const from = p.pose().p[2];
    run(p, 20, stop, () => p.pose().speed < 0.3);
    const braked = p.pose().p[2] - from,
      ideal = (kmh / 3.6) ** 2 / (2 * spec.brake);
    within(braked, ideal * 0.8, ideal * 1.15, `braking from ${kmh} km/h, m`);
    within(Math.abs(p.pose().p[0]), 0, 1, 'drift off a straight line, m');

    // Full lock at walking pace: the outer front wheel draws the turning circle.
    p.reset();
    run(p, 1, idle);
    const xs: number[] = [],
      zs: number[] = [];
    let turned = 0,
      last = 0;
    run(
      p,
      200,
      () => ({ gas: p.pose().speed < 0.8 ? 0.2 : 0, brake: 0, steer: 1, hand: false }),
      () => {
        const { p: at, q } = p.pose(),
          a = yaw(q),
          [x, z] = [-spec.track / 2, spec.axles[0]];
        xs.push(at[0] + x * Math.cos(a) + z * Math.sin(a));
        zs.push(at[2] - x * Math.sin(a) + z * Math.cos(a));
        turned += Math.abs(Math.atan2(Math.sin(a - last), Math.cos(a - last)));
        last = a;
        return turned > 3 * Math.PI;
      },
    );
    const from_ = Math.floor(xs.length / 3); // skip the part where the wheel is still being turned
    const span = (v: number[]) => v.slice(from_).reduce((m, q) => [Math.min(m[0], q), Math.max(m[1], q)], [1e9, -1e9]);
    const [x0, x1] = span(xs),
      [z0, z1] = span(zs),
      circle = (x1 - x0 + z1 - z0) / 2;
    within(circle, spec.circle * 0.9, spec.circle * 1.12, 'turning circle, m');

    // A hard turn at speed leaves it on its wheels.
    p.reset();
    run(p, 1, idle);
    run(p, 60, go, () => p.pose().speed > spec.top / 3.6 / 2);
    let lowest = 1;
    run(p, 3, { gas: 0.4, brake: 0, steer: 1, hand: false }, () => {
      lowest = Math.min(lowest, up(p.pose().q));
    });
    within(lowest, 0.85, 1, 'stays upright');

    p.reset();
    run(p, 1, idle);
    run(p, 6, stop);
    within(p.pose().speed, -10, -1.5, 'reverse, m/s');
    table[kind] = { seconds: +t.toFixed(1), brake_m: +braked.toFixed(0), circle_m: +circle.toFixed(1) };
  });

  test(`${kind} reaches its top speed and is stopped by a wall`, async () => {
    const p = await ready(kind);
    let top = 0;
    run(p, 90, go, () => {
      top = Math.max(top, p.pose().speed * 3.6);
    });
    within(top, spec.top * 0.94, spec.top * 1.02, 'top speed, km/h');

    const wall = await ready(kind, level([box(-60, 300, 60, 320)]));
    let nose = 0;
    run(wall, 45, go, () => {
      nose = Math.max(nose, wall.pose().p[2] + spec.size[0] / 2);
    });
    within(nose, 299, 300.5, 'the nose at the wall, m');
    within(Math.abs(wall.pose().speed), 0, 6, 'speed after the wall, m/s');
  });
}

test('a loaded bus or truck pulls away gently', async () => {
  for (const kind of ['yutong', 'man', 'citiport', 'isuzu'] as const) {
    const p = await ready(kind);
    run(p, 1, go);
    within(p.pose().speed, 0.8, 1.5, `${kind} after one second, m/s`);
  }
});

test('a tree stops the car, a ramp throws it, the hand brake makes it slide', async () => {
  const tree = await ready('cobalt', level([], [0, 120]));
  let near = 0;
  run(tree, 20, go, () => {
    if (Math.abs(tree.pose().p[0]) < 0.3) near = Math.max(near, tree.pose().p[2]);
  });
  within(near, 115, 119, 'stopped by the tree at, m');

  const l = level();
  l.start = { x: 200, z: 0, yaw: 0 };
  const jump = await ready('cobalt', l);
  let high = 0;
  run(jump, 8, go, () => {
    high = Math.max(high, jump.pose().p[1]);
  });
  within(high, 1.5, 6, 'jump height, m');

  const slide = async (hand: boolean) => {
    const p = await ready('cobalt');
    run(p, 4, go);
    let slip = 0;
    run(p, 1.5, { gas: 0.6, brake: 0, steer: 1, hand }, () => {
      slip = Math.max(slip, p.pose().slip);
    });
    return slip;
  };
  const [held, free] = [await slide(true), await slide(false)];
  console.log(`slip with the hand brake ${held.toFixed(2)}, without ${free.toFixed(2)}`);
  within(held, Math.max(0.15, free * 1.5), 2, 'sliding with the hand brake');
});

test('the same input gives the same drive', async () => {
  const wild = () => {
    let t = 0;
    return (): Input => {
      t += DT;
      return {
        gas: Math.sin(t) > -0.3 ? 1 : 0,
        brake: Math.sin(t) < -0.8 ? 1 : 0,
        steer: Math.sin(t * 1.7),
        hand: Math.sin(t * 0.9) > 0.95,
      };
    };
  };
  const [a, b] = [await ready('cobalt'), await ready('cobalt')];
  run(a, 12, wild());
  run(b, 12, wild());
  assert.deepEqual(a.pose(), b.pose());
});

test('the vehicle can be changed where it stands', async () => {
  const p = await ready('cobalt');
  run(p, 3, go);
  run(p, 2, { gas: 0.3, brake: 0, steer: 1, hand: false });
  run(p, 3, stop);
  const { p: before, q: facing } = p.pose();
  assert.equal(p.use('yutong'), true);
  run(p, 2, idle);
  const after = p.pose();
  within(Math.hypot(after.p[0] - before[0], after.p[2] - before[2]), 0, 1, 'moved, m');
  within(after.p[1], p.ride - 0.02, p.ride + 0.02, 'standing height of the bus');
  within(up(after.q), 0.99, 1, 'upright');
  assert.ok(Math.abs(yaw(facing)) > 0.3, 'it was turned before the change');
  within(yaw(after.q), yaw(facing) - 0.05, yaw(facing) + 0.05, 'heading');
  run(p, 4, go);
  assert.ok(p.pose().speed > 2, 'the bus drives on');
});

test('a longer vehicle that does not fit is refused', async () => {
  const p = await ready('cobalt', level([box(-20, 20, 20, 40)]));
  run(p, 20, () => ({ gas: p.pose().speed < 2 ? 0.3 : 0, brake: 0, steer: 0, hand: false }));
  within(p.pose().p[2] + VEHICLES.cobalt.size[0] / 2, 19, 20.5, 'the nose at the wall, m');
  const before = p.pose().p,
    ride = p.ride;
  assert.equal(p.use('yutong'), false);
  run(p, 2, idle);
  assert.equal(p.ride, ride, 'still the same vehicle');
  within(Math.hypot(p.pose().p[0] - before[0], p.pose().p[2] - before[2]), 0, 0.5, 'moved, m');
  assert.equal(p.use('matiz'), true, 'a shorter one fits');
});

test.after(() => console.table(table));

test('a traffic slot takes the size of the car that is in it', async () => {
  // A car stands 30 m ahead: a sedan, then in the same slot a bus, whose tail is 3.6 m nearer.
  const traffic = new Float32Array(16);
  traffic.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 30, 1]);
  const trafficSize = new Float32Array(3);
  const stopsAt = async (length: number) => {
    trafficSize.set([0.9, 1.5, 2.2]);
    const p = await ready('cobalt', { ...level(), traffic, trafficCount: 1, trafficSize });
    trafficSize[2] = length;
    let far = 0;
    run(p, 8, { ...idle, gas: 0.4 }, () => {
      far = Math.max(far, p.pose().p[2]);
    });
    return far;
  };
  const sedan = await stopsAt(2.2),
    bus = await stopsAt(5.8);
  assert.ok(sedan < 27 && sedan > 23, `stopped at ${sedan}`);
  assert.ok(Math.abs(sedan - bus - 3.6) < 0.6, `sedan ${sedan}, bus ${bus}`);
});

/** A car standing at the start, and one slot of traffic that is `at` some place. */
async function beside(at: [number, number, number]) {
  const traffic = new Float32Array(16);
  traffic.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...at, 1]);
  const l = { ...level(), traffic, trafficCount: 1, trafficSize: new Float32Array([0.9, 1.5, 2.2]) };
  return { p: await ready('cobalt', l), put: (to: [number, number, number]) => traffic.set(to, 12) };
}

test('a car that turns up where the player stands does not throw them', async () => {
  // Another player spawning here, and a slot that passes from a car far off to one right here.
  for (const from of [[1e9, 0, 0] as const, [0, 0, 20] as const]) {
    const { p, put } = await beside([...from]);
    put([0.3, 0, 0.5]);
    let high = 0;
    run(p, 2, idle, () => {
      high = Math.max(high, p.pose().p[1]);
    });
    assert.ok(high < 0.8 && Math.hypot(p.pose().p[0], p.pose().p[2]) < 0.1, `from ${from[0]}: ${p.pose().p}`);
    // Once they are apart it is solid again.
    put([0, 0, 30]);
    run(p, 6, { ...idle, gas: 0.4 });
    assert.ok(p.pose().p[2] < 27, `drove through to ${p.pose().p[2]}`);
  }
});

test('traffic told of once in a slow frame hits no harder than it drives', async () => {
  // A car comes from behind at 8 m/s, faster than a standing car can roll away and the screen shows 15 frames a second: 8 steps of physics to a frame.
  const { p, put } = await beside([0, 0, -12]);
  let z = -12,
    steps = 0,
    fastest = 0;
  run(p, 3, idle, () => {
    if (++steps % 8 === 0) put([0, 0, (z += (8 * 8) / 120)]);
    fastest = Math.max(fastest, Math.abs(p.pose().speed));
  });
  assert.ok(fastest > 4 && fastest < 14, `pushed at ${fastest} m/s`);
});

test('a car that turns up crosswise, or in a slot another has just left, does not throw them', async () => {
  // Across the player's nose: its side is 0.6 m inside, though its middle is farther than two cars' widths.
  const across = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 2.5, 1];
  // The slot's car stands 6 m ahead; then the slot is another car's, 4 m nearer: no drive from one place to the other.
  const next = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 2, 1];
  for (const matrix of [across, next]) {
    const traffic = new Float32Array(16),
      ids = [1];
    traffic.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 6, 1]);
    const trafficSize = new Float32Array([0.9, 1.5, 2.2]);
    const p = await ready('cobalt', { ...level(), traffic, trafficCount: 1, trafficSize, trafficIds: ids });
    run(p, 0.1, idle);
    traffic.set(matrix);
    ids[0] = 2;
    let high = 0;
    run(p, 2, idle, () => {
      high = Math.max(high, p.pose().p[1]);
    });
    assert.ok(high < 0.8 && Math.hypot(p.pose().p[0], p.pose().p[2]) < 0.1, `${matrix[0]}: ${p.pose().p}`);
  }
});

test('a car that pushes the player against a wall goes through instead', async () => {
  for (const speed of [3, 12, 30]) {
    const traffic = new Float32Array(16);
    traffic.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -14, 1]);
    const l = level();
    l.world.outlines = [[-10, 5.5, 10, 5.5, 10, 14, -10, 14]];
    const p = await ready('cobalt', { ...l, traffic, trafficCount: 1, trafficSize: new Float32Array([0.9, 1.5, 2.2]) });
    let steps = 0,
      far = 0,
      high = 0,
      fastest = 0;
    run(p, 4, idle, () => {
      traffic[14] = Math.min(0, -14 + (speed * ++steps) / 120);
      far = Math.max(far, p.pose().p[2]);
      high = Math.max(high, p.pose().p[1]);
      fastest = Math.max(fastest, Math.abs(p.pose().speed));
    });
    // The wall is at 5.5 and half the car is 2.2 long.
    assert.ok(far < 3.5 && high < 0.9, `${speed} m/s: went to ${far}, up ${high}`);
    assert.ok(fastest < speed * 1.5 + 2, `${speed} m/s: thrown at ${fastest}`);
  }
});

test('put back onto a car that is already there, the player is not lifted onto it', async () => {
  const { p, put } = await beside([0, 0, 30]);
  // Off to one side, then a car comes to stand where the player started, and the player is sent back there.
  run(p, 4, { ...idle, gas: 0.6, steer: 0.6 });
  put([0, 0, 0.5]);
  run(p, 0.5, idle);
  p.reset();
  let high = 0;
  run(p, 2, idle, () => {
    high = Math.max(high, p.pose().p[1]);
  });
  assert.ok(high < 0.8 && Math.hypot(p.pose().p[0], p.pose().p[2]) < 0.1, `${p.pose().p}, up ${high}`);
});

test('a screen of 144 frames a second does not make the push harder', async () => {
  const { p, put } = await beside([0, 0, -12]);
  let z = -12,
    owed = 0,
    fastest = 0;
  for (let frame = 0; frame < 144 * 1.5; frame++) {
    put([0, 0, (z += 14 / 144)]);
    for (owed += 1 / 144; owed >= DT; owed -= DT) {
      p.step(DT, idle);
      fastest = Math.max(fastest, Math.abs(p.pose().speed));
    }
  }
  assert.ok(fastest > 8 && fastest < 19, `pushed at ${fastest} m/s by a car of 14`);
});

test('a correction of a few metres puts the car there and sweeps nothing', async () => {
  const { p, put } = await beside([0, 0, -7]);
  run(p, 1, idle);
  put([0, 0, -1.1]);
  let fastest = 0;
  run(p, 2, idle, () => {
    fastest = Math.max(fastest, Math.abs(p.pose().speed));
  });
  assert.ok(fastest < 0.5 && Math.hypot(p.pose().p[0], p.pose().p[2]) < 0.1, `${p.pose().p} at ${fastest}`);
});

test('a wall beside the road does not make the car from behind thin air', async () => {
  const traffic = new Float32Array(16);
  traffic.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -12, 1]);
  const l = level();
  l.world.outlines = [[1.2, -30, 6, -30, 6, 60, 1.2, 60]];
  const p = await ready('cobalt', { ...l, traffic, trafficCount: 1, trafficSize: new Float32Array([0.9, 1.5, 2.2]) });
  let steps = 0;
  run(p, 2, idle, () => {
    traffic[14] = -12 + (10 * ++steps) / 120;
  });
  assert.ok(p.pose().p[2] > 3, `pushed to ${p.pose().p[2]}`);
});

test('a crash dents the side that was hit, and hard driving dents nothing', async () => {
  // Flat out, a hard turn, full brakes and the hand brake: no dent.
  const open = await ready('cobalt');
  run(open, 6, { ...idle, gas: 1 });
  run(open, 1, { ...idle, gas: 1, steer: 1 });
  run(open, 3, { ...idle, brake: 1 });
  run(open, 1, { ...idle, gas: 1, hand: true, steer: -1 });
  assert.deepEqual(open.pose().damage, [0, 0, 0, 0]);
  // Into a wall ahead.
  const l = level();
  l.world.outlines = [[-20, 40, 20, 40, 20, 50, -20, 50]];
  const p = await ready('cobalt', l);
  run(p, 8, { ...idle, gas: 1 });
  const [front, rear, left, right] = p.pose().damage;
  assert.ok(front > 0.3 && !rear && !left && !right, `${p.pose().damage}`);
  p.repair();
  assert.deepEqual(p.pose().damage, [0, 0, 0, 0]);
  // Run into from behind by another car.
  const { p: hit, put } = await beside([0, 0, -12]);
  let z = -12;
  run(hit, 1.2, idle, () => put([0, 0, (z += 12 / 120)]));
  const d = hit.pose().damage;
  assert.ok(d[1] > 0.2 && !d[0], `${d}`);
});

/** A car behind the player that says it drives `speed`, at `z`. */
async function behind(z: number, speed: number) {
  const traffic = new Float32Array(16);
  traffic.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, z, 1]);
  const l = { ...level(), traffic, trafficCount: 1, trafficSize: new Float32Array([0.9, 1.5, 2.2]) };
  return {
    p: await ready('cobalt', { ...l, trafficSpeeds: [speed] }),
    put: (to: number) => {
      traffic[14] = to;
    },
  };
}

test('a standing car that is corrected into the player does not drive into them', async () => {
  for (const by of [1, 2, 3.9]) {
    const { p, put } = await behind(-5, 0);
    run(p, 1, idle);
    put(-5 + by);
    let fastest = 0;
    run(p, 2, idle, () => {
      fastest = Math.max(fastest, Math.abs(p.pose().speed));
    });
    assert.ok(fastest < 0.5 && Math.hypot(p.pose().p[0], p.pose().p[2]) < 0.1, `by ${by}: ${fastest} m/s`);
    assert.deepEqual(p.pose().damage, [0, 0, 0, 0], `by ${by}`);
  }
});

test('a quarter of a second without news of a car does not make it hit harder', async () => {
  const { p, put } = await behind(-12, 14);
  let steps = 0,
    fastest = 0;
  run(p, 2, idle, () => {
    const t = ++steps / 120;
    // Told every frame at 60 a second, but not between 0.43 and 0.68 s: by then it has gone 3.5 m into the player.
    if (steps % 2 === 0 && (t < 0.43 || t > 0.68)) put(-12 + 14 * t);
    fastest = Math.max(fastest, Math.abs(p.pose().speed));
  });
  assert.ok(fastest < 14 * 1.5, `pushed at ${fastest} m/s by a car of 14`);
});
