/**
 * Messages between the client and the game server.
 * Fast messages are binary (little endian). Slow ones (chat, missions, shop) are JSON behind the type byte `Slow`.
 * A snapshot gives neighbours in centimetres relative to the receiver, so one neighbour costs 12 bytes:
 * 60 neighbours at 15 Hz is 11 KB/s per player.
 */
import { z } from 'zod';
import { PLACE_NAMES } from './places.ts';
import { playCommand, playEvent } from './rules/messages.ts';

export const PROTOCOL = 1;
export const TICK = 15;
/** Neighbours farther than this are not sent. Must stay below 327 m: offsets are 16-bit centimetres. */
export const SIGHT = 320;
export const MAX_SEEN = 60;

export const Msg = { Input: 1, Snapshot: 2, Slow: 3 } as const;

/** Flags of an entity in a snapshot. */
export const Flag = { Brake: 1, Horn: 2, Lights: 4, Left: 8, Right: 16, OnFoot: 32, Air: 64, Talking: 128 } as const;
/**
 * On foot the five lower bits, which belong to the car otherwise, hold one gesture: read them with `gestureOf`, never as
 * `Flag.Brake` to `Flag.Right`. Up to 31.
 */
export const Gesture = { None: 0, Wave: 1, Bow: 2, Sit: 3, Dance: 4 } as const;
export const gestureOf = (flags: number) => (flags & Flag.OnFoot ? flags & 31 : Gesture.None);

export interface InputMsg {
  seq: number;
  /** -1..1 */
  gas: number;
  steer: number;
  flags: number;
  /** Where the client believes it is. The server checks it and never trusts it. */
  x: number;
  y: number;
  z: number;
  yaw: number;
}
export interface Seen {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** m/s, 0.5 steps, up to 63.5 (228 km/h) in either direction. */
  speed: number;
  flags: number;
}
export interface Snapshot {
  /** Server time in ms, wraps every 49 days. */
  time: number;
  /** Last input the server has applied. */
  ack: number;
  me: Seen;
  others: Seen[];
}

const TURN = 65536 / (2 * Math.PI);
const clamp = (v: number, l: number, h: number) => Math.min(h, Math.max(l, v));
const packYaw = (a: number) => Math.round(a * TURN) & 0xffff;
const unpackYaw = (v: number) => {
  const a = v / TURN;
  return a > Math.PI ? a - 2 * Math.PI : a;
};

export const INPUT_BYTES = 22;
export function writeInput(m: InputMsg): ArrayBuffer {
  const d = new DataView(new ArrayBuffer(INPUT_BYTES));
  d.setUint8(0, Msg.Input);
  d.setUint32(1, m.seq, true);
  d.setInt8(5, Math.round(clamp(m.gas, -1, 1) * 127));
  d.setInt8(6, Math.round(clamp(m.steer, -1, 1) * 127));
  d.setUint8(7, m.flags);
  d.setInt32(8, Math.round(m.x * 100), true);
  d.setInt32(12, Math.round(m.z * 100), true);
  d.setInt32(16, (Math.round(clamp(m.y, -300, 300) * 100) << 16) | packYaw(m.yaw), true);
  d.setUint16(20, PROTOCOL, true);
  return d.buffer as ArrayBuffer;
}
/** Returns undefined for anything malformed: the sender is untrusted. */
export function readInput(b: ArrayBuffer): InputMsg | undefined {
  if (b.byteLength !== INPUT_BYTES) return undefined;
  const d = new DataView(b);
  if (d.getUint8(0) !== Msg.Input || d.getUint16(20, true) !== PROTOCOL) return undefined;
  const yy = d.getInt32(16, true);
  return {
    seq: d.getUint32(1, true),
    gas: Math.max(-1, d.getInt8(5) / 127),
    steer: Math.max(-1, d.getInt8(6) / 127),
    flags: d.getUint8(7),
    x: d.getInt32(8, true) / 100,
    z: d.getInt32(12, true) / 100,
    y: (yy >> 16) / 100,
    yaw: unpackYaw(yy & 0xffff),
  };
}

