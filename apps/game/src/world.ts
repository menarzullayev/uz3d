// Where everybody is, and who sees whom. No network code here, so it can be tested and measured alone.
import { type Appearance, Flag, type InputMsg, MAX_SEEN, type Seen, SIGHT } from '@uz3d/core';

/** Faster than any vehicle in the game, m/s. */
const TOP_SPEED = 75;
/** Faster than anybody runs, m/s. */
const TOP_WALK = 9;
/** How far from its car a person can still get in, metres. */
const REACH = 6;
/** Farther above or below than this the car is on another deck: a bridge over one's head is not beside one. */
const DECK = 3;
/** Getting in or out again takes at least this long, ms: every change is told to everybody around. */
const DOOR = 1000;
/** How long a client may say it sits in a car that is out of reach, before it is sat in it. */
const INSIST = 1500;
/** Farther than a stall explains, nobody is carried back to their car: it would be a way to skip the walk. */
const FETCH = 100;
const MOST = 65_536;
/** Falling or climbing, m/s. */
const TOP_CLIMB = 40;
/** Seconds of movement that may be saved up while messages are late. */
const BANK = 2;
/** The city plus a margin, metres from the origin. */
const EDGE = 26_000;

export type Look = Omit<Appearance, 'id'>;
export const STRANGER: Look = { name: '', kind: 'player', model: 'car-cobalt' };

export interface Body extends Seen {
  look: Look;
  /** Grows when the look changes, so that everybody who has seen the old one is told. */
  lookVersion: number;
  ack: number;
  /** Time of the last accepted movement, ms. */
  moved: number;
  refused: number;
  /** Store of metres that may still be moved, along the ground and up or down; `filled` is when it was last topped up. */
  metres: number;
  climb: number;
  filled: number;
  /** The car this player got out of. While there is one the player is on foot. */
  car?: Body;
  /** When the player last got in or out. */
  door: number;
  /** Since when the client has been saying that it sits while its car is out of reach. */
  insists?: number;
}

export class World {
  readonly bodies = new Map<number, Body>();
  private readonly grid = new Map<number, Body[]>();
  private nextId = 0;
  private readonly found: Body[] = [];
  private readonly distance = new Float64Array(MAX_SEEN);

  /** Players, traffic and walkers alike. Who moves a body by hand sets x, y, z, yaw, speed and flags directly. */
  add(x: number, y: number, z: number, now: number, look: Look = STRANGER): Body {
    if (this.bodies.size >= MOST) throw new Error('the world is full');
    while (this.bodies.has(this.nextId)) this.nextId = (this.nextId + 1) & 0xffff;
    const b: Body = {
      id: this.nextId,
      x,
      y,
      z,
      yaw: 0,
      speed: 0,
      flags: 0,
      ack: 0,
      moved: now,
      refused: 0,
      metres: 5,
      climb: 5,
      filled: now,
      door: Number.NEGATIVE_INFINITY,
      look,
      lookVersion: 0,
    };
    this.nextId = (this.nextId + 1) & 0xffff;
    this.bodies.set(b.id, b);
    return b;
  }
  dress(b: Body, look: Look) {
    b.look = look;
    b.lookVersion++;
  }
  remove(id: number) {
    const car = this.bodies.get(id)?.car;
    if (car) this.bodies.delete(car.id);
    this.bodies.delete(id);
  }

