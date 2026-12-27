/**
 * Snapshots come 15 times a second and never evenly; the screen draws 60 times. Everybody else is therefore shown a moment
 * in the past, between two known places, and only for a short gap carried on along the last movement.
 */
import type { Seen, Snapshot } from '@uz3d/core';

/** How far in the past others are shown, ms: two snapshots and some unevenness of the network. */
const DELAY = 150;
/** How long a missing snapshot is bridged, ms. */
const CARRY = 250;
/** Farther than this between two snapshots is a jump, not a movement, metres. */
const JUMP = 30;

const turn = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export class Smoother {
  private list: { time: number; seen: Map<number, Seen> }[] = [];
  /** Local time minus server time for the fastest snapshots of the last seconds. */
  private offsets: number[] = [];

  /** `at` is the local clock in ms when the snapshot arrived. */
  push(s: Snapshot, at: number): void {
    const last = this.list.at(-1);
    if (last && s.time <= last.time) {
      if (last.time - s.time < 5000) return; // late or repeated
      this.clear(); // the server has started again
    }
    this.list.push({ time: s.time, seen: new Map(s.others.map((o) => [o.id, o])) });
    if (this.list.length > 20) this.list.shift();
    this.offsets.push(at - s.time);
    if (this.offsets.length > 60) this.offsets.shift();
  }
  clear(): void {
    this.list = [];
    this.offsets = [];
  }
  /** Where everybody is to be drawn at the local time `at`. */
  sample(at: number): Seen[] {
    const { list } = this;
    if (!list.length) return [];
    const now = at - Math.min(...this.offsets) - DELAY;
    let i = list.length - 1;
    while (i > 0 && list[i].time > now) i--;
    const a = list[i];
    const b = list[i + 1];
    if (!b) return this.carried(a.seen.values(), Math.min(CARRY, Math.max(0, now - a.time)) / 1000);
    const k = Math.min(1, Math.max(0, (now - a.time) / (b.time - a.time)));
    const out: Seen[] = [];
    for (const [id, to] of b.seen) {
      const from = a.seen.get(id);
      if (!from || Math.hypot(to.x - from.x, to.z - from.z) > JUMP) out.push(to);
      else
        out.push({
          id,
          x: from.x + (to.x - from.x) * k,
          y: from.y + (to.y - from.y) * k,
          z: from.z + (to.z - from.z) * k,
          yaw: from.yaw + turn(from.yaw, to.yaw) * k,
          speed: from.speed + (to.speed - from.speed) * k,
          flags: to.flags,
        });
    }
    return out;
  }
  private carried(seen: Iterable<Seen>, seconds: number): Seen[] {
    return [...seen].map((s) => ({
      ...s,
      x: s.x + Math.sin(s.yaw) * s.speed * seconds,
      z: s.z + Math.cos(s.yaw) * s.speed * seconds,
    }));
  }
}

/** Remembers where the player said to be, to notice when the server does not agree. */
export class Claims {
  private sent = new Map<number, { x: number; z: number }>();
  add(seq: number, x: number, z: number): void {
    this.sent.set(seq, { x, z });
    if (this.sent.size > 90) this.sent.delete(this.sent.keys().next().value!);
  }
  /** Metres between the claim the server answered and the place it holds; 0 when it is unknown. */
  error(ack: number, x: number, z: number): number {
    const c = this.sent.get(ack);
    return c ? Math.hypot(c.x - x, c.z - z) : 0;
  }
  clear(): void {
    this.sent.clear();
  }
}

/** Tells when the server has for long had the player otherwise than the page: on foot, or in the car. */
export class Disagreement {
  private since: number | undefined;
  private readonly most: number;
  constructor(most = 3000) {
    this.most = most;
  }
  /** True once the two have differed for `most` ms on end; the count then starts anew. */
  lasted(mine: boolean, theirs: boolean, now: number): boolean {
    if (mine === theirs) this.since = undefined;
    else if (this.since === undefined) this.since = now;
    else if (now - this.since > this.most) {
      this.since = undefined;
      return true;
    }
    return false;
  }
}