const HEAD = 28;
const EACH = 12;
export const snapshotBytes = (n: number) => HEAD + n * EACH;
/** Writes into `out` and returns the used length, so the server reuses one buffer. Neighbours out of range are skipped. */
export function writeSnapshot(out: DataView, s: Snapshot): number {
  const mx = Math.round(s.me.x * 100);
  const mz = Math.round(s.me.z * 100);
  out.setUint8(0, Msg.Snapshot);
  out.setUint8(1, PROTOCOL);
  out.setUint32(2, s.time >>> 0, true);
  out.setUint32(6, s.ack, true);
  out.setInt32(10, mx, true);
  out.setInt32(14, mz, true);
  out.setInt16(18, Math.round(clamp(s.me.y, -300, 300) * 100), true);
  out.setUint16(20, packYaw(s.me.yaw), true);
  out.setInt8(22, Math.round(clamp(s.me.speed * 2, -127, 127)));
  out.setUint8(23, s.me.flags);
  out.setUint16(24, s.me.id, true);
  let n = 0;
  for (const e of s.others) {
    const dx = Math.round(e.x * 100) - mx;
    const dz = Math.round(e.z * 100) - mz;
    if (n === MAX_SEEN || Math.abs(dx) > 32767 || Math.abs(dz) > 32767) continue;
    const o = HEAD + n++ * EACH;
    out.setUint16(o, e.id, true);
    out.setInt16(o + 2, dx, true);
    out.setInt16(o + 4, dz, true);
    out.setInt16(o + 6, Math.round(clamp(e.y, -300, 300) * 100), true);
    out.setUint16(o + 8, packYaw(e.yaw), true);
    out.setInt8(o + 10, Math.round(clamp(e.speed * 2, -127, 127)));
    out.setUint8(o + 11, e.flags);
  }
  out.setUint16(26, n, true);
  return snapshotBytes(n);
}
export function readSnapshot(b: ArrayBuffer): Snapshot | undefined {
  if (b.byteLength < HEAD) return undefined;
  const d = new DataView(b);
  const n = d.getUint16(26, true);
  if (d.getUint8(0) !== Msg.Snapshot || d.getUint8(1) !== PROTOCOL || b.byteLength !== snapshotBytes(n))
    return undefined;
  const mx = d.getInt32(10, true);
  const mz = d.getInt32(14, true);
  const others: Seen[] = [];
  for (let i = 0; i < n; i++) {
    const o = HEAD + i * EACH;
    others.push({
      id: d.getUint16(o, true),
      x: (mx + d.getInt16(o + 2, true)) / 100,
      z: (mz + d.getInt16(o + 4, true)) / 100,
      y: d.getInt16(o + 6, true) / 100,
      yaw: unpackYaw(d.getUint16(o + 8, true)),
      speed: d.getInt8(o + 10) / 2,
      flags: d.getUint8(o + 11),
    });
  }
  return {
    time: d.getUint32(2, true),
    ack: d.getUint32(6, true),
    me: {
      id: d.getUint16(24, true),
      x: mx / 100,
      z: mz / 100,
      y: d.getInt16(18, true) / 100,
      yaw: unpackYaw(d.getUint16(20, true)),
      speed: d.getInt8(22) / 2,
      flags: d.getUint8(23),
    },
    others,
  };
}

