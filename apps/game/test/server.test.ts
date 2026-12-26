import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import {
  PROTOCOL,
  readSlow,
  readSnapshot,
  type SlowFromServer,
  type Snapshot,
  slowFromServer,
  writeInput,
  writeSlow,
} from '@uz3d/core';
import { findFeatures, type GameCtx, type GameFeature } from '../src/feature.ts';
import { startServer } from '../src/server.ts';

let server: Awaited<ReturnType<typeof startServer>>;
let game: GameCtx;
const log: string[] = [];
let broken = false;
const jobs: GameFeature = {
  name: 'jobs',
  after: ['clockwork'],
  start: (ctx) => {
    game = ctx;
    log.push('start jobs');
  },
  join: (p) => log.push(`join ${p.body.id} ${p.account.startsWith('guest:')}`),
  leave: (p) => log.push(`leave ${p.body.id}`),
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
    host: '127.0.0.1',
    port: 0,
    maxPlayers: 3,
    city: 'test',
    spawn: [10, 0.6, -20, 1],
    features: [jobs, clockwork],
  });
});
after(() => server.stop());

async function connect() {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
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
    move: (x: number, z: number) =>
      ws.send(writeInput({ seq: ++seq, gas: 1, steer: 0, flags: 1, x, y: 0.6, z, yaw: 0 })),
  };
}
async function until<T>(f: () => T | undefined | false, what: string): Promise<T> {
  for (let i = 0; i < 200; i++) {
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

test('strangers and garbage do not get in', async () => {
  const c = await connect();
  c.say({ type: 'chat', text: 'x' });
  await until(() => c.slow.some((m) => m.type === 'error' && m.code === 'hello-first'), 'hello first');
  c.say({ type: 'hello', protocol: 999 });
  await until(() => c.slow.some((m) => m.type === 'error' && m.code === 'old-client'), 'old client');
  c.ws.send(new Uint8Array([9, 9, 9]));
  await until(() => c.slow.some((m) => m.type === 'error' && m.code === 'bad-message'), 'bad message');
  c.move(0, 0);
  assert.equal(server.world.bodies.size, 0);
  c.ws.close();
  const health = (await (await fetch(`http://127.0.0.1:${server.port}/health`)).json()) as { ok: boolean };
  assert.equal(health.ok, true);
});

test('features hear joins, messages and leaving; a broken one does not stop the city', async () => {
  assert.deepEqual(log.slice(0, 2), ['start clockwork', 'start jobs']);
  const a = await join();
  assert.ok(log.includes(`join ${a.id} true`));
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
