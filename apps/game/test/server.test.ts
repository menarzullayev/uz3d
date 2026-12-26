import assert from 'node:assert/strict';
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
import { startServer } from '../src/server.ts';

let server: Awaited<ReturnType<typeof startServer>>;
before(async () => {
  server = await startServer({
    ...{ host: '127.0.0.1', port: 0, maxPlayers: 3, city: 'test', spawn: [10, 0.6, -20] },
    anonymous: true,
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
