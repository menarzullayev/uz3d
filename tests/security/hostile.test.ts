// What a stranger can send the game server: broken, made up, far too big, far too often. The real server with all its
// features must stay up, count no failure, move nobody by magic, pay nobody and go on serving an honest player.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, test } from 'node:test';
import {
  Msg,
  PROTOCOL,
  readSlow,
  readSnapshot,
  type SlowFromServer,
  type Snapshot,
  slowFromServer,
  writeInput,
  writeSlow,
} from '../../packages/core/src/protocol.ts';
import { writeSample } from '../smoke/sample.ts';

const assets = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-hostile-'));
let server: ReturnType<typeof spawn>;
let port = 0;
let complaints = '';

before(async () => {
  await writeSample(assets);
  server = spawn(process.execPath, [path.join(import.meta.dirname, '../../apps/game/src/main.ts')], {
    env: {
      ...process.env,
      UZ3D_ASSETS: assets,
      GAME_CITY: 'prototype',
      GAME_ROADS: '',
      GAME_HOST: '127.0.0.1',
      GAME_PORT: '0',
      GAME_ADDRESS_HEADER: 'x-test-address',
      GAME_ADULTS_ONLY: '0',
      TICKET_PUBLIC_KEY: '',
      DATABASE_URL: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr!.on('data', (d) => (complaints += d));
  port = await new Promise<number>((ok, no) => {
    server.once('exit', (code) => no(new Error(`the game server ended with ${code}: ${complaints}`)));
    createInterface(server.stdout!).on('line', (line) => {
      const found = /on port (\d+)/.exec(line);
      if (found) ok(Number(found[1]));
    });
  });
});
after(() => {
  server.kill();
  fs.rmSync(assets, { recursive: true, force: true });
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(f: () => T | undefined | false, what: string): Promise<T> {
  for (const end = Date.now() + 10_000; Date.now() < end; await sleep(10)) {
    const v = f();
    if (v) return v;
    assert.equal(server.exitCode, null, `the server died while waiting for ${what}: ${complaints}`);
  }
  throw new Error(`waited too long: ${what}`);
}

let lines = 0;
/** One connection, from an address of its own. */
async function connect() {
  const address = `10.9.${++lines >> 8}.${lines & 255}`;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
    headers: { 'x-test-address': address },
  } as unknown as string[]);
  ws.binaryType = 'arraybuffer';
  const line = { ws, slow: [] as SlowFromServer[], snapshot: undefined as Snapshot | undefined, closed: false };
  ws.addEventListener('message', (e) => {
    const s = readSnapshot(e.data);
    if (s) line.snapshot = s;
    const m = readSlow(slowFromServer, e.data, 1e6);
    if (m) line.slow.push(m);
  });
  ws.onclose = () => (line.closed = true);
  await new Promise((ok, no) => {
    ws.onopen = ok;
    ws.onerror = no;
  });
  return line;
}
type Line = Awaited<ReturnType<typeof connect>>;
const send = (line: Line, m: unknown) => line.ws.send(writeSlow(m as never));

/** A line that has come into the city and heard what it owns. */
async function join() {
  const line = await connect();
  send(line, { type: 'hello', protocol: PROTOCOL });
  await until(() => line.slow.some((m) => m.type === 'play' && m.events.some((e) => e.type === 'me')), 'joining');
  return line;
}
/** The pong comes back only after everything sent before it has been handled. */
async function handled(line: Line, at: number) {
  send(line, { type: 'ping', at });
  await until(() => line.slow.some((m) => m.type === 'pong' && m.at === at), 'pong');
}
const events = (line: Line) => line.slow.flatMap((m) => (m.type === 'play' ? m.events : []));

const HOSTILE: unknown[] = [
  null,
  true,
  -1,
  0,
  1.5,
  1e308,
  -(2 ** 53),
  2 ** 53,
  '',
  'x'.repeat(5000),
  '__proto__',
  'constructor',
  'toString',
  'car-constructor',
  'bus-__proto__',
  '\u0000',
  '\ud800',
  [],
  {},
  [[[[]]]],
];
const VALID = [
  { type: 'hello', protocol: PROTOCOL, token: 't' },
  { type: 'chat', text: 'salom' },
  { type: 'ping', at: 1 },
  { type: 'car', model: 'car-cobalt', paint: 1 },
  { type: 'play', cmd: { type: 'me' } },
  { type: 'play', cmd: { type: 'social', do: 'friend' } },
  { type: 'play', cmd: { type: 'social', do: 'gift', id: 1, amount: 1000 } },
  { type: 'play', cmd: { type: 'social', do: 'unfriend', id: 1 } },
  { type: 'play', cmd: { type: 'job', kind: 'taxi', do: 'accept' } },
  { type: 'play', cmd: { type: 'photo' } },
  { type: 'play', cmd: { type: 'travel', code: 'amir-temur' } },
  { type: 'play', cmd: { type: 'property', do: 'look' } },
  { type: 'play', cmd: { type: 'property', do: 'buy', building: 'p:1:1' } },
  { type: 'play', cmd: { type: 'property', do: 'sell', building: 'p:1:1' } },
  { type: 'play', cmd: { type: 'property', do: 'collect' } },
  { type: 'play', cmd: { type: 'business', do: 'supply', building: 'p:1:1', hours: 1 } },
  { type: 'play', cmd: { type: 'business', do: 'hire', building: 'p:1:1' } },
  { type: 'play', cmd: { type: 'business', do: 'open', building: 'p:1:1', kind: 'cafe' } },
];

/** Every valid message with every one of its fields replaced by every hostile value, and left out. */
function* broken(message: Record<string, unknown>): Generator<Record<string, unknown>> {
  for (const [key, value] of Object.entries(message)) {
    const { [key]: _, ...without } = message;
    yield without;
    for (const bad of HOSTILE) yield { ...message, [key]: bad };
    if (value && typeof value === 'object')
      for (const inner of broken(value as Record<string, unknown>)) yield { ...message, [key]: inner };
  }
}

test('thousands of made up messages: each is answered or ignored, and nothing is given away', async () => {
  const all = VALID.flatMap((m) => [...broken(m)]);
  // A line may say ten things a second, a chat line counting five: hello, at most eight, and the ping.
  const batches: Record<string, unknown>[][] = [[]];
  let cost = 0;
  for (const m of all) {
    const c = m.type === 'chat' ? 5 : 1;
    if (cost + c > 8) {
      batches.push([]);
      cost = 0;
    }
    batches.at(-1)!.push(m);
    cost += c;
  }
  let start = Number.NaN;
  for (let i = 0; i < batches.length; i += 40) {
    await Promise.all(
      batches.slice(i, i + 40).map(async (batch) => {
        const line = await join();
        const first = events(line).find((e) => e.type === 'me')!;
        if (Number.isNaN(start)) start = first.balance;
        for (const m of batch) send(line, m);
        await handled(line, 7);
        for (const e of events(line)) {
          if (e.type === 'money') assert.ok(e.delta < 0, `paid ${e.delta} after ${JSON.stringify(batch)}`);
          if (e.type === 'me') assert.ok(e.balance <= start, `balance ${e.balance} after ${JSON.stringify(batch)}`);
        }
        line.ws.close();
      }),
    );
  }
  assert.ok(all.length > 800, `only ${all.length} messages were made`);
});

// Without this a server that drops every command of the game would pass everything above.
test('commands reach the game: one that asks for what is not there is refused aloud', async () => {
  const line = await join();
  const asks = [
    [{ type: 'job', kind: 'taxi', do: 'accept' }, 'no-offer'],
    [{ type: 'property', do: 'buy', building: 'p:1:1' }, 'no-building'],
    [{ type: 'business', do: 'hire', building: 'p:1:1' }, 'not-yours'],
  ] as const;
  for (const [cmd] of asks) send(line, { type: 'play', cmd });
  await handled(line, 2);
  assert.deepEqual(
    events(line).flatMap((e) => (e.type === 'refused' ? [e.code] : [])),
    asks.map(([, why]) => why),
  );
  line.ws.close();
});

// Every one is answered at once, to the sender: what the others are told a tick later depends on who is still there.
test('a car that does not exist is refused to the one who asks for it', async () => {
  const models = [
    ...HOSTILE.filter((v): v is string => typeof v === 'string'),
    'car-',
    'bus-toString',
    'car-hasOwnProperty',
    'tank-cobalt',
  ];
  for (let i = 0; i < models.length; i += 8) {
    const line = await join();
    const batch = models.slice(i, i + 8);
    for (const model of batch) send(line, { type: 'car', model });
    await handled(line, 3);
    const refused = line.slow.filter((m) => m.type === 'error' && ['no-such-car', 'bad-message'].includes(m.code));
    assert.equal(refused.length, batch.length, `one of these was taken: ${batch.join(' | ').slice(0, 300)}`);
    line.ws.close();
  }
});

test('raw bytes, odd frames and oversized ones', async () => {
  const slow = (text: string | Uint8Array) =>
    Buffer.concat([Buffer.from([Msg.Slow]), typeof text === 'string' ? Buffer.from(text) : text]);
  const frames: (Uint8Array<ArrayBuffer> | string)[] = [
    new Uint8Array(0),
    ...[1, 2, 21, 22, 23, 100, 16 * 1024].map((n) => randomBytes(n)),
    ...['', '{', 'null', '[]', '"x"', '1', '{"type":"play","cmd":{"__proto__":{"type":"me"}}}'].map(slow),
    slow('['.repeat(8000) + ']'.repeat(8000)),
    slow(`{"a":${'['.repeat(7000)}`),
    slow(new Uint8Array([0xff, 0xfe, 0xfd])),
    'a text frame',
    '{"type":"hello","protocol":1}',
  ];
  // before the hello and after it
  for (const coming of [connect, join]) {
    for (let i = 0; i < frames.length; i += 8) {
      const line = await coming();
      for (const f of frames.slice(i, i + 8)) line.ws.send(f);
      await sleep(30);
      line.ws.close();
    }
  }
  const big = await join();
  big.ws.send(slow('x'.repeat(100_000)));
  await until(() => big.closed, 'the oversized line to be hung up');
});

test('a claimed jump across the city, straight up or off the map moves nobody', async () => {
  const line = await join();
  const me = (await until(() => line.snapshot, 'a snapshot')).me;
  const claims = [
    { x: me.x + 1000, z: me.z, y: me.y },
    { x: me.x, z: me.z - 1000, y: me.y },
    { x: me.x, z: me.z, y: 300 },
    { x: 21_000_000, z: 21_000_000, y: me.y },
    { x: -21_000_000, z: me.z, y: -300 },
  ];
  claims.forEach((c, i) => line.ws.send(writeInput({ seq: i + 1, gas: 1, steer: 0, flags: 0, yaw: 0, ...c })));
  await until(() => line.snapshot!.ack === claims.length, 'the claims to be read');
  const now = line.snapshot!.me;
  assert.ok(Math.hypot(now.x - me.x, now.z - me.z) < 1, `moved to ${now.x}, ${now.z}`);
  assert.ok(Math.abs(now.y - me.y) < 1, `moved up to ${now.y}`);
  line.ws.close();
});

test('a flood is dropped, and an honest player is served as before', async () => {
  const flood = await join();
  for (let i = 0; i < 5000; i++) send(flood, { type: 'ping', at: i });
  const honest = await join();
  await handled(honest, 1);
  const heard = flood.slow.filter((m) => m.type === 'pong').length;
  assert.ok(heard < 40, `${heard} of 5000 pings were answered`);
  // a newcomer's chat is taken after two seconds
  await new Promise((r) => setTimeout(r, 2100));
  send(honest, { type: 'chat', text: 'salom' });
  await until(() => honest.slow.some((m) => m.type === 'chat'), 'its own chat line');
  const health = (await (await fetch(`http://127.0.0.1:${port}/health`)).json()) as { ok: boolean; failures: number };
  assert.deepEqual({ ok: health.ok, failures: health.failures }, { ok: true, failures: 0 }, complaints);
  assert.equal(server.exitCode, null, complaints);
  flood.ws.close();
  honest.ws.close();
});
