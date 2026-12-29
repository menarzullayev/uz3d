// A whole race over real sockets: twenty cars, the server alone deciding who passed what and when.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Flag } from '@uz3d/core';
import { crossing } from '../src/race/index.ts';
import { until } from './client.ts';
import { FAST, gate, news, sleep, world } from './racing.ts';

test('a gate is passed only the right way, and within its width', () => {
  const g = gate(0);
  assert.equal(crossing(g, { x: 0, z: -1 }, { x: 0, z: 3 }), 0.25);
  assert.equal(crossing(g, { x: 0, z: 1 }, { x: 0, z: -1 }), undefined);
  assert.equal(crossing(g, { x: 11, z: -1 }, { x: 11, z: 1 }), undefined);
});

test('twenty race: places by the server, one jumps the start, one cuts the course, one drops and comes back', async () => {
  // no step is too long here: a stall of a loaded machine is not what this asks about
  const w = await world({ jump: 1000, spareMs: 8000 });
  const cars: Awaited<ReturnType<typeof w.car>>[] = [];
  for (let i = 0; i < 20; i++) cars.push(await w.car(`acc-${i}`));
  try {
    for (const c of cars) c.join();
    await until(() => news(cars[0]!.slow, 'open').at(-1)?.ids.length === 20, 'twenty in the lobby', 8000);
    const grids = await Promise.all(cars.map((c) => c.grid()));
    assert.deepEqual(
      grids.map((g) => g.slot).sort((a, b) => a - b),
      [...Array(20).keys()],
    );
    const startAt = grids[0]!.startAt;

    const [early, cutter, dropper, ...honest] = cars;
    await sleep(FAST.settleMs + 100);
    early!.at.z = 3;
    early!.send();
    await until(() => news(early!.slow, 'out')[0]?.why === 'early', 'out for the early start');

    while (Date.now() < startAt) {
      for (const c of cars.slice(1)) c.send();
      await sleep(50);
    }
    const run = async (c: (typeof cars)[number], speed: number, x = c.at.x) => {
      await c.drive(x, 85, speed);
      // A page goes on saying where it stands. On a loaded machine the server drops what is over its rate of inputs,
      // and that may be the very last of a fast car's few.
      for (let i = 0; i < 40 && !news(c.slow, 'done').length; i++) {
        await sleep(100);
        c.send();
      }
    };
    // past the first gate on the grass, back onto the road before the last
    const cut = (async () => {
      await cutter!.drive(30, 0, 60);
      await cutter!.drive(30, 60, 60);
      await cutter!.drive(0, 60, 60);
      await cutter!.drive(0, 85, 60);
    })();
    let back: Awaited<ReturnType<typeof w.car>> | undefined;
    const drop = (async () => {
      await dropper!.drive(dropper!.at.x, 50, 30);
      await sleep(100);
      dropper!.ws.close();
      await sleep(200);
      back = await w.car(dropper!.account);
      // put back at the last gate it passed
      assert.ok(Math.abs(back.at.z - 40) < 0.1, `back at ${back.at.z}`);
      assert.equal((await back.grid()).startAt, startAt);
      back.at.z = 40;
      await sleep(100);
      await run(back, 30, 0);
    })();
    await Promise.all([...honest.map((c, i) => run(c, 20 + 2 * i)), cut, drop]);

    const results = await until(() => news(honest[0]!.slow, 'results')[0], 'the results', 20_000);
    const finished = results.list.filter((r) => r.ms !== null);
    assert.equal(finished.length, 18, JSON.stringify(results.list));
    assert.deepEqual(
      finished.map((r) => r.ms),
      finished.map((r) => r.ms).sort((a, b) => a! - b!),
    );
    assert.equal(results.list.find((r) => r.id === cutter!.id)!.ms, null);
    assert.equal(news(cutter!.slow, 'done').length, 0);
    assert.equal(news(cutter!.slow, 'out')[0]?.why, 'time');
    assert.equal(news(back!.slow, 'done').length, 1);

    // once for each who finished, and the places as told to the cars
    assert.equal(w.finishes.length, 18);
    assert.deepEqual(
      w.finishes.map((f) => f.place),
      [...Array(18).keys()].map((i) => i + 1),
    );
    assert.equal(new Set(w.finishes.map((f) => f.race)).size, 1);
    // who has passed no gate is no rival: the early starter and the cutter never do
    assert.equal(w.finishes.at(-1)!.entrants, 18);
    const times = w.finishes.map((f) => f.ms);
    assert.deepEqual(
      times,
      [...times].sort((a, b) => a - b),
    );
    assert.equal(w.finishes[0]!.id, results.list[0]!.id);
    for (const c of honest) assert.equal(news(c.slow, 'done').length, 1);
    assert.ok(news(honest[0]!.slow, 'run').some((r) => r.order.length === 19 && r.gate === 2));

    // over: the track takes a new race at once
    const opens = news(honest[0]!.slow, 'open').length;
    honest[0]!.join();
    await until(() => news(honest[0]!.slow, 'open').length > opens, 'a new lobby');
    back!.ws.close();
  } finally {
    for (const c of cars) c.ws.close();
    await w.server.stop();
  }
});

