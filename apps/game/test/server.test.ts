import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import {
  Flag,
  PROTOCOL,
  readSlow,
  readSnapshot,
  type SlowFromServer,
  type Snapshot,
  slowFromServer,
  writeInput,
  writeSlow,
} from '@uz3d/core';
import { isPlate } from '@uz3d/core/physics/plates';
import { startPlaces } from '../src/city.ts';
import { findFeatures, type GameCtx, type GameFeature } from '../src/feature.ts';
import { startServer } from '../src/server.ts';

let server: Awaited<ReturnType<typeof startServer>>;
let game: GameCtx;
const log: string[] = [];
let broken = false;
/** Holds the next joins until the test lets them finish. */
let held: Promise<void> | undefined;
const jobs: GameFeature = {
  name: 'jobs',
  after: ['clockwork'],
  start: (ctx) => {
    game = ctx;
    log.push('start jobs');
  },
  async join(p) {
    await (held ?? new Promise((r) => setTimeout(r, 30))); // as if a wallet were read from the database
    log.push(`join ${p.body.id} ${p.guest && p.account.startsWith('guest:')}`);
  },
  leave: (p) => void log.push(`leave ${p.body.id}`),
  stop: () => void log.push('stop jobs'),
  message(p, m) {
    if (m.type !== 'play') return false;
    game.say(p.body.id, { type: 'play', events: [{ type: 'me', balance: 5, xp: 0, level: 1 }] });
    return true;
  },
  tick() {
    if (broken) throw new Error('a mistake of one team');
  },
};
const clockwork: GameFeature = { name: 'clockwork', start: () => void log.push('start clockwork') };
before(async () => {
  server = await startServer({
    // the two seconds a newcomer waits have their own test
    chatAfter: 0,
    host: '127.0.0.1',
    port: 0,
    maxPlayers: 3,
    city: 'test',
    spawn: [10, 0.6, -20, 1],
    features: [jobs, clockwork],
  });
});
after(async () => {
  await server.stop();
  assert.equal(log.at(-1), 'stop jobs');
});

async function connect(port = server.port, headers?: Record<string, string>) {
  // the second argument with headers is Node's own
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers } as unknown as string[]);
  ws.binaryType = 'arraybuffer';
  const slow: SlowFromServer[] = [];
  let last: Snapshot | undefined;
  ws.onmessage = (e) => {
    last = readSnapshot(e.data) ?? last;
    const m = readSlow(slowFromServer, e.data);
    if (m) slow.push(m);
  };
  await new Promise((ok, no) => {
    ws.onopen = ok;
    ws.onerror = no;
  });
  let seq = 0;
  return {
    ws,
    slow,
    snapshot: () => last,
    say: (m: Parameters<typeof writeSlow>[0]) => ws.send(writeSlow(m)),
    move: (x: number, z: number, flags = 1) =>
      ws.send(writeInput({ seq: ++seq, gas: 1, steer: 0, flags, x, y: 0.6, z, yaw: 0 })),
  };
}
async function until<T>(f: () => T | undefined | false, what: string, tries = 200): Promise<T> {
  for (let i = 0; i < tries; i++) {
    const v = f();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`waited too long: ${what}`);
}
const join = async () => {
  const c = await connect();
  c.say({ type: 'hello', protocol: PROTOCOL });
  const w = await until(() => c.slow.find((m) => m.type === 'welcome'), 'welcome');
  return { ...c, id: w.id };
};

test('two players see each other move, a teleport is refused, leaving is announced, the limit holds', async () => {
  const a = await join();
  const b = await join();
  await until(() => a.snapshot()?.others.some((o) => o.id === b.id), 'a sees b');
  await until(
    () => a.slow.some((m) => m.type === 'seen' && m.list.some((l) => l.id === b.id)),
    'a knows the name of b',
  );
  b.move(11, -19);
  await until(
    () => a.snapshot()?.others.some((o) => o.id === b.id && Math.abs(o.x - 11) < 0.02 && Math.abs(o.z + 19) < 0.02),
    'a sees the step',
  );
  b.move(5000, 5000);
  await until(() => (b.snapshot()?.ack ?? 0) >= 2, 'the second input is answered');
  assert.ok(Math.abs(b.snapshot()!.me.x - 11) < 0.02, 'the server keeps the old place');
  assert.equal(server.world.bodies.get(b.id)!.refused, 1);

  a.say({ type: 'chat', text: 'Salom!' });
  await until(() => b.slow.some((m) => m.type === 'chat' && m.from === a.id && m.text === 'Salom!'), 'chat');

  const c = await join();
  const d = await connect();
  d.say({ type: 'hello', protocol: PROTOCOL });
  await until(() => d.slow.some((m) => m.type === 'error' && m.code === 'full'), 'the fourth is refused');
  d.ws.close();
  c.ws.close();
  b.ws.close();
  await until(() => a.slow.some((m) => m.type === 'gone' && m.ids.includes(b.id)), 'a hears that b left');
  a.ws.close();
  await until(() => server.world.bodies.size === 0, 'empty world');
});

