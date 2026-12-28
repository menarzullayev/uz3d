import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  Flag,
  Gesture,
  gestureOf,
  MAX_SEEN,
  RACE_PLACES,
  readInput,
  readSlow,
  readSnapshot,
  type Seen,
  type SlowFromServer,
  slowFromClient,
  slowFromServer,
  snapshotBytes,
  writeInput,
  writeSlow,
  writeSnapshot,
} from '../src/index.ts';

const close = (a: number, b: number, e: number, m: string) => assert.ok(Math.abs(a - b) <= e, `${m}: ${a} / ${b}`);

test('the weather is told in shares, and nothing past them', () => {
  const m = { type: 'weather', cloud: 0.9, rain: 0.6, snow: 0, fog: 0.1, dust: 0, wind: 0.5, over: 300 } as const;
  assert.deepEqual(readSlow(slowFromServer, writeSlow(m)), m);
  for (const bad of [{ rain: 1.1 }, { wind: -0.1 }, { over: 3601 }])
    assert.equal(readSlow(slowFromServer, writeSlow({ ...m, ...bad })), undefined);
});

test('input survives the trip across the whole city', () => {
  for (const m of [
    { seq: 4294967295, gas: 1, steer: -1, flags: 255, x: 21000.12, y: -42.5, z: -20999.99, yaw: -3.1 },
    { seq: 0, gas: 0, steer: 0.5, flags: 0, x: -0.01, y: 0, z: 0, yaw: 3.1 },
  ]) {
    const r = readInput(writeInput(m))!;
    assert.equal(r.seq, m.seq);
    assert.equal(r.flags, m.flags);
    for (const k of ['x', 'y', 'z'] as const) close(r[k], m[k], 0.0051, k);
    close(r.gas, m.gas, 0.005, 'gas');
    close(r.steer, m.steer, 0.005, 'steer');
    close(r.yaw, m.yaw, 0.0001, 'yaw');
  }
});

test('broken or foreign input is refused', () => {
  const ok = writeInput({ seq: 1, gas: 0, steer: 0, flags: 0, x: 0, y: 0, z: 0, yaw: 0 });
  assert.equal(readInput(ok.slice(0, 21)), undefined);
  assert.equal(readInput(new ArrayBuffer(22)), undefined);
  const other = ok.slice(0);
  new DataView(other).setUint16(20, 99, true);
  assert.equal(readInput(other), undefined);
});

test('snapshot keeps neighbours exact to a centimetre and drops the far ones', () => {
  const me: Seen = { id: 7, x: 18000.5, y: 3.2, z: -9000.25, yaw: 1, speed: 33.5, flags: 1 };
  const near: Seen = { id: 65535, x: 18319.99, y: -10, z: -9300, yaw: -2, speed: -4, flags: 128 };
  const far: Seen = { ...near, id: 1, x: 18400 };
  const buf = new DataView(new ArrayBuffer(snapshotBytes(MAX_SEEN)));
  const n = writeSnapshot(buf, { time: 2 ** 32 + 5, ack: 9, me, others: [far, near] });
  const s = readSnapshot(buf.buffer.slice(0, n) as ArrayBuffer)!;
  assert.equal(n, snapshotBytes(1));
  assert.equal(s.time, 5);
  assert.equal(s.others.length, 1);
  assert.equal(s.others[0].id, 65535);
  for (const k of ['x', 'y', 'z'] as const) close(s.others[0][k], near[k], 0.0051, k);
  assert.equal(s.others[0].speed, -4);
  assert.equal(s.me.speed, 33.5);
  assert.equal(readSnapshot(buf.buffer.slice(0, n - 1) as ArrayBuffer), undefined);
  const crowd = Array.from({ length: 80 }, (_, i) => ({ ...near, id: i }));
  assert.equal(writeSnapshot(buf, { time: 0, ack: 0, me, others: crowd }), snapshotBytes(MAX_SEEN));
});