  /** Getting out leaves the car standing there for everybody. Getting in works only beside it, until then one stays on foot. */
  private useDoor(b: Body, out: boolean, now: number) {
    if (out === (b.car !== undefined)) {
      b.insists = undefined;
      return;
    }
    if (now - b.door < DOOR) return;
    if (b.car) {
      if (Math.abs(b.car.y - b.y) > DECK) return;
      const away = Math.hypot(b.car.x - b.x, b.car.z - b.z);
      if (away > REACH) {
        // The client already sits: the places agree, so nothing would correct it and everybody would go on seeing a
        // person. After a while it is sat where the car was left, and the next snapshot takes it there.
        b.insists ??= now;
        if (now - b.insists < INSIST || away > FETCH) return;
        // nothing is in store for this input: what it claims is where the client sits, not where the car is
        Object.assign(b, { x: b.car.x, y: b.car.y, z: b.car.z, yaw: b.car.yaw, metres: 0, filled: now, speed: 0 });
      }
      this.remove(b.car.id);
      b.car = undefined;
    } else {
      if (this.bodies.size >= MOST) return;
      const { model, paint, plate } = b.look;
      b.car = this.add(b.x, b.y, b.z, now, { name: '', kind: 'parked', model, paint, plate });
      b.car.yaw = b.yaw;
    }
    b.insists = undefined;
    b.door = now;
  }

  /**
   * Accepts the claimed position only if the body could have got there. Every body has a store of metres that fills with time
   * and is used up by moving, so many small steps get no farther than one big one.
   */
  apply(b: Body, m: InputMsg, now: number): boolean {
    if (((m.seq - b.ack) | 0) <= 0) return false; // old or repeated; survives the wrap of the counter
    b.ack = m.seq;
    this.useDoor(b, (m.flags & Flag.OnFoot) !== 0, now);
    b.flags = b.car ? m.flags | Flag.OnFoot : m.flags & ~Flag.OnFoot;
    const top = b.car ? TOP_WALK : TOP_SPEED;
    const seconds = Math.max(0, (now - b.filled) / 1000);
    b.filled = now;
    b.metres = Math.min(top * BANK, b.metres + top * seconds);
    b.climb = Math.min(TOP_CLIMB * BANK, b.climb + TOP_CLIMB * seconds);
    const step = Math.hypot(m.x - b.x, m.z - b.z);
    const up = Math.abs(m.y - b.y);
    if (step > b.metres || up > b.climb || Math.abs(m.x) > EDGE || Math.abs(m.z) > EDGE) {
      b.refused++;
      return false;
    }
    b.metres -= step;
    b.climb -= up;
    const moving = Math.max(0.001, (now - b.moved) / 1000);
    const ahead = Math.sin(m.yaw) * (m.x - b.x) + Math.cos(m.yaw) * (m.z - b.z);
    // Two messages that arrive together would give a wild speed: it is averaged and limited.
    if (moving > 0.02) b.speed = Math.min(top, step / moving) * (ahead < 0 ? -1 : 1);
    b.x = m.x;
    b.y = m.y;
    b.z = m.z;
    b.yaw = m.yaw;
    b.moved = now;
    return true;
  }

  private static cell = (x: number, z: number) => Math.floor(x / SIGHT + 512) * 1024 + Math.floor(z / SIGHT + 512);
  /** Call once per tick before `near`. */
  index() {
    this.grid.clear();
    for (const b of this.bodies.values()) {
      const k = World.cell(b.x, b.z);
      const c = this.grid.get(k);
      if (c) c.push(b);
      else this.grid.set(k, [b]);
    }
  }
  /** The closest visible bodies, nearest first. The array is reused by the next call. */
  near(me: Body): Body[] {
    const { found, distance } = this;
    found.length = 0;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const b of this.grid.get(World.cell(me.x + i * SIGHT, me.z + j * SIGHT)) ?? []) {
          const d = (b.x - me.x) ** 2 + (b.z - me.z) ** 2;
          if (
            b === me ||
            b === me.car ||
            d > SIGHT * SIGHT ||
            (found.length === MAX_SEEN && d >= distance[MAX_SEEN - 1])
          )
            continue;
          let k = found.length < MAX_SEEN ? found.length : MAX_SEEN - 1;
          for (; k > 0 && distance[k - 1] > d; k--) {
            distance[k] = distance[k - 1];
            found[k] = found[k - 1];
          }
          distance[k] = d;
          found[k] = b;
        }
      }
    }
    return found;
  }
}