/** Slow messages. Every feature adds its own `type`; the server validates each one before use. */
/** How battered a car looks: 0 whole, 1 scratched, 2 dented, 3 wrecked. For the eye only, so the client is believed. */
const DAMAGE = z.number().int().min(0).max(3);
export const slowFromClient = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    protocol: z.number().int(),
    token: z.string().max(4096).optional(),
    /** The place this visit opened at: a newcomer starts there. A name nobody knows shuts no door. */
    scene: z.enum(PLACE_NAMES).optional().catch(undefined),
  }),
  z.object({ type: z.literal('chat'), text: z.string().trim().min(1).max(300) }),
  z.object({ type: z.literal('ping'), at: z.number() }),
  /** The car the player sits in, after `welcome` and after every change. `model` as in `appearance`: `car-<key>` or `bus-<key>`. */
  z.object({
    type: z.literal('car'),
    model: z.string().max(40),
    paint: z.number().int().min(0).max(0xffffff).optional(),
    damage: DAMAGE.optional(),
  }),
  /** Getting on the bus `bus` (its id) standing with its doors open, or off it (`null`). The server answers. */
  z.object({ type: z.literal('ride'), bus: z.number().int().min(0).max(0xffff).nullable() }),
  /** Jobs, property, shops: the commands themselves live in rules/messages.ts. */
  z.object({ type: z.literal('play'), cmd: playCommand }),
  /** A race on one of the tracks: `join` opens its lobby when there is none. */
  z.discriminatedUnion('do', [
    z.object({ type: z.literal('race'), do: z.literal('join'), track: z.string().max(40) }),
    z.object({ type: z.literal('race'), do: z.literal('leave') }),
  ]),
]);
export type SlowFromClient = z.infer<typeof slowFromClient>;
/** Who an id in a snapshot is: sent once when it comes into sight. */
export const appearance = z.object({
  id: z.number().int(),
  name: z.string().max(40),
  /**
   * A player with Flag.OnFoot is a person at that place, otherwise the car `model`. `parked` is the car a
   * player got out of; the player itself is not told of it, because its client draws its own car anyway.
   */
  kind: z.enum(['player', 'traffic', 'walker', 'parked']),
  /** Asset code of the car or person. */
  model: z.string(),
  paint: z.number().int().optional(),
  plate: z.string().max(12).optional(),
  damage: DAMAGE.optional(),
  /** Code of the account, a sealed one for guests (62 characters): to report or block somebody one sees. */
  code: z.string().max(80).optional(),
});
export type Appearance = z.infer<typeof appearance>;
const share = z.number().min(0).max(1);
/** The weather over the city, the same for everybody; each from 0, none, to 1, as much as Tashkent ever sees. */
export const weather = z.object({ cloud: share, rain: share, snow: share, fog: share, dust: share, wind: share });
export type Weather = z.infer<typeof weather>;
/** At most this many race at once. */
export const RACE_PLACES = 32;
const racing = { type: z.literal('race'), track: z.string().max(40) };
/** By their numbers, as in `seen`. */
const racers = z.array(z.number().int()).max(RACE_PLACES);
const raceMs = z.number().int().nonnegative();
/** What a racer is told. `startAt` is the server's time, ms, as in `pong`. */
export const raceNews = z.discriminatedUnion('state', [
  /** The lobby: who is in, and when it starts. */
  z.object({ ...racing, state: z.literal('open'), startAt: z.number(), ids: racers }),
  /** One's place on the grid: the car is put there and stays until `startAt`. */
  z.object({
    ...racing,
    state: z.literal('grid'),
    startAt: z.number(),
    slot: z
      .number()
      .int()
      .min(0)
      .max(RACE_PLACES - 1),
    x: z.number(),
    y: z.number(),
    z: z.number(),
    yaw: z.number(),
  }),
  /** One's lap, from 1, and the next gate to pass; `order` is everybody racing, the leader first. */
  z.object({
    ...racing,
    state: z.literal('run'),
    lap: z.number().int().min(1),
    gate: z.number().int().nonnegative(),
    order: racers,
  }),
  /** `best`: this is one's best time on the track, of the week or of all time. */
  z.object({
    ...racing,
    state: z.literal('done'),
    ms: raceMs,
    place: z.number().int().min(1).max(RACE_PLACES),
    best: z.enum(['week', 'all']).optional(),
  }),
  /** `ms` is null for who did not finish. */
  z.object({
    ...racing,
    state: z.literal('results'),
    list: z.array(z.object({ id: z.number().int(), ms: raceMs.nullable() })).max(RACE_PLACES),
  }),
  /** Out of this race: left it, moved before the start, or did not finish in time. */
  z.object({ ...racing, state: z.literal('out'), why: z.enum(['left', 'early', 'time']) }),
]);
export type RaceNews = z.infer<typeof raceNews>;
export const slowFromServer = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('welcome'),
    id: z.number().int(),
    city: z.string(),
    /** x, y, z, yaw: the client puts its player there. */
    spawn: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    /** The number of the player's own car, the one others see in its look. */
    plate: z.string().max(12).optional(),
    /** `version` of the city's manifest the server has read. A page with another one has other walls: it reloads. */
    tiles: z.string().max(40).optional(),
  }),
  z.object({ type: z.literal('seen'), list: z.array(appearance) }),
  z.object({ type: z.literal('gone'), ids: z.array(z.number().int()) }),
  /**
   * A line stands by itself: who says it may be out of sight or gone. `name` and `code` are as in `appearance` for this
   * hearer; `code` is what to report or block them by, and one's own line has none.
   */
  z.object({
    type: z.literal('chat'),
    from: z.number().int(),
    text: z.string(),
    name: z.string().max(40),
    code: z.string().max(80).optional(),
  }),
  /** `server` is Unix time in ms: what goes by the clock for everybody, such as traffic lights, goes by this one. */
  z.object({ type: z.literal('pong'), at: z.number(), server: z.number() }),
  z.object({ type: z.literal('play'), events: z.array(playEvent) }),
  /** Sent on entering, with `over` 0, and at every change: the seconds in which it goes over to this. */
  weather.extend({ type: z.literal('weather'), over: z.number().min(0).max(3600) }),
  /**
   * The answer to `ride`, and word of being let down. `bus`: the bus one is on, null on foot. `code`: why not, or
   * `next-stop` for who asked to get off a moving bus. `at`: x, y, z, yaw where one is put down.
   */
  z.object({
    type: z.literal('ride'),
    bus: z.number().int().nullable(),
    code: z.string().max(20).optional(),
    at: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  }),
  z.object({ type: z.literal('error'), code: z.string() }),
  raceNews,
]);
export type SlowFromServer = z.infer<typeof slowFromServer>;

const utf8 = new TextEncoder();
const text = new TextDecoder('utf-8', { fatal: true });
export function writeSlow(m: SlowFromClient | SlowFromServer): ArrayBuffer {
  const s = utf8.encode(JSON.stringify(m));
  const b = new Uint8Array(s.length + 1);
  b[0] = Msg.Slow;
  b.set(s, 1);
  return b.buffer;
}
export function readSlow<T>(schema: z.ZodType<T>, b: ArrayBuffer, limit = 16384): T | undefined {
  if (b.byteLength < 2 || b.byteLength > limit || new Uint8Array(b, 0, 1)[0] !== Msg.Slow) return undefined;
  try {
    const r = schema.safeParse(JSON.parse(text.decode(new Uint8Array(b, 1))));
    return r.success ? r.data : undefined;
  } catch {
    return undefined;
  }
}