test('slow messages are validated, not trusted', () => {
  assert.deepEqual(readSlow(slowFromClient, writeSlow({ type: 'chat', text: 'Salom, Toşkent!' })), {
    type: 'chat',
    text: 'Salom, Toşkent!',
  });
  assert.equal(readSlow(slowFromClient, writeSlow({ type: 'chat', text: '   ' })), undefined);
  assert.deepEqual(readSlow(slowFromClient, writeSlow({ type: 'ride', bus: null })), { type: 'ride', bus: null });
  // A bus is named by the number it has in snapshots: whole and in range.
  for (const bus of [1.5, -1, 70_000, '7'])
    assert.equal(readSlow(slowFromClient, writeSlow({ type: 'ride', bus: bus as number })), undefined);
  assert.equal(readSlow(slowFromClient, writeSlow({ type: 'chat', text: 'a'.repeat(301) })), undefined);
  assert.equal(readSlow(slowFromClient, new Uint8Array([3, 0xff, 0xfe]).buffer), undefined);
  assert.equal(readSlow(slowFromClient, new Uint8Array([3, 123]).buffer), undefined);
  assert.equal(readSlow(slowFromClient, new ArrayBuffer(20000)), undefined);
  assert.equal(readSlow(slowFromClient, writeSlow({ type: 'gone', ids: [1] })), undefined);
});

test('a gesture is read only from people on foot, and never as a lamp of a car', () => {
  assert.equal(gestureOf(Flag.OnFoot | Flag.Air | Gesture.Dance), Gesture.Dance);
  assert.equal(gestureOf(Flag.OnFoot | Flag.Talking), Gesture.None);
  assert.equal(gestureOf(Flag.Lights | Flag.Brake), Gesture.None, 'a car with its lamps on does not dance');
  for (const g of Object.values(Gesture)) assert.ok(g < Flag.OnFoot);
});

test('a welcome may tell the plate and the version of the city, and need not', () => {
  const spawn: [number, number, number, number] = [0, 0, 0, 0];
  const plain = { type: 'welcome' as const, id: 1, city: 'whole', spawn };
  for (const m of [plain, { ...plain, plate: '01 A 123 BC', tiles: 'tas-261225-10' }])
    assert.deepEqual(readSlow(slowFromServer, writeSlow(m)), m);
  assert.equal(readSlow(slowFromServer, writeSlow({ ...plain, tiles: 'x'.repeat(41) })), undefined);
});

test('a race: the words both ways, and no list longer than the grid', () => {
  const join = { type: 'race', do: 'join', track: 'ring' } as const;
  assert.deepEqual(readSlow(slowFromClient, writeSlow(join)), join);
  assert.ok(readSlow(slowFromClient, writeSlow({ type: 'race', do: 'leave' })));
  const ids = Array.from({ length: RACE_PLACES }, (_, i) => i);
  const open = { type: 'race', track: 'ring', state: 'open', startAt: 1, ids } as const;
  const grid = { type: 'race', track: 'ring', state: 'grid', startAt: 1, slot: 31, x: 1, y: 2, z: 3, yaw: 4 } as const;
  const news: SlowFromServer[] = [
    open,
    grid,
    { type: 'race', track: 'ring', state: 'run', lap: 1, gate: 0, order: ids },
    { type: 'race', track: 'ring', state: 'done', ms: 61_000, place: 1, best: 'week' },
    { type: 'race', track: 'ring', state: 'results', list: [{ id: 1, ms: null }] },
    { type: 'race', track: 'ring', state: 'out', why: 'early' },
  ];
  for (const m of news) assert.deepEqual(readSlow(slowFromServer, writeSlow(m)), m);
  for (const bad of [
    { ...open, ids: [...ids, 99] },
    { ...open, track: 'x'.repeat(41) },
    { ...grid, slot: RACE_PLACES },
  ])
    assert.equal(readSlow(slowFromServer, writeSlow(bad)), undefined);
  assert.equal(readSlow(slowFromClient, writeSlow({ ...join, track: 'x'.repeat(41) })), undefined);
});