test('who has left is in no later snapshot, though neighbours are looked up only now and then', async () => {
  const a = await join();
  // after the first tick, which looks up out of turn
  await until(() => a.snapshot(), 'a first snapshot');
  // a car put beside the player, and taken away as soon as the player is told of it: that was a tick that looked the
  // neighbours up, so the two ticks after it go by the list kept from then
  const car = server.world.add(12, 0.6, -20, 0, { name: '', kind: 'traffic', model: 'x' });
  let after = 0;
  let ghosts = 0;
  let gone = false;
  a.ws.addEventListener('message', (e) => {
    const s = readSnapshot(e.data);
    if (s && gone) {
      after++;
      if (s.others.some((o) => o.id === car.id)) ghosts++;
    }
    const m = readSlow(slowFromServer, e.data);
    if (m?.type === 'seen' && m.list.some((l) => l.id === car.id)) server.world.remove(car.id);
    if (m?.type === 'gone' && m.ids.includes(car.id)) gone = true;
  });
  await until(() => after >= 5, 'snapshots after the farewell');
  assert.equal(ghosts, 0);
  a.ws.close();
  await until(() => server.world.bodies.size === 0, 'empty world');
});

test('the chosen car: others see model and paint, unknown models and a change on foot are refused', async () => {
  const a = await join();
  const b = await join();
  const look = () =>
    a.slow
      .flatMap((m) => (m.type === 'seen' ? m.list : []))
      .filter((l) => l.id === b.id)
      .at(-1);
  const refused = () => b.slow.filter((m) => m.type === 'error' && m.code === 'no-such-car').length;
  await until(() => look()?.model === 'car-cobalt', 'a sees the first car');
  b.say({ type: 'car', model: 'bus-yutong', paint: 0x1f3f6e });
  await until(() => look()?.model === 'bus-yutong' && look()?.paint === 0x1f3f6e, 'a sees the bus in its colour');
  const { lookVersion } = server.world.bodies.get(b.id)!;
  b.say({ type: 'car', model: 'bus-yutong', paint: 0x1f3f6e });
  // the name says what it is: a car's body is not a bus's, nor the other way round
  for (const model of ['car-tank', 'yutong', 'car-constructor', 'bus-cobalt', 'car-yutong'])
    b.say({ type: 'car', model });
  await until(() => refused() === 5, 'five refusals');
  assert.equal(server.world.bodies.get(b.id)!.lookVersion, lookVersion, 'the same car again is told to nobody');
  b.say({ type: 'car', model: 'bus-yutong', paint: 0x1f3f6e, damage: 2 });
  await until(() => look()?.damage === 2, 'a sees the dents');
  b.move(11, -20, Flag.OnFoot);
  await until(() => b.snapshot()!.me.flags & Flag.OnFoot, 'on foot');
  const left = () => a.slow.flatMap((m) => (m.type === 'seen' ? m.list : [])).find((l) => l.kind === 'parked');
  assert.equal((await until(left, 'a sees the car left behind')).damage, 2, 'it stays dented');
  b.say({ type: 'car', model: 'car-damas' });
  await until(() => refused() === 6, 'refused on foot');
  a.ws.close();
  b.ws.close();
  await until(() => server.world.bodies.size === 0, 'empty world');
});

test('somebody gets out: the others see a person and a parked car, the person is told when it is still on foot', async () => {
  const a = await join();
  const b = await join();
  const flags = () => b.snapshot()!.me.flags & Flag.OnFoot;
  b.move(11, -20, Flag.OnFoot);
  const parked = () => a.slow.flatMap((m) => (m.type === 'seen' ? m.list : [])).find((l) => l.kind === 'parked');
  const car = await until(parked, 'a sees the car');
  await until(() => a.snapshot()!.others.some((o) => o.id === b.id && o.flags & Flag.OnFoot), 'a sees a person');
  assert.ok(!b.snapshot()!.others.some((o) => o.id === car.id), 'the own car is not in the list');
  const place = server.world.bodies.get(b.id)!;
  place.x += 30; // carried away, so that the test need not walk
  b.move(41, -20, 0);
  await until(() => b.snapshot()!.ack === 2, 'the attempt to get in is answered');
  assert.ok(flags(), 'too far from the car');
  b.ws.close();
  await until(() => a.slow.some((m) => m.type === 'gone' && m.ids.includes(car.id)), 'the car leaves with its owner');
  a.ws.close();
  await until(() => server.world.bodies.size === 0, 'empty world');
});

