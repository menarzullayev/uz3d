import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { colour } from '@uz3d/core/physics/signals';
import type { GameCtx, Player } from '../../src/feature.ts';
import { lineThrough } from '../../src/traffic/buses.ts';
import { fleet, rideHeight, trafficFeature } from '../../src/traffic/index.ts';
import { createKerbs } from '../../src/traffic/kerb.ts';
import { type Edge, Roads } from '../../src/traffic/roads.ts';
import { realLines } from '../../src/traffic/routes.ts';
import { type Obstacle, slide, Traffic, WIDTH } from '../../src/traffic/traffic.ts';
import { World } from '../../src/world.ts';

/** A straight road from one node to another, through a point in the middle. */
function road(a: string, b: string, at: Record<string, number[]>, lanes: [number, number], kind: string): Edge {
  const [ax, az] = at[a],
    [bx, bz] = at[b];
  return {
    id: `${a}-${b}`,
    a,
    b,
    line: [ax, az, (ax + bx) / 2, (az + bz) / 2, bx, bz],
    lanes,
    width: (lanes[0] + lanes[1]) * 3.5,
    speed: kind === 'primary' ? 60 : 40,
    kind,
  };
}
/** Blocks of 150 m: wide and narrow streets in turn, one one-way street, one dead end. */
function city(n = 5, size = 150): Edge[] {
  const at: Record<string, number[]> = { end: [-90, -90] };
  for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) at[`${i},${k}`] = [i * size, k * size];
  const edges = [road('end', '0,0', at, [1, 1], 'residential')];
  for (let i = 0; i < n; i++)
    for (let k = 0; k + 1 < n; k++) {
      const wide = i % 2 === 0;
      edges.push(road(`${k},${i}`, `${k + 1},${i}`, at, wide ? [2, 2] : [1, 1], wide ? 'primary' : 'residential'));
      // Column 1 is one-way.
      const lanes: [number, number] = wide ? [2, 2] : i === 1 ? [2, 0] : [1, 1];
      edges.push(road(`${i},${k}`, `${i},${k + 1}`, at, lanes, wide ? 'primary' : 'secondary'));
    }
  return edges;
}

interface Box {
  x: number;
  y: number;
  z: number;
  yaw: number;
  length: number;
  width: number;
}
/** Separating axes of two rectangles: written apart from the traffic's own circles, to check them. */
function overlap(a: Box, b: Box) {
  if (Math.abs(a.y - b.y) > 2.5 || Math.hypot(a.x - b.x, a.z - b.z) > (a.length + b.length) / 2 + 2) return false;
  const corners = (o: Box) =>
    [1, -1].flatMap((i) =>
      [1, -1].map((k) => [
        o.x + (Math.sin(o.yaw) * o.length * i) / 2 + (Math.cos(o.yaw) * o.width * k) / 2,
        o.z + (Math.cos(o.yaw) * o.length * i) / 2 - (Math.sin(o.yaw) * o.width * k) / 2,
      ]),
    );
  return [a.yaw, b.yaw, a.yaw + Math.PI / 2, b.yaw + Math.PI / 2].every((w) => {
    const [p, q] = [a, b].map((o) => corners(o).map(([x, z]) => x * Math.sin(w) + z * Math.cos(w)));
    return Math.max(...p) > Math.min(...q) && Math.max(...q) > Math.min(...p);
  });
}
const boxes = (t: Traffic): Box[] =>
  t.cars.filter((c) => c.on).map((c) => ({ ...t.pose(c), length: c.model.length, width: c.model.width }));
function collisions(all: Box[]) {
  let n = 0;
  for (let i = 0; i < all.length; i++) for (let k = 0; k < i; k++) if (overlap(all[i], all[k])) n++;
  return n;
}

test('traffic keeps to the right, and turns back only where the road ends', () => {
  const roads = new Roads(city());
  const east = roads.ways.find((w) => w.from === '0,0' && w.to === '1,0')!;
  // Heading east (+x) with z pointing south, the right side of the road is at positive z.
  for (const [, , z] of roads.lane(east, 0)) assert.ok(z > 1 && z < 2.5, `inner lane at ${z}`);
  for (const [, , z] of roads.lane(east, 1)) assert.ok(z > 4.5 && z < 6, `outer lane at ${z}`);

  const back = roads.ways.find((w) => w.from === '1,0' && w.to === '0,0')!;
  assert.ok(!roads.onward(east).some((w) => w.to === '0,0'), 'no turning back at a crossing');
  assert.ok(roads.onward(back).some((w) => w.to === 'end'));
  const out = roads.ways.find((w) => w.from === '0,0' && w.to === 'end')!;
  assert.deepEqual(
    roads.onward(out).map((w) => w.to),
    ['0,0'],
  );

  const turns = new Roads(city(), [['0,0-1,0', '1,0', '1,0-2,0', 'no']]);
  const onward = turns.onward(turns.ways.find((w) => w.from === '0,0' && w.to === '1,0')!);
  assert.ok(!onward.some((w) => w.to === '2,0'), 'a forbidden turn');
});

test('five minutes of traffic: nobody touches anybody and everybody keeps moving', () => {
  const t = new Traffic({ roads: new Roads(city()), models: fleet(), count: 160, seed: 7 });
  assert.equal(t.cars.filter((c) => c.on).length, 160);
  let touched = 0,
    speed = 0,
    looked = 0;
  for (let tick = 0; tick < 15 * 300; tick++) {
    t.step(1 / 15);
    if (tick % 3) continue;
    touched += collisions(boxes(t));
    for (const c of t.cars) speed += c.speed;
    looked += t.cars.length;
  }
  assert.equal(touched, 0, 'collisions');
  assert.ok(speed / looked > 3, `mean speed ${(speed / looked).toFixed(1)} m/s`);
  assert.ok(t.stuck < 16, `${t.stuck} cars had to be taken off the road`);
});