test('nothing saved up on the grid, no time for a jump, and no way back from far off the course', async () => {
  const w = await world();
  const silent = await w.car('silent');
  const jumper = await w.car('jumper');
  const strayer = await w.car('strayer');
  const walker = await w.car('walker');
  try {
    for (const c of [silent, jumper, strayer, walker]) c.join();
    const [mine, , , its] = await Promise.all([silent.grid(), jumper.grid(), strayer.grid(), walker.grid()]);
    const body = (c: typeof silent) => w.server.world.bodies.get(c.id)!;
    const stood = body(silent).z;
    await sleep(100);
    // out of the car on the grid
    walker.send(Flag.OnFoot);
    while (Date.now() < mine.startAt + 900) {
      jumper.send();
      strayer.send();
      await sleep(50);
    }
    // said nothing since the grid, then a long way ahead, and again
    for (const ahead of [59, 59]) {
      for (const c of [silent, walker]) {
        c.at.z += ahead;
        c.send();
      }
      await sleep(100);
    }
    assert.equal(body(silent).z, stood);
    assert.equal(body(walker).z, its.z);

    // saved up by standing, then spent at once: it is taken, the time is not
    jumper.at.z += 65;
    jumper.send();
    await sleep(100);
    await jumper.drive(jumper.at.x, 85, 40);
    await until(() => news(jumper.slow, 'out')[0]?.why === 'time', 'no time for it');
    assert.equal(news(jumper.slow, 'done').length, 0);
    assert.equal(w.finishes.length, 0);

    await strayer.drive(190, strayer.at.z, 60);
    await sleep(100);
    strayer.ws.close();
    await sleep(200);
    const back = await w.car('strayer');
    await sleep(300);
    assert.ok(back.at.x === 90 && news(back.slow, 'grid').length === 0, 'not back in the race');
    back.ws.close();
  } finally {
    for (const c of [silent, jumper, strayer, walker]) c.ws.close();
    await w.server.stop();
  }
});

test('who cannot join is told why, and who leaves the lobby is gone from it', async () => {
  const w = await world();
  const a = await w.car('a');
  const b = await w.car('b');
  const refusals = (c: typeof a) =>
    c.slow.flatMap((m) => (m.type === 'play' ? m.events.flatMap((e) => (e.type === 'refused' ? [e.code] : [])) : []));
  try {
    a.say({ type: 'race', do: 'join', track: 'none' });
    await until(() => refusals(a).includes('race-unknown'), 'no such track');
    await b.drive(0, -140, 60);
    await sleep(100);
    b.join();
    await until(() => refusals(b).includes('race-far'), 'too far');
    a.join();
    a.join();
    await until(() => refusals(a).includes('race-in'), 'twice');
    a.say({ type: 'race', do: 'leave' });
    await until(() => news(a.slow, 'out')[0]?.why === 'left', 'out');
    a.join();
    await until(() => news(a.slow, 'open').length === 2, 'in again');
  } finally {
    a.ws.close();
    b.ws.close();
    await w.server.stop();
  }
});

test('a car left on the grid is no rival, and only who drives the course is racing', async () => {
  // the race is over 9 s after the start
  const w = await world({ slowest: 20, spareMs: 5000, stall: 6000, jump: 1000 });
  const idle = await w.car('idle');
  const runner = await w.car('runner');
  const tourist = await w.car('tourist');
  const slow = await w.car('slow');
  try {
    for (const c of [idle, runner, tourist, slow]) c.join();
    const [mine] = await Promise.all([idle.grid(), runner.grid(), tourist.grid(), slow.grid()]);
    await until(() => Date.now() > mine.startAt + 100, 'the start', 8000);
    assert.ok(w.racing('idle') && w.racing('runner'));
    // off the course: what the street forbids is forbidden there
    const off = tourist.drive(170, tourist.at.z, 40).then(async () => {
      await until(() => !w.racing('tourist'), 'off course', 2000);
      assert.ok(Date.now() < mine.startAt + 5500, 'for the way it went, not for the time it took');
    });
    const getting = slow.drive(slow.at.x, 85, 10);
    await Promise.all([off, runner.drive(runner.at.x, 85, 35)]);
    await until(() => w.finishes.length, 'the finish');
    assert.equal(w.finishes[0]!.entrants, 1, 'neither the idle one nor the one who drove off raced');
    // still on the grid and no nearer the first gate for as long as one may stand
    await until(() => !w.racing('idle'), 'the idle one is not racing', 8000);
    assert.equal(news(idle.slow, 'out').length, 0, 'before the race is over');
    await until(() => Date.now() > mine.startAt + 7000, 'a while longer', 3000);
    assert.ok(w.racing('slow'), 'slow, but getting on');
    await getting;
  } finally {
    for (const c of [idle, runner, tourist, slow]) c.ws.close();
    await w.server.stop();
  }
});