test('strangers and garbage do not get in', async () => {
  const c = await connect();
  c.say({ type: 'chat', text: 'x' });
  await until(() => c.slow.some((m) => m.type === 'error' && m.code === 'hello-first'), 'hello first');
  c.ws.send(new Uint8Array([9, 9, 9]));
  await until(() => c.slow.some((m) => m.type === 'error' && m.code === 'bad-message'), 'bad message');
  c.move(0, 0);
  c.say({ type: 'hello', protocol: 999 });
  await until(() => c.ws.readyState === WebSocket.CLOSED, 'an old client is told and hung up');
  assert.ok(c.slow.some((m) => m.type === 'error' && m.code === 'old-client'));
  assert.equal(server.world.bodies.size, 0);
  const health = (await (await fetch(`http://127.0.0.1:${server.port}/health`)).json()) as { ok: boolean };
  assert.equal(health.ok, true);
});

test('a message larger than any honest one ends the line; the largest honest one is read', async () => {
  const honest = await connect();
  honest.say({ type: 'hello', protocol: PROTOCOL, token: 'x'.repeat(4096) });
  await until(() => honest.slow.some((m) => m.type === 'welcome' || m.type === 'error'), 'the longest ticket');
  assert.ok(!honest.slow.some((m) => m.type === 'error' && m.code === 'bad-message'));
  honest.ws.close();
  const big = await connect();
  big.ws.send(new Uint8Array(6000));
  await until(() => big.ws.readyState === WebSocket.CLOSED, 'hung up');
  await until(() => server.world.bodies.size === 0, 'empty world');
});

test('features hear joins, messages and leaving; a broken one does not stop the city', async () => {
  assert.deepEqual(log.slice(0, 2), ['start clockwork', 'start jobs']);
  let finish = () => {};
  held = new Promise((r) => (finish = r));
  const a = await join();
  try {
    a.say({ type: 'play', cmd: { type: 'me' } });
    await until(
      () => a.slow.some((m) => m.type === 'error' && m.code === 'not-ready'),
      'a message before the join is finished',
    );
  } finally {
    // a held join would hang every test after this one
    held = undefined;
    finish();
  }
  await until(() => log.includes(`join ${a.id} true`), 'join');
  a.say({ type: 'play', cmd: { type: 'me' } });
  await until(() => a.slow.some((m) => m.type === 'play' && m.events[0].type === 'me'), 'the answer of the feature');

  broken = true;
  const before = (await until(() => a.snapshot(), 'the first snapshot')).time;
  await until(() => a.snapshot()!.time > before + 300, 'snapshots go on');
  broken = false;
  const health = (await (await fetch(`http://127.0.0.1:${server.port}/health`)).json()) as { failures: number };
  assert.ok(health.failures > 2);

  const tram = game.world.add(12, 0, -20, 0, { name: 'Tramvay', kind: 'traffic', model: 'bus-yutong' });
  const names = () => a.slow.flatMap((m) => (m.type === 'seen' ? m.list : [])).filter((l) => l.id === tram.id);
  await until(() => names()[0]?.name === 'Tramvay', 'a body added by a feature is introduced');
  game.world.dress(tram, { ...tram.look, paint: 255 });
  await until(() => names()[1]?.paint === 255, 'a new look is told once more');
  assert.equal(names().length, 2);
  game.world.remove(tram.id);
  await until(() => a.slow.some((m) => m.type === 'gone' && m.ids.includes(tram.id)), 'gone');
  a.ws.close();
  await until(() => log.includes(`leave ${a.id}`), 'leave');
});

test('features are found by folder', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-features-'));
  const write = (name: string, code: string) => {
    fs.mkdirSync(path.join(dir, name));
    fs.writeFileSync(path.join(dir, name, 'index.ts'), code);
  };
  write('b', "export default { name: 'b' };");
  write('a', "export default { name: 'a' };");
  fs.mkdirSync(path.join(dir, 'empty'));
  assert.deepEqual(
    (await findFeatures(dir)).map((f) => f.name),
    ['a', 'b'],
  );
  write('c', 'export const x = 1;');
  await assert.rejects(findFeatures(dir), /c\/index.ts must default-export/);
  fs.rmSync(dir, { recursive: true });
});

const plain = {
  chatAfter: 0,
  host: '127.0.0.1',
  port: 0,
  maxPlayers: 5,
  city: 't',
  spawn: [0, 0, 0, 0] as [number, number, number, number],
};