test('a long vehicle turning does not sweep its tail through a car beside it', () => {
  // With this seed one did, 161 s in.
  const t = new Traffic({ roads: new Roads(city()), models: fleet(), count: 160, seed: 1 });
  let touched = 0;
  for (let tick = 0; tick < 15 * 180; tick++) {
    t.step(1 / 15);
    if (tick % 3 === 0) touched += collisions(boxes(t));
  }
  assert.equal(touched, 0);
});

test('the same seed gives the same traffic', () => {
  const run = () => {
    const t = new Traffic({ roads: new Roads(city()), models: fleet(), count: 60, seed: 3 });
    for (let i = 0; i < 600; i++) t.step(1 / 15);
    return boxes(t);
  };
  assert.deepEqual(run(), run());
});

/** Six cars on a road with a car left standing in the eastbound lane: who touched it, waited behind it, got past. */
function leftStanding(lanes: [number, number]) {
  const at = { a: [0, 0], b: [400, 0] };
  const roads = new Roads([road('a', 'b', at, lanes, 'residential')]);
  const t = new Traffic({ roads, models: fleet(), count: 6, seed: 2 });
  const z = roads.lane(roads.ways.find((w) => w.from === 'a')!, 0)[0][2];
  const left: Obstacle = { x: 250, y: 0, z, yaw: Math.PI / 2, speed: 0, length: 4.5, width: 1.8 };
  t.obstacles([left]);
  const before = new Set<string>(),
    past = new Set<string>();
  let touched = 0,
    waiting = 0;
  for (let tick = 0; tick < 15 * 60; tick++) {
    t.step(1 / 15);
    for (const b of boxes(t)) if (overlap(b, left)) touched++;
    let stopped = 0;
    for (const [n, c] of t.cars.entries()) {
      if (!c.on) continue;
      const p = t.pose(c),
        id = `${n}:${c.life}`;
      if (Math.sin(p.yaw) < 0.5) continue; // coming the other way
      if (c.speed < 0.3 && p.x < 248 && p.x > 200) stopped++;
      if (p.x < 240) before.add(id);
      else if (p.x > 260 && before.has(id)) past.add(id);
    }
    waiting = Math.max(waiting, stopped);
  }
  return { touched, waiting, past: past.size };
}

test('a car left standing in the lane is gone round over the other one', () => {
  const { touched, past } = leftStanding([1, 1]);
  assert.equal(touched, 0);
  assert.ok(past >= 2, `${past} got past`);
});

test('where there is only the pavement beside it, cars wait behind what stands in their lane', () => {
  const { touched, waiting, past } = leftStanding([1, 0]);
  // A car that was put there on top of it at the start would not count: it is placed only on free road.
  assert.equal(touched, 0);
  assert.ok(waiting >= 1, 'somebody waits behind it');
  assert.equal(past, 0);
});

test('the server shows the traffic around its players as bodies', async (t) => {
  const file = path.join(os.tmpdir(), `uz3d-roads-${process.pid}.json`);
  // As pipeline/city writes it: every road says whether it is driven on.
  fs.writeFileSync(file, JSON.stringify({ roads: city().map((r) => ({ ...r, drive: true })), turns: [] }));
  // A broken list of bus routes must not take the traffic with it.
  process.env.GAME_TRANSIT = `${file}.transit`;
  fs.writeFileSync(process.env.GAME_TRANSIT, '{"bus": [{}]}');
  const world = new World();
  const feature = trafficFeature(file, 80);
  let calm: { around(id: number, radius: number, ms: number): void } | undefined;
  const provide = (name: string, value: typeof calm) => {
    if (name === 'calm') calm ??= value; // the broken one below says it too
  };
  const ctx = { world, now: () => 0, provide, find: () => undefined } as unknown as GameCtx;
  t.after(async () => {
    await feature.stop!(); // also when an assertion fails: a live thread would keep the test from ending
    fs.rmSync(file);
    fs.rmSync(`${file}.transit`);
    delete process.env.GAME_TRANSIT;
  });
  await feature.start!(ctx);
  await assert.rejects(async () => trafficFeature(`${file}.missing`, 5).start!(ctx), /ENOENT/);
  feature.tick!(1 / 15);
  assert.equal(world.bodies.size, 0, 'no players, no traffic');

  const body = world.add(300, 0.6, 300, 0);
  feature.join!({ body } as Player);
  // The traffic is driven in its own thread: every answer comes a moment later.
  let cars = [] as ReturnType<World['add']>[];
  for (let i = 0; i < 500 && !(i > 30 && cars.length > 30); i++) {
    feature.tick!(1 / 15);
    await new Promise((done) => setTimeout(done, 20));
    cars = [...world.bodies.values()].filter((b) => b.look.kind === 'traffic');
  }
  assert.ok(cars.length > 30, `${cars.length} cars`);
  assert.ok(new Set(cars.map((c) => c.look.paint)).size > 3, 'not all of one colour');
  for (const c of cars) {
    assert.match(c.look.model, /^(car|bus)-[a-z0-9]+$/);
    assert.ok(Math.hypot(c.x - 300, c.z - 300) < 460, 'near the player');
  }
  // The player is newly come (PLAY asks): who stands around them goes, through to the traffic's thread.
  let queue = [] as typeof cars;
  for (let i = 0; i < 1500 && !queue.length; i++) {
    feature.tick!(1 / 15);
    await new Promise((done) => setTimeout(done, 5));
    queue = [...world.bodies.values()].filter(
      // (Buses run on: people ride them.)
      (b) => b !== body && b.look.model.startsWith('car-') && b.speed < 0.3 && Math.hypot(b.x - 300, b.z - 300) < 150,
    );
  }
  assert.ok(queue.length, 'somebody stands near');
  calm!.around(body.id, 200, 60_000);
  // (One that has just driven off is no queue.)
  const still = () => queue.filter((c) => world.bodies.get(c.id) === c && c.speed < 0.3);
  for (let i = 0; i < 100 && still().length; i++) {
    feature.tick!(1 / 15);
    await new Promise((done) => setTimeout(done, 20));
  }
  assert.equal(still().length, 0, 'the queue is gone');
});

