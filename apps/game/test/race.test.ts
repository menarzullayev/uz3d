// A whole race over real sockets: twenty cars, the server alone deciding who passed what and when.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Flag, type RaceNews, type SlowFromServer, writeInput } from '@uz3d/core';
import type { GameFeature, GameServices } from '../src/feature.ts';
import { crossing, type Finish, raceFeature, type Track } from '../src/race/index.ts';
import { startServer } from '../src/server.ts';
import { connect, until } from './client.ts';

const gate = (z: number) => ({ x: 0, y: 0, z, heading: 0, width: 20 });
const TRACK: Track = { code: 'test', kind: 'sprint', laps: 1, gates: [gate(0), gate(40), gate(80)] };
// wide enough apart that a loaded machine still does each thing in its own window
const FAST = { lobbyMs: 3000, gridMs: 2500, settleMs: 300, readyMs: 300, spareMs: 3000, awayMs: 8000, newsMs: 100 };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const news = <S extends RaceNews['state']>(slow: SlowFromServer[], state: S) =>
  slow.filter((m): m is Extract<RaceNews, { state: S }> => m.type === 'race' && m.state === state);

async function world(rules: Parameters<typeof raceFeature>[0] = {}) {
  const finishes: Finish[] = [];
  const track: GameFeature = {
    name: 'tracks',
    after: ['race'],
    start(c) {
      const race: GameServices['race'] = c.find('race')!;
      race.add([TRACK]);
      race.onFinish((f) => finishes.push(f));
    },
  };
  // as the real one: who has been here is put back where they were last saved
  const been = new Set<string>();
  const save: GameFeature = {
    name: 'save',
    async spawn(who) {
      const again = been.has(who.account);
      been.add(who.account);
      return again ? [90, 0, 90, 0] : undefined;
    },
  };
  const server = await startServer({
    host: '127.0.0.1',
    port: 0,
    maxPlayers: 40,
    city: 'test',
    spawn: [0, 0, -20, 0],
    features: [save, raceFeature({ ...FAST, ...rules }), track],
    identify: async (token) => (token ? { account: token, guest: false, name: token, adult: true } : undefined),
  });

  /** A player's page: it drives the car it has, and takes the place the server puts it on. */
  async function car(account: string) {
    const c = await connect(server.port);
    c.hello(account);
    const welcome = (await c.welcome()) as Extract<SlowFromServer, { type: 'welcome' }>;
    const [x, y, z, yaw] = welcome.spawn;
    const at = { x, y, z, yaw };
    let seq = 0;
    const send = (flags = 0) => c.ws.send(writeInput({ seq: ++seq, gas: 1, steer: 0, flags, ...at }));
    const grid = async () => {
      const g = await until(() => news(c.slow, 'grid').at(-1), `grid for ${account}`, 8000);
      Object.assign(at, { x: g.x, y: g.y, z: g.z, yaw: g.yaw });
      send();
      return g;
    };
    /** At `speed` m/s to the point, in steps as a page sends them. */
    const drive = async (toX: number, toZ: number, speed: number) => {
      for (let last = performance.now(); Math.hypot(toX - at.x, toZ - at.z) > 0.01 && c.ws.readyState === 1; ) {
        await sleep(40);
        const step = (speed * (performance.now() - last)) / 1000;
        last = performance.now();
        const left = Math.hypot(toX - at.x, toZ - at.z);
        const k = Math.min(1, step / left);
        at.x += (toX - at.x) * k;
        at.z += (toZ - at.z) * k;
        send();
      }
    };
    return {
      ...c,
      account,
      id: welcome.id,
      at,
      send,
      grid,
      drive,
      join: () => c.say({ type: 'race', do: 'join', track: 'test' }),
    };
  }
  return { server, finishes, car };
}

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
    const run = async (c: (typeof cars)[number], speed: number) => c.drive(c.at.x, 85, speed);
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
      await back.drive(0, 85, 30);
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
    assert.equal(w.finishes[0]!.entrants, 20);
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