test('an async mistake is counted; a feature that cannot start is left out together with those that need it', async () => {
  const heard: string[] = [];
  const no = async () => Promise.reject(new Error('no database'));
  const s = await startServer({
    ...plain,
    features: [
      { name: 'rejects', join: no },
      { name: 'dead', start: no, join: () => void heard.push('dead') },
      { name: 'needs-dead', after: ['dead'], join: () => void heard.push('needs-dead') },
      { name: 'fine', join: () => void heard.push('fine') },
    ],
  });
  const c = await connect(s.port);
  c.say({ type: 'hello', protocol: PROTOCOL });
  await until(() => heard.length, 'the healthy feature works');
  const health = (await (await fetch(`http://127.0.0.1:${s.port}/health`)).json()) as { failures: number };
  assert.deepEqual([heard, health.failures], [['fine'], 3]);
  await s.stop();
});

test('a slow server tells the state every other tick, and still says who is there', async () => {
  const two = async (slowTickMs: number) => {
    const s = await startServer({ ...plain, slowTickMs });
    const a = await connect(s.port);
    a.say({ type: 'hello', protocol: PROTOCOL });
    const b = await connect(s.port);
    b.say({ type: 'hello', protocol: PROTOCOL });
    await until(() => a.slow.some((m) => m.type === 'seen') && a.snapshot()?.others.length, 'the other is told of');
    const got = { n: 0 };
    a.ws.addEventListener('message', (e) => void (readSnapshot(e.data) && got.n++));
    const health = async () =>
      (await (await fetch(`http://127.0.0.1:${s.port}/health`)).json()) as { snapshotsPerSecond: number };
    const stop = async () => {
      a.ws.close();
      b.ws.close();
      await s.stop();
    };
    return { got, health, stop };
  };
  // any tick at all is too slow for the one, none for the other; side by side, so a busy machine slows both alike
  const [half, full] = await Promise.all([two(0), two(1e9)]);
  half.got.n = full.got.n = 0;
  await new Promise((r) => setTimeout(r, 2000));
  assert.ok(half.got.n > 0 && half.got.n < full.got.n * 0.75, `${half.got.n} snapshots against ${full.got.n}`);
  assert.equal((await half.health()).snapshotsPerSecond, 7.5);
  assert.equal((await full.health()).snapshotsPerSecond, 15);
  await Promise.all([half.stop(), full.stop()]);
});

test('welcome names the city read and the own number: an account keeps it, a guest has a new one each visit', async () => {
  const s = await startServer({
    ...plain,
    tiles: 'v7',
    identify: async (token) => ({ account: token!, guest: token === 'mehmon', name: '', adult: true }),
  });
  const visit = async (token: string) => {
    const c = await connect(s.port);
    c.say({ type: 'hello', protocol: PROTOCOL, token });
    const w = await until(() => c.slow.find((m) => m.type === 'welcome'), 'welcome');
    assert.equal(w.tiles, 'v7');
    assert.ok(isPlate(w.plate!), w.plate);
    return { ...c, id: w.id, plate: w.plate };
  };
  const other = await visit('watching');
  const plates: Record<string, (string | undefined)[]> = {};
  for (const token of ['ali', 'mehmon', 'ali', 'mehmon']) {
    const c = await visit(token);
    const seen = await until(
      () => other.slow.flatMap((m) => (m.type === 'seen' ? m.list : [])).find((l) => l.id === c.id),
      'the others see the car',
    );
    assert.equal(seen.plate, c.plate, 'the number the others read is the own one');
    (plates[token] ??= []).push(c.plate);
    c.ws.close();
    await until(() => s.world.bodies.size === 1, 'gone');
  }
  assert.equal(plates.ali![0], plates.ali![1]);
  assert.notEqual(plates.mehmon![0], plates.mehmon![1]);
  await s.stop();
});

test('identity: token, rejection, trouble of the account service, leaving while it answers', async () => {
  const seen: string[] = [];
  const s = await startServer({
    ...plain,
    async identify(token) {
      await new Promise((r) => setTimeout(r, 40));
      if (token === 'down') throw new Error('account service is down');
      return token === 'ali' ? { account: 'a-1', guest: false, name: 'Ali', adult: true } : undefined;
    },
    features: [
      {
        name: 'f',
        join: (p) => void seen.push(`${p.account} ${p.name} ${p.adult}`),
        leave: (p) => void seen.push(`bye ${p.account}`),
      },
    ],
  });
  const ask = async (token?: string) => {
    const c = await connect(s.port);
    c.say({ type: 'hello', protocol: PROTOCOL, token });
    return c;
  };
  const code = async (c: Awaited<ReturnType<typeof ask>>) => {
    await until(() => c.ws.readyState === WebSocket.CLOSED, 'the server hangs up');
    return c.slow.find((m) => m.type === 'error')?.code;
  };
  assert.equal(await code(await ask('fake')), 'bad-token');
  assert.equal(await code(await ask('down')), 'try-later');
  const early = await ask('ali');
  early.ws.close();
  const c = await ask('ali');
  c.say({ type: 'hello', protocol: PROTOCOL, token: 'ali' });
  await until(() => seen.length === 1, 'join');
  assert.ok(c.slow.some((m) => m.type === 'error' && m.code === 'already-in'));
  assert.equal(s.world.bodies.size, 1);
  await s.stop();
  assert.deepEqual(seen, ['a-1 Ali true', 'bye a-1']);
});