test('a lane keeps its place in the road through a bend', () => {
  const edge: Edge = {
    id: 'x',
    a: 'a',
    b: 'b',
    line: [0, 0, 100, 0, 100, 100],
    lanes: [1, 1],
    width: 7,
    speed: 40,
    kind: 'residential',
  };
  const roads = new Roads([edge]);
  // East, then south: the right-hand lane runs inside the corner, 1.75 m from both pieces.
  const corner = roads.lane(roads.ways.find((w) => w.from === 'a')!, 0)[1];
  assert.ok(Math.hypot(corner[0] - 98.25, corner[2] - 1.75) < 1e-9, `${corner}`);
});

test('in a whole city the cars come to where the players are, a few in each step', () => {
  // Two towns 20 km apart, one of them far bigger than the other.
  const far = city(9).map((e) => ({
    ...e,
    id: `far-${e.id}`,
    a: `far-${e.a}`,
    b: `far-${e.b}`,
    line: Array.from(e.line, (v) => v + 20_000),
  }));
  let at: [number, number][] = [];
  const t = new Traffic({
    roads: new Roads([...city(5), ...far]),
    models: fleet(),
    count: 80,
    seed: 5,
    focus: () => at,
  });
  at = [[300, 300]];
  const near = () => t.cars.filter((c) => c.on && Math.hypot(t.pose(c).x - 300, t.pose(c).z - 300) < 450).length;
  const before = near();
  t.step(1 / 15);
  assert.ok(near() - before <= 25, `${near() - before} cars in one step`);
  for (let i = 0; i < 30; i++) t.step(1 / 15);
  assert.ok(near() >= 70, `${near()} of 80 around the player`);
});

test('every model of the fleet has a height above the road', () => {
  for (const m of fleet())
    assert.ok(rideHeight(m.code) > 0.4 && rideHeight(m.code) < 2, `${m.code} ${rideHeight(m.code)}`);
});

test('turning back at the end of a road is signalled to the left', () => {
  const at = { a: [0, 0], b: [150, 0] };
  const t = new Traffic({
    roads: new Roads([road('a', 'b', at, [1, 1], 'residential')]),
    models: fleet(),
    count: 3,
    seed: 2,
  });
  const seen = new Set<number>();
  for (let tick = 0; tick < 15 * 60; tick++) {
    t.step(1 / 15);
    for (const c of t.cars) if (c.on) seen.add(t.signal(c));
  }
  assert.deepEqual([...seen].sort(), [-1, 0]);
});

test('cars wait at a red light and go at green, without touching anybody', () => {
  const edges = city(3);
  const marked = ['1,1'];
  const roads = new Roads(edges, [], marked);
  const light = roads.lights.get('1,1')!;
  assert.ok(Math.hypot(light.x - 150, light.z - 150) < 1e-9 && Math.abs(light.axis) < 1e-9, JSON.stringify(light));
  const t = new Traffic({ roads, models: fleet(), count: 40, seed: 11 });
  const inside = new Set(t.cars.filter((c) => c.on && Math.hypot(t.pose(c).x - 150, t.pose(c).z - 150) < 7));
  let entered = 0,
    onRed = 0,
    waited = 0,
    touched = 0;
  for (let tick = 1; tick < 15 * 300; tick++) {
    const now = tick / 15;
    t.step(1 / 15);
    if (tick % 15 === 0) touched += collisions(boxes(t));
    for (const c of t.cars) {
      const { x, z, yaw } = c.on ? t.pose(c) : { x: 0, z: 0, yaw: 0 };
      const d = Math.hypot(x - 150, z - 150);
      if (d >= 9) inside.delete(c);
      if (c.on && c.speed < 0.3 && d < 40 && colour(light, yaw, now) === 'red') waited++;
      if (!c.on || d >= 7 || inside.has(c)) continue;
      inside.add(c);
      entered++;
      // Green or yellow when it came to the line, a few seconds before it is in the middle.
      if ([0, 1, 2, 3, 4, 5].every((back) => colour(light, yaw, now - back) === 'red')) onRed++;
    }
  }
  assert.ok(entered > 15, `${entered} cars crossed`);
  assert.ok(waited > 100, `${waited}`);
  assert.equal(onRed, 0, 'cars in the junction long after red');
  assert.equal(touched, 0, 'collisions');
});

test('standing cars hold the brake, and those where a player is put down drive elsewhere', () => {
  const t = new Traffic({ roads: new Roads(city()), models: fleet(), count: 60 });
  t.step(1 / 30);
  assert.ok(
    t.cars.filter((c) => c.on && c.speed < 0.5).every((c) => c.braking),
    'brake lamps of standing cars',
  );
  const { x, z } = t.pose(t.cars.find((c) => c.on)!),
    close = () => t.cars.filter((c) => c.on && Math.hypot(t.pose(c).x - x, t.pose(c).z - z) < 12).length;
  assert.ok(close() > 0);
  const player: Obstacle = { x, y: 0, z, yaw: 0, speed: 0, length: 4.5, width: 1.8 };
  t.obstacles([player]);
  t.vacate(x, z);
  assert.equal(close(), 0);
});

