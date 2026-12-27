// A job driven in the traffic the server really makes, at its usual 500 cars: the player goes where one of those cars
// goes, as slowly as it does, and is not late for it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newProgress } from '@uz3d/core/rules/level';
import type { PlayEvent } from '@uz3d/core/rules/messages';
import { createPlay } from '@uz3d/core/rules/play';
import type { Point, Streets } from '@uz3d/core/rules/roads';
import { fleet } from '../../src/traffic/index.ts';
import { type Edge, Roads } from '../../src/traffic/roads.ts';
import { Traffic } from '../../src/traffic/traffic.ts';

const DT = 1 / 15;

/** 4 x 4 blocks of 150 m, two lanes each way: far too little road for 500 cars. */
function city(n = 5, size = 150): Edge[] {
  const road = (a: [number, number], b: [number, number]): Edge => ({
    id: `${a}-${b}`,
    a: `${a}`,
    b: `${b}`,
    line: [a[0] * size, a[1] * size, b[0] * size, b[1] * size],
    lanes: [2, 2],
    width: 14,
    speed: 60,
    kind: 'primary',
  });
  return Array.from({ length: n }, (_, i) =>
    Array.from({ length: n - 1 }, (_, k) => [road([k, i], [k + 1, i]), road([i, k], [i, k + 1])]).flat(),
  ).flat();
}

/** The drive of the first car that needed more than `over` seconds for its 600 m: well and truly stuck. */
function jam(over: number) {
  const traffic = new Traffic({ roads: new Roads(city()), models: fleet(), count: 500, seed: 11 });
  traffic.step(DT);
  const lives = traffic.cars.map((c) => c.life);
  const paths = traffic.cars.map(() => [] as { x: number; z: number; speed: number }[]);
  const metres = traffic.cars.map(() => 0);
  for (let i = 0; i < 900 / DT; i++) {
    traffic.step(DT);
    for (const [k, c] of traffic.cars.entries()) {
      if (!c.on || c.life !== lives[k] || metres[k] >= 600) continue; // off the road, or done
      const { x, z } = traffic.pose(c);
      const last = paths[k].at(-1);
      if (last) metres[k] += Math.hypot(x - last.x, z - last.z);
      paths[k].push({ x, z, speed: c.speed });
      if (metres[k] >= 600 && i * DT > over) return { path: paths[k], seconds: i * DT };
    }
  }
  assert.fail('no car was stuck long enough to prove anything');
}

test('a timed job through a jam of 500 cars is not too late', () => {
  const routeM = 600;
  // The old limit for this ride, with no patience for the jam.
  const limit = 90 + routeM / 4;
  const drive = jam(limit * 1.2);
  const at = (p: { x: number; z: number }): Point => [p.x, p.z];
  const pickup = drive.path[Math.floor(drive.path.length / 10)];
  const dropoff = drive.path.at(-1)!;

  let picked = 0;
  const streets: Streets = {
    pick: () => (picked++ % 2 ? at(dropoff) : at(pickup)),
    way: (a, b) => ({ metres: routeM, line: [...a, ...b] }),
  };
  const sent: PlayEvent[] = [];
  let now = Date.UTC(2027, 4, 3, 6);
  const play = createPlay({ streets, send: (_, e) => sent.push(...e), random: () => 0.5, newId: () => 'j' });
  const car = { x: drive.path[0].x, z: drive.path[0].z, speed: 0, yaw: 0, moved: now };
  play.join(1, 'p', car, { balance: 0, progress: newProgress(), done: ['taxi'] });
  const step = (to: { x: number; z: number }, speed: number) => {
    now += DT * 1000;
    Object.assign(car, { x: to.x, z: to.z, speed, moved: now });
    play.tick(now);
  };
  const stand = (on: { x: number; z: number }) => {
    for (let i = 0; i < 2 / DT; i++) step(on, 0);
  };
  const job = () => sent.findLast((e) => e.type === 'job')!;
  play.command(1, { type: 'job', kind: 'taxi', do: 'ask' }, now);
  play.command(1, { type: 'job', kind: 'taxi', do: 'accept' }, now);
  for (const p of drive.path) {
    step(p, p.speed);
    if (p === pickup) stand(p);
  }
  stand(dropoff);
  assert.equal(job().state, 'done', `${job().why} after ${drive.seconds.toFixed(0)} s`);
  console.log(`# 600 m through 500 cars took ${drive.seconds.toFixed(0)} s; the old limit was ${limit} s`);
});