test('silent lines are closed and a full city hangs up', async () => {
  const s = await startServer({ ...plain, maxPlayers: 1, maxPerAddress: 2, helloWithin: 300 });
  const a = await connect(s.port);
  a.say({ type: 'hello', protocol: PROTOCOL });
  await until(() => a.slow.some((m) => m.type === 'welcome'), 'welcome');
  const silent = await connect(s.port);
  await until(() => silent.ws.readyState === WebSocket.CLOSED, 'the silent line is closed', 300);
  const late = await connect(s.port);
  late.say({ type: 'hello', protocol: PROTOCOL });
  await until(() => late.ws.readyState === WebSocket.CLOSED, 'hung up');
  assert.ok(late.slow.some((m) => m.type === 'error' && m.code === 'full'));
  assert.equal(a.ws.readyState, WebSocket.OPEN);
  await s.stop();
});

const open = (line: Awaited<ReturnType<typeof connect>>) => line.ws.readyState === WebSocket.OPEN;
const shut = (line: Awaited<ReturnType<typeof connect>>) => line.ws.readyState === WebSocket.CLOSED;
const enter = async (line: Awaited<ReturnType<typeof connect>>) => {
  line.say({ type: 'hello', protocol: PROTOCOL });
  await until(() => line.slow.find((m) => m.type === 'welcome'), 'welcome');
};

const through = (port: number) => (ip: string) => connect(port, { 'x-real-ip': ip });

test('while the door is not crowded nobody is turned away', async () => {
  const s = await startServer({ ...plain, silent: { address: 1, network: 1, all: 100 }, addressHeader: 'x-real-ip' });
  const lines = [];
  for (let i = 0; i < 5; i++) lines.push(await through(s.port)('192.0.2.1'));
  for (const line of lines) await enter(line);
  assert.ok(lines.every(open));
  await s.stop();
});

test('at a crowded door a newcomer waits, rather than a line that may be about to speak is cut', async () => {
  const silent = { address: 2, network: 3, all: 8, grace: 1000 };
  const s = await startServer({ ...plain, silent, addressHeader: 'x-real-ip' });
  const from = through(s.port);
  const player = await from('192.0.2.1');
  await enter(player);
  const [a, b] = [await from('192.0.2.1'), await from('192.0.2.1')];
  const others = [await from('198.51.100.1'), await from('203.0.113.1')];
  await assert.rejects(from('192.0.2.1'), 'the address is at its share');
  const c = await from('192.0.2.2');
  await assert.rejects(from('192.0.2.3'), 'the network is at its share');
  assert.ok([a, b, c, ...others].every(open), 'nobody was cut off');
  await new Promise((done) => setTimeout(done, 1100));
  // by now they are not about to speak: the oldest of the share makes way, and who is in stays
  await enter(await from('192.0.2.1'));
  await until(() => shut(a), 'the oldest of the address');
  await from('192.0.2.1');
  await from('192.0.2.3');
  await until(() => shut(b), 'the oldest of the network');
  assert.ok([player, c, ...others].every(open));
  await s.stop();
});

test('a full door makes room at the most crowded network first', async () => {
  const s = await startServer({ ...plain, silent: { all: 4 }, addressHeader: 'x-real-ip' });
  const from = through(s.port);
  const lone = await from('198.51.100.1');
  const [a, b, c] = [await from('192.0.2.1'), await from('192.0.2.2'), await from('192.0.2.3')];
  const late = await from('203.0.113.1');
  await until(() => shut(a), 'the oldest of the crowded network');
  await enter(late);
  await enter(lone);
  assert.ok([lone, b, c, late].every(open), 'the oldest line of all was left alone');
  await s.stop();
});