test('with another player looking on, only the cars under the new one go', () => {
  let focus: [number, number][] = [];
  const t = new Traffic({ roads: new Roads(city()), models: fleet(), count: 60, focus: () => focus });
  for (let i = 0; i < 10; i++) t.step(1 / 30);
  // A car with another in the 12 m around it, but not on top of it.
  const beside = (a: (typeof t.cars)[number]) =>
    t.cars.filter((c) => {
      const d = Math.hypot(t.pose(c).x - t.pose(a).x, t.pose(c).z - t.pose(a).z);
      return c.on && d > 6 && d < 12;
    });
  const one = t.cars.find((c) => c.on && beside(c).length)!,
    { x, z } = t.pose(one),
    others = beside(one),
    before = others.map((c) => c.life),
    life = one.life;
  assert.ok(before.length, 'no two cars near each other');
  focus = [
    [x, z],
    [x + 100, z],
  ];
  t.vacate(x, z);
  assert.notEqual(one.life, life, 'the car under the new one is gone');
  assert.deepEqual(
    others.map((c) => c.life),
    before,
    'the others stay',
  );
});

test('a lane change never strays from the two lanes, however they are cut in a bend', () => {
  // Six short pieces, a little shorter in the old lane than in the new, then half a kilometre of straight road.
  const lane = (piece: number, z: number): [number, number, number][] => [
    ...[0, 1, 2, 3, 4, 5, 6].map((i): [number, number, number] => [i * piece, 0, z]),
    [500, 0, z],
  ];
  const path = slide(lane(1.9, 0), lane(2.1, 3.5), 14);
  for (const [i, [x, , z]] of path.entries()) {
    assert.ok(z >= 0 && z <= 3.5, `z ${z}`);
    assert.ok(i === 0 || x >= path[i - 1][0], `goes back at ${x}`);
    // Close points as far as the free-lane check looks: what stands between two points is not seen.
    if (i && x < 14 + 15) assert.ok(x - path[i - 1][0] < 3, `a jump to ${x}`);
  }
  assert.deepEqual(path.at(-1), [500, 0, 3.5]);
});

test('a car standing well ahead in the other lane stops a lane change', () => {
  // A straight road of two lanes one way, far longer than a change.
  const at = { a: [0, 0], b: [400, 0] };
  const roads = new Roads([road('a', 'b', at, [2, 0], 'primary')]);
  let tried = 0;
  for (let seed = 1; seed < 40 && tried < 3; seed++) {
    const t = new Traffic({ roads, models: fleet(), count: 1, seed }),
      car = t.cars[0],
      p = car.on ? t.pose(car) : undefined;
    if (!p || p.x > 300) continue;
    tried++;
    const lane = () => car.legs.at(-1)!.lane,
      before = lane(),
      overtake = () => (t as unknown as { overtake(c: typeof car): void }).overtake(car);
    // 24 m ahead in the other lane: past the 14 m of the change, within the 15 m looked at beyond it.
    t.obstacles([{ x: p.x + 24, y: 0, z: -p.z, yaw: p.yaw, speed: 0, length: 4.5, width: 1.8 }]);
    overtake();
    assert.equal(lane(), before, `cut in behind a standing car, seed ${seed}`);
    t.obstacles([]);
    overtake();
    assert.notEqual(lane(), before, `never changes, seed ${seed}`);
  }
  assert.equal(tried, 3);
});

test('a traffic thread that dies or hangs is replaced three times, and /health is told', async () => {
  for (const how of ['crash', 'hang', 'crash-rarely']) {
    const world = new World(),
      feature = trafficFeature(how, 5, new URL('./broken-worker.ts', import.meta.url));
    // Losses hours apart are each forgiven.
    let clock = 0;
    const now = () => (how === 'crash-rarely' ? (clock += 2 * 3600_000) : 0);
    await feature.start!({ world, now, provide: () => {}, find: () => undefined } as unknown as GameCtx);
    feature.join!({ body: world.add(0, 0, 0, 0) } as unknown as Player);
    const said: string[] = [];
    for (let i = 0; i < 500 && !said.includes('the traffic is gone'); i++) {
      try {
        feature.tick!(1); // a second a tick: the deadline comes without waiting for it
      } catch (e) {
        said.push((e as Error).message);
      }
      await new Promise((done) => setTimeout(done, 10));
    }
    await feature.stop!();
    const again = 'the traffic thread was lost and is started again';
    if (how === 'crash-rarely')
      assert.ok(said.length > 3 && said.every((m) => m === again), `${said.length} ${said.at(-1)}`);
    else assert.deepEqual(said, [again, again, again, 'the traffic is gone'], how);
  }
});

test('buses keep to their line, stop with open doors and leave the first stop by the clock', () => {
  const roads = new Roads(city());
  const line = lineThrough(roads, [
    [0, 0],
    [600, 600],
  ])!;
  // A loop: every way leads to the next, the last to the first.
  for (const [i, way] of line.ways.entries()) assert.equal(way.to, line.ways[(i + 1) % line.ways.length].from);
  assert.ok(line.stops.length >= 3, `${line.stops.length} stops`);
  const t = new Traffic({ roads, models: fleet(), count: 60, seed: 5, lines: [line] });
  const buses = t.cars.filter((c) => c.route);
  assert.ok(buses.length >= 2, `${buses.length} buses`);
  assert.ok(
    t.cars.every((c) => c.model.bus === !!c.route),
    'buses drive the lines, and only they',
  );
  const dt = 1 / 15;
  let touched = 0,
    served = 0,
    timed = 0,
    time = 0;
  const open = new Set<number>();
  for (let tick = 0; tick < 15 * 600; tick++) {
    const before = buses.map((b) => ({ halt: b.route!.halts[0], waited: b.route!.waited, life: b.life }));
    // A server whose steps come late: the clock runs ahead of what each step is told.
    time += 2.5 * dt;
    t.step(dt, time);
    for (const [i, b] of buses.entries()) {
      const { halt, waited, life } = before[i];
      if (b.route!.waited > 0) {
        assert.ok(b.speed < 0.3, 'doors open only while standing');
        assert.ok(!b.zones.some((z) => z.held), 'no junction is held while standing');
        open.add(i);
      }
      // Gone from the stop it was waiting at, and not because it was put elsewhere.
      if (waited > 0 && b.life === life && b.route!.halts[0] !== halt) {
        served++;
        assert.ok(waited + dt >= 12, `left after ${waited.toFixed(1)} s`);
        if (halt!.first) {
          timed++;
          assert.ok(time % 40 < 2.5 * dt + 1e-6, `left the first stop at ${time.toFixed(2)} s`);
          // At the first turn of the clock after its twelve seconds: none is slept through.
          assert.ok(waited < 12 + 40 / 2.5 + 1, `waited ${waited.toFixed(1)} s`);
        }
      }
    }
    if (tick % 3 === 0) touched += collisions(boxes(t));
  }
  assert.equal(touched, 0, 'collisions');
  assert.ok(served > 10 && timed > 1, `${served} stops served, ${timed} times from the first one`);
  assert.equal(open.size, buses.length, 'every bus opened its doors');
  const doors = t.snapshot().filter((_, n) => n % WIDTH === 10);
  assert.ok(doors.every((d) => d === 0 || d === 1));
});