test('one address has a limit of players, however its lines arrive', async () => {
  const s = await startServer({ ...plain, maxPerAddress: 2 });
  const lines = [await connect(s.port), await connect(s.port), await connect(s.port)];
  for (const l of lines) l.say({ type: 'hello', protocol: PROTOCOL });
  await until(() => lines.filter(shut).length === 1 && lines.filter((l) => l.slow.length).length === 3, 'one too many');
  assert.equal(lines.filter((l) => l.slow.some((m) => m.type === 'error' && m.code === 'full')).length, 1);
  await assert.rejects(connect(s.port), 'and no further line while both are there');
  lines.find(open)!.ws.close();
  await until(() => s.world.bodies.size === 1, 'left');
  const silent = await connect(s.port);
  await enter(await connect(s.port));
  // what never said hello was never counted, so its leaving frees nothing
  silent.ws.close();
  await until(() => shut(silent), 'the silent line left');
  await assert.rejects(connect(s.port), 'still two');
  await s.stop();
});

test('a flood of steps, messages and chat gets nobody farther', async () => {
  const s = await startServer(plain);
  const c = await connect(s.port);
  c.say({ type: 'hello', protocol: PROTOCOL });
  const { id } = await until(() => c.slow.find((m) => m.type === 'welcome'), 'welcome');
  for (let i = 1; i <= 5000; i++) c.move(i * 2, 0);
  for (let i = 0; i < 200; i++) c.say({ type: 'chat', text: `${i}` });
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(s.world.bodies.get(id)!.x < 120, `moved ${s.world.bodies.get(id)!.x} m`);
  assert.ok(c.slow.filter((m) => m.type === 'chat').length <= 2);
  await s.stop();
});

test('an account is in the city once: the new session waits until the old one is saved', async () => {
  const seen: string[] = [];
  let n = 0;
  let saved = () => {};
  const saving = new Promise<void>((done) => {
    saved = done;
  });
  const s = await startServer({
    ...plain,
    identify: async () => ({ account: 'a-1', guest: false, name: 'Ali', adult: false }),
    features: [
      {
        name: 'wallet',
        join: () => void seen.push(`load ${++n}`),
        async leave() {
          const k = n;
          await saving;
          seen.push(`saved ${k}`);
        },
      },
    ],
  });
  const lines: Awaited<ReturnType<typeof connect>>[] = [];
  for (let i = 0; i < 3; i++) {
    const c = await connect(s.port);
    c.say({ type: 'hello', protocol: PROTOCOL });
    lines.push(c);
    await new Promise((r) => setTimeout(r, 25));
  }
  // The first is saved only now, however slow this computer is: the second must have been sent away while it waited.
  await until(() => lines[1].slow.some((m) => m.type === 'error' && m.code === 'elsewhere'), 'the second gives way');
  assert.deepEqual(seen, ['load 1']);
  saved();
  await until(() => lines[2].slow.some((m) => m.type === 'welcome'), 'the newest session is in');
  assert.deepEqual(seen, ['load 1', 'saved 1', 'load 2']);
  assert.equal(s.world.bodies.size, 1);
  for (const c of lines.slice(0, 2)) {
    await until(() => c.ws.readyState === WebSocket.CLOSED, 'the older ones are hung up');
    assert.ok(c.slow.some((m) => m.type === 'error' && m.code === 'elsewhere'));
  }
  await s.stop();
  assert.deepEqual(seen, ['load 1', 'saved 1', 'load 2', 'saved 2']);
});

test('a feature that never answers holds neither the player nor the shutdown', async () => {
  const seen: string[] = [];
  const never = () => new Promise<void>(() => {});
  const s = await startServer({
    ...plain,
    hookWithin: 60,
    features: [
      { name: 'stuck', join: never, leave: never, stop: never },
      {
        name: 'fine',
        join: () => void seen.push('join'),
        leave: () => void seen.push('leave'),
        stop: () => void seen.push('stop'),
      },
    ],
  });
  const c = await connect(s.port);
  c.say({ type: 'hello', protocol: PROTOCOL });
  await until(() => seen.includes('join'), 'join of the healthy feature');
  const t = performance.now();
  await s.stop();
  assert.ok(performance.now() - t < 1000);
  assert.deepEqual(seen, ['join', 'leave', 'stop']);
});