test('a bus drives round a car left in its lane and is back at the kerb for its stop', () => {
  const at = { a: [0, 0], b: [800, 0] };
  const roads = new Roads([road('a', 'b', at, [2, 2], 'primary')]);
  const [out, back] = ['a', 'b'].map((from) => roads.ways.find((w) => w.from === from)!);
  const line = { ways: [out, back], stops: [{ way: 0, at: 600 }] };
  const t = new Traffic({ roads, models: fleet(), count: 5, seed: 3, lines: [line] });
  const bus = t.cars.find((c) => c.route)!,
    kerb = roads.lane(out, 1)[0][2],
    life = bus.life;
  const left: Obstacle = { x: 300, y: 0, z: kerb, yaw: Math.PI / 2, speed: 0, length: 4.5, width: 1.8 };
  t.obstacles([left]);
  let touched = 0,
    passed = 0,
    stops = 0,
    last = t.pose(bus);
  for (let tick = 0; tick < 15 * 600; tick++) {
    const waited = bus.route!.waited;
    t.step(1 / 15);
    const p = t.pose(bus),
      east = Math.sin(p.yaw) > 0.9;
    for (const b of boxes(t)) if (overlap(b, left)) touched++;
    if (east && last.x < left.x && p.x >= left.x) passed++;
    if (bus.route!.waited > 0 && !waited) {
      stops++;
      assert.ok(Math.abs(p.z - kerb) < 0.3, `stopped ${Math.abs(p.z - kerb).toFixed(1)} m from the kerb lane`);
    }
    last = p;
  }
  assert.equal(touched, 0);
  assert.equal(bus.life, life, 'never taken away and put elsewhere');
  assert.ok(passed >= 3 && stops >= 3, `passed ${passed} times, ${stops} stops`);
});

test('real routes become loops on the roads with their stops in order; what does not fit is left out', () => {
  const roads = new Roads(city());
  // East along the street at z = 150 and back the same way, as two routes of one number; a third one crosses no road.
  const route = (ref: string, path: number[], stops: string[]) => ({ ref, path, stops });
  const transit = {
    stops: [
      { id: 'n1', x: 100, z: 160 },
      { id: 'n2', x: 400, z: 160 },
      { id: 'n3', x: 400, z: 140 },
      { id: 'n4', x: 100, z: 140 },
      { id: 'n5', x: 75, z: 75 },
    ],
    bus: [
      route('7', [10, 150, 590, 150], ['n1', 'n2', 'n5']),
      route('7', [590, 150, 10, 150], ['n3', 'n4']),
      route('9', [75, 40, 75, 120], ['n1', 'n2']),
    ],
  };
  const { lines, left } = realLines(roads, transit);
  assert.equal(lines.length, 1);
  assert.deepEqual(left, { routes: 1, stops: 1, numbers: 0 });
  // A broken number is passed over, not walked along.
  const broken = realLines(roads, { stops: [], bus: [route('1', [10, 150, 1e300, 150], [])] });
  assert.deepEqual([broken.lines.length, broken.left.routes], [0, 1]);
  const [{ ways, stops }] = lines;
  for (const [i, way] of ways.entries()) assert.equal(way.to, ways[(i + 1) % ways.length].from, `way ${i}`);
  const x = stops.map(({ way, at }) => {
    const { line } = ways[way].edge,
      from = ways[way].forward ? line[0] : line[line.length - 2];
    return from + (ways[way].forward ? at : -at);
  });
  assert.equal(x.length, 4);
  assert.ok(x[0] < x[1] && x[2] > x[3], `${x}`);
  for (const [i, at] of x.entries()) assert.ok(Math.abs(at - [100, 400, 400, 100][i]) < 30, `stop ${i} at ${at}`);
});

test('the pavement beside a place is the first spot off every road to its right', () => {
  const road = (id: string, z: number): Edge => ({
    id,
    a: `${id}a`,
    b: `${id}b`,
    line: [0, z, 200, z],
    lanes: [2, 2],
    width: 14,
    speed: 60,
    kind: 'primary',
  });
  // Heading east, right is +z: the road ends 7 m out, and a second one lies against it.
  const kerb = createKerbs(new Roads([road('one', 0), road('two', 14)], []));
  assert.deepEqual(createKerbs(new Roads([road('one', 0)], []))(100, 5, Math.PI / 2, 2)!.map(Math.round), [100, 8]);
  const beyond = kerb(100, 5, Math.PI / 2, 2);
  assert.ok(!beyond || beyond[1] > 21.3, `${beyond}`);
  // Already off the road: no farther than asked.
  assert.deepEqual(kerb(100, -8, Math.PI / 2 + Math.PI, 1)!.map(Math.round), [100, -9]);
});

test('a bus asked to pull in stops soon outside a junction, opens its doors and goes on', () => {
  const at = { a: [0, 0] as [number, number], b: [1500, 0] as [number, number] };
  const roads = new Roads([road('a', 'b', at, [2, 2], 'primary')]);
  const [out, back] = ['a', 'b'].map((from) => roads.ways.find((w) => w.from === from)!);
  const t = new Traffic({
    roads,
    models: fleet(),
    count: 5,
    seed: 3,
    // No stop of its own: whatever opens its doors is the asking.
    lines: [{ ways: [out, back], stops: [] }],
  });
  const i = t.cars.findIndex((c) => c.route),
    bus = t.cars[i];
  for (let tick = 0; tick < 15 * 10; tick++) t.step(1 / 15);
  const from = bus.odo;
  let opened: number | undefined;
  for (let tick = 0; tick < 15 * 40; tick++) {
    if (opened === undefined) t.pullIn(i);
    t.step(1 / 15);
    if (bus.route!.waited > 0) opened ??= bus.odo;
  }
  assert.ok(opened !== undefined && opened - from < 250, `${from} -> ${opened}`);
  assert.ok(bus.odo > opened + 20 && !bus.route!.waited, 'on its way again');
});

test('a pull-in is never where the bus would stand in a junction', () => {
  const at = {
    a: [0, 0] as [number, number],
    b: [200, 0] as [number, number],
    c: [216, 0] as [number, number],
    d: [500, 0] as [number, number],
    e: [200, 200] as [number, number],
    f: [216, 200] as [number, number],
  };
  const roads = new Roads(
    ['ab', 'bc', 'cd', 'be', 'cf'].map(([x, y]) => road(x as 'a', y as 'a', at, [2, 2], 'primary')),
  );
  const way = (from: string, to: string) => roads.ways.find((w) => w.from === from && w.to === to)!;
  const ways = [way('a', 'b'), way('b', 'c'), way('c', 'd'), way('d', 'c'), way('c', 'b'), way('b', 'a')];
  const t = new Traffic({ roads, models: fleet(), count: 5, seed: 3, lines: [{ ways, stops: [] }] });
  const i = t.cars.findIndex((c) => c.route),
    bus = t.cars[i];
  let asked = 0;
  for (let tick = 0; tick < 15 * 200; tick++) {
    t.step(1 / 15);
    bus.route!.halts.length = 0;
    t.pullIn(i);
    const halt = bus.route!.halts[0];
    bus.route!.halts.length = 0;
    if (!halt) continue;
    asked++;
    const inside = bus.zones.find((z) => halt.at > z.from && halt.at - bus.model.length < z.to);
    assert.ok(!inside, `front at ${halt.at}, junction ${inside?.from} - ${inside?.to}`);
  }
  assert.ok(asked > 500, `${asked}`);
});

test('a long stretch with no listed stop is given stops, where the map has one of any route first', () => {
  const at = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`n${i}`, [i * 200, 0] as [number, number]]));
  const roads = new Roads(Array.from({ length: 30 }, (_, i) => road(`n${i}`, `n${i + 1}`, at, [2, 2], 'primary')));
  const route = (path: number[], stops: string[]) => ({ ref: '1', path, stops });
  const { lines } = realLines(roads, {
    stops: [
      { id: 'a', x: 100, z: 9 },
      { id: 'b', x: 5900, z: 9 },
      { id: 'another', x: 2900, z: 9 },
    ],
    bus: [route([10, 0, 5990, 0], ['a', 'b']), route([5990, 0, 10, 0], ['b', 'a'])],
  });
  const [{ ways, stops }] = lines;
  const before = [0];
  for (const w of ways) before.push(before.at(-1)! + w.length);
  const odo = stops.map((s) => before[s.way] + s.at);
  const gaps = odo.map((o, i) => (i + 1 < odo.length ? odo[i + 1] : odo[0] + before.at(-1)!) - o);
  assert.ok(Math.max(...gaps) < 1700, `${gaps.map(Math.round)}`);
  const x = stops.map((s) => {
    const { line } = ways[s.way].edge;
    return ways[s.way].forward ? line[0] + s.at : line[2] - s.at;
  });
  assert.ok(
    x.some((v) => Math.abs(v - 2900) < 100),
    `${x.map(Math.round)}`,
  );
  // Heading east the stop at z = 9 is on the right; going back west it is across the road and not theirs.
  const there = stops.filter((_, i) => Math.abs(x[i] - 2900) < 5);
  assert.deepEqual(
    there.map((s) => ways[s.way].forward),
    [true],
  );
  // The timetable starts where the route's own first stop is, not at one that was added.
  assert.ok(
    Math.abs(x[lines[0].start!] - 100) < 20 || Math.abs(x[lines[0].start!] - 5900) < 20,
    `${x[lines[0].start!]}`,
  );
});

test('cars of two roads that join at a shallow angle stop clear of each other', () => {
  const at = {
    a: [-145, -39] as [number, number],
    b: [-145, 39] as [number, number],
    m: [0, 0] as [number, number],
    c: [150, 0] as [number, number],
    d: [0, 150] as [number, number],
  };
  const merge = new Roads(['am', 'bm', 'mc'].map(([x, y]) => road(x as 'a', y as 'a', at, [2, 0], 'primary')));
  const into = merge.ways.find((w) => w.from === 'a')!;
  const short = merge.short(into, 1.8);
  assert.ok(short > 4, `${short}`);
  // A bus needs more room beside it.
  assert.ok(merge.short(into, 2.55) > short, `${merge.short(into, 2.55)}`);
  // A crossing at a right angle needs nothing: the lanes end clear of each other.
  const square = new Roads(['am', 'dm', 'mc'].map(([x, y]) => road(x as 'a', y as 'a', at, [2, 0], 'primary')));
  assert.equal(square.short(square.ways.find((w) => w.from === 'd')!, 2.55), 0);
  const t = new Traffic({ roads: merge, models: fleet(), count: 16, seed: 3 });
  for (let tick = 0; tick < 15 * 900; tick++) t.step(1 / 15);
  assert.equal(t.stuck, 0);
});