test('those who come to one place are told places apart, and are put there', async () => {
  const road = { drive: true, bridge: false, tunnel: false, kind: 'primary', lanes: [1, 1], width: 8 } as const;
  const s = await startServer({
    ...plain,
    spawn: [0, 0.7, 2, Math.PI / 2],
    place: startPlaces([{ ...road, lanes: [1, 1], line: [-200, 0, 200, 0] }]),
  });
  const places: [number, number, number, number][] = [];
  for (let i = 0; i < 4; i++) {
    const c = await connect(s.port);
    c.say({ type: 'hello', protocol: PROTOCOL });
    const w = await until(() => c.slow.find((m) => m.type === 'welcome'), 'welcome');
    places.push(w.spawn);
    const me = await until(() => c.snapshot(), 'a snapshot');
    assert.ok(Math.hypot(me.me.x - w.spawn[0], me.me.z - w.spawn[2]) < 0.1, 'stands where it was told');
  }
  assert.deepEqual(places[0], [0, 0.7, 2, Math.PI / 2], 'the first gets the place itself');
  for (const [i, a] of places.entries())
    for (const b of places.slice(i + 1)) assert.ok(Math.hypot(a[0] - b[0], a[2] - b[2]) >= 8, `${a} and ${b}`);
  await s.stop();
});

test('the place a visit opened at reaches the features, and a name nobody knows shuts no door', async () => {
  const asked: unknown[] = [];
  const s = await startServer({
    ...plain,
    features: [
      {
        name: 'start',
        async spawn(_, scene) {
          asked.push(scene);
          return scene && [640, 1, -4260, 0];
        },
      },
    ],
  });
  const at: number[] = [];
  for (const scene of ['tower', 'moon', undefined]) {
    const c = await connect(s.port);
    c.say({ type: 'hello', protocol: PROTOCOL, scene: scene as 'tower' });
    at.push((await until(() => c.slow.find((m) => m.type === 'welcome'), `welcome of ${scene}`)).spawn[0]);
    c.ws.close();
  }
  assert.deepEqual(asked, ['tower', undefined, undefined]);
  assert.deepEqual(at, [640, 0, 0]);
  await s.stop();
});

test('a colour a feature does not allow is refused, also when the check itself fails', async () => {
  // what is owned is known only when the join has loaded it
  let loaded = false;
  const s = await startServer({
    ...plain,
    features: [
      {
        name: 'shop',
        join: async () => {
          await new Promise((r) => setTimeout(r, 100));
          loaded = true;
        },
        mayPaint: (_, paint) => {
          if (paint === 3) throw new Error('a mistake of one team');
          return loaded && paint === 1;
        },
      },
    ],
  });
  const c = await connect(s.port);
  c.say({ type: 'hello', protocol: PROTOCOL });
  const { id } = await until(() => c.slow.find((m) => m.type === 'welcome'), 'welcome');
  const refused = () => c.slow.filter((m) => m.type === 'error' && m.code === 'no-such-paint').length;
  c.say({ type: 'car', model: 'car-nexia2', paint: 1 });
  await until(() => s.world.bodies.get(id)!.look.paint === 1, 'asked for at once, given after the join');
  c.say({ type: 'car', model: 'car-cobalt' });
  await until(() => s.world.bodies.get(id)!.look.model === 'car-cobalt', 'back');
  for (const paint of [2, 3]) c.say({ type: 'car', model: 'car-damas', paint });
  await until(() => refused() === 2, 'both refused');
  assert.equal(s.world.bodies.get(id)!.look.model, 'car-cobalt');
  c.say({ type: 'car', model: 'car-damas', paint: 1 });
  await until(() => s.world.bodies.get(id)!.look.paint === 1, 'allowed');
  c.say({ type: 'car', model: 'car-cobalt' });
  await until(() => s.world.bodies.get(id)!.look.model === 'car-cobalt', 'no colour named needs no leave');
  await s.stop();
});

test('who has not said their age neither chats, is chatted to, nor asks for a friend', async () => {
  const s = await startServer({
    ...plain,
    identify: async (token) => ({
      account: token!,
      guest: false,
      name: '',
      adult: false,
      undeclared: token === 'mute',
    }),
    features: [{ name: 'f', message: () => true }],
  });
  const enter = async (token: string) => {
    const c = await connect(s.port);
    c.say({ type: 'hello', protocol: PROTOCOL, token });
    await until(() => c.slow.find((m) => m.type === 'welcome'), 'welcome');
    return c;
  };
  const [said, other, mute] = [await enter('said'), await enter('other'), await enter('mute')];
  const heard = (c: typeof said) => c.slow.flatMap((m) => (m.type === 'chat' ? [m.text] : []));
  const refused = () => mute.slow.filter((m) => m.type === 'error' && m.code === 'say-age-first').length;
  await new Promise((r) => setTimeout(r, 300));
  mute.say({ type: 'chat', text: 'hello' });
  mute.say({ type: 'play', cmd: { type: 'social', do: 'friend' } });
  await until(() => refused() === 2, 'both refused');
  mute.say({ type: 'play', cmd: { type: 'social', do: 'unfriend', id: 1 } });
  said.say({ type: 'chat', text: 'from one who said' });
  await until(() => heard(other).includes('from one who said'), 'others hear');
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual([heard(mute), heard(said), refused()], [[], ['from one who said'], 2]);
  await s.stop();
});

test('adults and those under 18 do not hear each other, and an age said anew counts at the next visit', async () => {
  const grown = new Set(['ota']);
  const s = await startServer({
    ...plain,
    identify: async (token) => ({ account: token!, guest: false, name: token!, adult: grown.has(token!) }),
  });
  const enter = async (token: string) => {
    const c = await connect(s.port);
    c.say({ type: 'hello', protocol: PROTOCOL, token });
    await until(() => c.slow.find((m) => m.type === 'welcome'), 'welcome');
    const heard = () => c.slow.flatMap((m) => (m.type === 'chat' ? [m.text] : []));
    return { ...c, heard };
  };
  const [adult, child, friend] = [await enter('ota'), await enter('bola'), await enter('doʻst')];
  await new Promise((r) => setTimeout(r, 300));
  adult.say({ type: 'chat', text: 'from the adult' });
  child.say({ type: 'chat', text: 'from the child' });
  await until(() => friend.heard().includes('from the child'), 'the young hear each other');
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(
    [adult.heard(), child.heard()],
    [['from the adult'], ['from the child']],
    'nothing crosses, either way',
  );
  assert.ok(![adult, child].some((c) => c.slow.some((m) => m.type === 'error')), 'and nobody is told why');
  child.say({ type: 'chat', text: 'at once again' });
  await until(() => child.slow.some((m) => m.type === 'error' && m.code === 'chat-too-fast'), 'too fast');

  friend.ws.close();
  await until(() => s.world.bodies.size === 2, 'left');
  grown.add('doʻst');
  const again = await enter('doʻst');
  await new Promise((r) => setTimeout(r, 1900));
  adult.say({ type: 'chat', text: 'to a grown one' });
  child.say({ type: 'chat', text: 'still a child' });
  await until(() => again.heard().includes('to a grown one'), 'heard by the adults now');
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(again.heard(), ['to a grown one']);
  await s.stop();
});

const named = async (token: string | undefined) => ({
  account: token!,
  guest: false,
  name: token!,
  code: `code-${token}`,
  adult: true,
});

async function arrive(port: number, token: string) {
  const c = await connect(port);
  c.say({ type: 'hello', protocol: PROTOCOL, token });
  const { id } = await until(() => c.slow.find((m) => m.type === 'welcome'), 'welcome');
  const lines = () => c.slow.flatMap((m) => (m.type === 'chat' ? [m] : []));
  return { ...c, id, lines };
}

test('a line comes with who says it, also between two who are on a bus and are not drawn', async () => {
  const s = await startServer({ ...plain, identify: named });
  const place = { x: 0, y: 0, z: 0, yaw: 0 };
  const board = ({ id }: { id: number }) => (s.world.bodies.get(id)!.held = { off: place, stop: place });
  // the speaker boards before the other comes, so no tick can have drawn either for the hearer
  const a = await arrive(s.port, 'a');
  board(a);
  const b = await arrive(s.port, 'b');
  board(b);
  // who is near is as of the last tick
  await new Promise((r) => setTimeout(r, 200));
  const before = b.slow.length;
  a.say({ type: 'chat', text: 'on the bus' });
  const line = await until(() => b.lines()[0], 'heard on the bus');
  assert.deepEqual([line.from, line.name, line.code], [a.id, 'a', 'code-a']);
  // one's own line has nothing to report or block by
  assert.deepEqual([a.lines()[0]!.name, a.lines()[0]!.code], ['a', undefined]);
  // and who was never drawn has been told who speaks, before the line
  const since = b.slow.slice(before);
  const told = since.findIndex((m) => m.type === 'seen' && m.list.some((l) => l.id === a.id && l.code === 'code-a'));
  assert.ok(told >= 0 && told < since.indexOf(line));
  await s.stop();
});

test('a newcomer waits two seconds before their first line', async () => {
  const s = await startServer({ ...plain, chatAfter: undefined, identify: named });
  const listener = await arrive(s.port, 'listener');
  const newcomer = await arrive(s.port, 'newcomer');
  newcomer.say({ type: 'chat', text: 'at once' });
  await until(() => newcomer.slow.some((m) => m.type === 'error' && m.code === 'chat-too-fast'), 'refused', 1500);
  await new Promise((r) => setTimeout(r, 2100));
  newcomer.say({ type: 'chat', text: 'later' });
  await until(() => listener.lines().length, 'heard');
  assert.deepEqual(
    listener.lines().map((l) => l.text),
    ['later'],
  );
  await s.stop();
});