test('of two cars side by side, each about to touch the other, the one farther along goes', () => {
  // Two one-way roads drawn 1.9 m apart: cars 1.8 m wide pass, but the circles that cover them touch.
  const at = { a: [0, 0], b: [400, 0], c: [0, 1.9], d: [400, 1.9] };
  const roads = new Roads([road('a', 'b', at, [1, 0], 'primary'), road('c', 'd', at, [1, 0], 'primary')]);
  const way = (c: Traffic['cars'][number]) => c.legs[0]?.way.from;
  // One well ahead, and two level but for a hair: in both only one of them goes, the other waits.
  for (const ahead of [1, 0.001]) {
    let t!: Traffic;
    for (let seed = 1; !t || way(t.cars[0]) === way(t.cars[1]); seed++)
      t = new Traffic({ roads, models: [{ ...fleet()[0], length: 4.5, width: 1.8 }], count: 2, seed });
    const [back, front] = t.cars,
      inner = t as unknown as {
        bodies: { add(c: typeof back): void; remove(c: typeof back): void };
        cover(c: typeof back, odo: number, into: number[]): number;
      };
    for (const [car, odo] of [
      [back, 100],
      // Lengths differ: it is their middles that are `ahead` apart.
      [front, 100 + (front.model.length - back.model.length) / 2 + ahead],
    ] as const) {
      inner.bodies.remove(car);
      car.odo = odo;
      car.body.radius = inner.cover(car, odo, car.body.at);
      inner.bodies.add(car);
    }
    const from = [back.odo, front.odo];
    for (let tick = 0; tick < 15 * 1.5; tick++) t.step(1 / 15);
    const gone = [back.odo - from[0], front.odo - from[1]].sort((x, y) => x - y);
    assert.ok(gone[0] < 0.3 && gone[1] > 1.5, `${ahead}: ${gone}`);
    assert.equal(t.stuck, 0);
  }
});

test('a car driving through the junction does not keep the one waiting from saying that it waits', () => {
  const t = new Traffic({ roads: new Roads(city()), models: fleet(), count: 2, seed: 2, focus: () => [] });
  t.step(1 / 30);
  const [a, b] = t.cars;
  const inside = t as unknown as {
    take(car: typeof a, zone: object): boolean;
    bodies: { add(car: typeof a): void; remove(car: typeof a): void };
  };
  // Whether `a`, long at its junction, says so when `b` is 5 m ahead of it, going `turned` radians off a's way.
  const says = (turned: number, speed: number) => {
    const [x, y, z] = t.point(a, a.odo + 5);
    inside.bodies.remove(b);
    b.body.at = [x, y, z];
    b.body.radius = 1;
    b.speed = speed;
    b.yaw = a.yaw + turned;
    inside.bodies.add(b);
    a.waiting = 20;
    a.want.at = [];
    const zone = { from: a.odo, to: a.odo + 10, speed: 5, side: -1, major: 1, held: false };
    assert.equal(inside.take(a, zone), false, 'somebody is there');
    return a.want.at.length > 0;
  };
  assert.ok(says(Math.PI, 6), 'one coming the other way');
  assert.ok(says(Math.PI / 2, 6), 'one crossing');
  assert.ok(says(0, 6), 'one driving ahead the same way');
  assert.ok(!says(Math.PI, 0), 'one standing there');
});

test('a car that has waited long at its junction takes another way from there, on one unbroken path', () => {
  const t = new Traffic({ roads: new Roads(city()), models: fleet(), count: 1, seed: 3, focus: () => [] });
  const [car] = t.cars;
  const after = () => car.legs[car.legs.findLastIndex((l) => l.from <= car.odo) + 1];
  for (let i = 0; i < 3000 && !(car.zones[0] && !car.zones[0].held && after()); i++) t.step(1 / 30);
  const planned = after().way.edge;
  (t as unknown as { giveUp(c: typeof car): void }).giveUp(car);
  assert.notEqual(after().way.edge, planned);
  for (let i = 1; i < car.d.length; i++) {
    const step = Math.hypot(car.x[i] - car.x[i - 1], car.z[i] - car.z[i - 1]);
    assert.ok(Math.abs(car.d[i] - car.d[i - 1] - step) < 0.5, `the path breaks at ${i}: ${step} m`);
  }
});

test('a car that cannot go is not taken off the road before a player’s eyes', () => {
  let eye: [number, number] = [0, 0];
  const t = new Traffic({ roads: new Roads(city()), models: fleet(), count: 1, seed: 3, focus: () => [eye] });
  const [car] = t.cars;
  /** Whether the car, standing for `still` seconds `away` m from the player, is left where it is. */
  const stays = (away: number, still: number) => {
    const [x, , z] = t.point(car, car.odo);
    eye = [x + away, z];
    car.speed = 0;
    car.still = still;
    const life = car.life;
    t.step(1 / 30);
    return car.life === life;
  };
  assert.ok(stays(20, 100), 'in sight');
  assert.ok(!stays(120, 100), 'out of sight');
  assert.ok(!stays(20, 200), 'nothing else will move it');
});

test('where there are no lights no car stands for half a minute', () => {
  const t = new Traffic({ roads: new Roads(city()), models: fleet(), count: 160, seed: 5, focus: () => [] });
  let longest = 0;
  for (let i = 0; i < 30 * 180; i++) {
    t.step(1 / 30);
    for (const c of t.cars) if (c.on) longest = Math.max(longest, c.still);
  }
  assert.ok(longest < 30, `${longest.toFixed(0)} s`);
});

test('one already on a road kept for a newcomer does not stand in it to turn left', () => {
  const roads = new Roads(city());
  const kept = roads.ways.filter((w) => w.from.endsWith(',2') && w.to.endsWith(',2')).map((w) => w.edge.id);
  const t = new Traffic({ roads, models: fleet(), count: 160, seed: 5, focus: () => [] });
  t.quiet([[-1000, -1000, 0, 1, false, kept]]);
  const turn = (t as unknown as { turn(a: unknown, b: unknown): number }).turn.bind(t);
  const seen = new Set(t.cars.flatMap((c) => c.legs));
  let off = 0,
    left = 0;
  for (let i = 0; i < 1800; i++) {
    t.step(1 / 30);
    for (const c of t.cars)
      for (const [n, leg] of c.legs.entries()) {
        const before = c.legs[n - 1];
        if (seen.has(leg) || !before) continue;
        seen.add(leg);
        if (!kept.includes(before.way.edge.id) || kept.includes(leg.way.edge.id)) continue;
        off++;
        if (turn(before.way, leg.way) < -0.5) left++;
      }
  }
  assert.ok(off > 0, 'nobody left the road: the test says nothing');
  assert.equal(left, 0);
});

test('a newly come player is given a quiet city: no queue, nothing new, no one vanishing before their eyes', () => {
  let focus: [number, number][] = [];
  const t = new Traffic({ roads: new Roads(city()), models: fleet(), count: 160, seed: 5, focus: () => focus });
  for (let i = 0; i < 600; i++) t.step(1 / 30);
  const radius = 150,
    far = (c: (typeof t.cars)[number], x: number, z: number) => Math.hypot(t.pose(c).x - x, t.pose(c).z - z);
  // Where most cars stand, looking along +z.
  const standing = t.cars.filter((c) => c.on && c.speed < 0.5);
  const { x, z } = t.pose(
    standing.sort(
      (a, b) =>
        standing.filter((c) => far(c, t.pose(b).x, t.pose(b).z) < radius).length -
        standing.filter((c) => far(c, t.pose(a).x, t.pose(a).z) < radius).length,
    )[0],
  );
  focus = [[x, z]];
  assert.ok(standing.filter((c) => far(c, x, z) < radius).length > 3, 'no queue to clear');
  t.quiet([[x, z, 0, radius, true]]);
  assert.equal(t.cars.filter((c) => c.on && c.speed < 0.5 && far(c, x, z) < radius).length, 0, 'the queue is gone');
  // Half a minute: nothing is put inside, and nothing seen ahead or near is taken away.
  let vanished = 0,
    born = 0;
  for (let i = 0; i < 900; i++) {
    const before = t.cars.map((c) => ({ life: c.life, on: c.on, at: c.on ? t.pose(c) : undefined, stuck: t.stuck }));
    t.quiet([[x, z, 0, radius, false]]);
    for (const [n, c] of t.cars.entries()) {
      const was = before[n].at;
      if (before[n].on && !c.on && was && (Math.hypot(was.x - x, was.z - z) <= 60 || was.z > z)) vanished++;
    }
    const lives = t.cars.map((c) => c.life);
    t.step(1 / 30);
    for (const [n, c] of t.cars.entries()) if (c.on && c.life !== lives[n] && far(c, x, z) < radius) born++;
  }
  assert.equal(vanished, 0, 'taken from before their eyes');
  assert.equal(born, 0, 'put inside the quiet');
});

test('nobody turns into a road kept for a newcomer, or is put on it', () => {
  const uses = (keep: boolean) => {
    const roads = new Roads(city()),
      { id } = roads.ways.find((w) => w.from === '2,2' && w.to === '3,2')!.edge;
    const t = new Traffic({ roads, models: fleet(), count: 160, seed: 5, focus: () => [] });
    if (keep) t.quiet([[-1000, -1000, 0, 1, false, [id]]]);
    // Those already there, or on their way there, when the road is kept may finish: only what comes later counts.
    const known = new Set(t.cars.flatMap((c) => c.legs));
    let newly = 0;
    for (let i = 0; i < 1800; i++) {
      t.step(1 / 30);
      for (const c of t.cars)
        for (const [n, leg] of c.legs.entries()) {
          if (known.has(leg)) continue;
          known.add(leg);
          if (c.on && leg.way.edge.id === id && c.legs[n - 1]?.way.edge.id !== id) newly++;
        }
    }
    return newly;
  };
  assert.ok(uses(false) > 0, 'the road is not used at all: the test says nothing');
  assert.equal(uses(true), 0);
});

test('the kerb lane empties around a newly come player', () => {
  const kerb = (quiet: boolean) => {
    const t = new Traffic({ roads: new Roads(city()), models: fleet(), count: 160, seed: 5 });
    let seen = 0;
    for (let i = 0; i < 1800; i++) {
      // Far off the side, so that nobody is near enough to be taken away: only the lane rule is at work.
      if (quiet) t.quiet([[300, 300, 0, 200, false]]);
      t.step(1 / 30);
      if (i < 900) continue;
      for (const c of t.cars) {
        const leg = c.on ? c.legs.findLast((l) => l.from <= c.odo) : undefined;
        if (
          leg &&
          leg.way.lanes > 1 &&
          leg.lane === leg.way.lanes - 1 &&
          Math.hypot(t.pose(c).x - 300, t.pose(c).z - 300) < 200
        )
          seen++;
      }
    }
    return seen;
  };
  const [busy, calm] = [kerb(false), kerb(true)];
  assert.ok(calm < busy * 0.6, `kerb lane ${calm} against ${busy}`);
});
