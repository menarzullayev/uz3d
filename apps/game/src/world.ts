// Where everybody is, and who sees whom. No network code here, so it can be tested and measured alone.
import { type Appearance, Flag, type InputMsg, MAX_SEEN, type Seen, SIGHT } from '@uz3d/core';
import { plateFor } from '@uz3d/core/physics/plates';
import { VEHICLES } from '@uz3d/core/physics/vehicles';
import type { Ground } from './ground.ts';

/** A fifth over the fastest vehicle of the table, for downhill and for being shoved, m/s. */
const TOP_SPEED = (1.2 * Math.max(...Object.values(VEHICLES).map((v) => v.top))) / 3.6;
/** Nothing one stands or drives on is this far above or below the ground, metres: decks and metro halls reach 10. */
const STOREYS = 16;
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
/** Places of `near` kept for the nearest players, of MAX_SEEN. */
export const PLAYERS = 40;
/** Side of a cell of the neighbour grid, metres. */
const CELL = 80;
const RINGS = Math.ceil(SIGHT / CELL);
/** Falling or climbing, m/s. */
const TOP_CLIMB = 40;
/** Seconds of movement that may be saved up while messages are late. */
const BANK = 2;
/** The city plus a margin, metres from the origin. */
const EDGE = 26_000;

export type Look = Omit<Appearance, 'id'>;
export const STRANGER: Look = { name: '', kind: 'player', model: 'car-cobalt' };

export type Place = Pick<Seen, 'x' | 'y' | 'z' | 'yaw'>;
export interface Body extends Seen {
  look: Look;
  /** Grows when the look changes, so that everybody who has seen the old one is told. */
  lookVersion: number;
  ack: number;
  /** Time of the last accepted movement, ms. */
  moved: number;
  /** The server has stood it somewhere: no metres have been saved up for the time before what it says next. */
  still?: boolean;
  refused: number;
  /** Store of metres that may still be moved, along the ground and up or down; `filled` is when it was last topped up. */
  metres: number;
  climb: number;
  filled: number;
  /** The car this player got out of. While there is one the player is on foot. */
  car?: Body;
  /** Of a parked car: the player who got out of it. */
  owner?: Body;
  /** Of a player, as of this tick: `GameFeature.plain` of every feature that hides. */
  plain?: boolean;
  /** When the player last got in or out. */
  door: number;
  /** Since when the client has been saying that it sits while its car is out of reach. */
  insists?: number;
  /**
   * Carried by a bus: the client's place is not taken and nobody sees the body. `off` is where it is let down, `stop`
   * where the bus last stood with its doors open.
   */
  held?: { off: Place; stop: Place };
}

export class World {
  readonly bodies = new Map<number, Body>();
  /** Players and everything else apart: each is searched only as far as its own places need. */
  private readonly people = new Grid();
  private readonly things = new Grid();
  private nextId = 0;
  private readonly found: Body[] = [];
  private readonly players: Nearest = { list: [], distance: [] };
  private readonly others: Nearest = { list: [], distance: [] };
  private readonly ground: Ground;

  constructor(ground: Ground = () => undefined) {
    this.ground = ground;
  }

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
    const b = this.bodies.get(id);
    if (b?.car) this.drop(b.car.id);
    // Gone while riding: what is saved (the car before the body) is the last stop, not the car left far behind.
    if (b?.held) {
      Object.assign(b, b.held.stop, { speed: 0 });
      b.held = b.car = undefined;
    }
    this.drop(id);
  }

  /** Puts a body where the server wants it. What the client claims from where it was is then too far to be taken. */
  put(b: Body, at: Place) {
    Object.assign(b, { x: at.x, y: at.y, z: at.z, yaw: at.yaw, speed: 0, metres: 0, climb: 0, still: true });
  }

  /** Lets a carried body down where it was to be let down. */
  release(b: Body) {
    if (!b.held) return;
    Object.assign(b, b.held.off, { speed: 0 });
    b.held = undefined;
  }

  /** The bodies taken out since this was last asked: whoever knew them is to be told. */
  takeLeft(): Body[] {
    const { left } = this;
    this.left = [];
    return left;
  }

  private left: Body[] = [];
  private drop(id: number) {
    const b = this.bodies.get(id);
    if (!b) return;
    this.bodies.delete(id);
    this.left.push(b);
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
      const { model, paint, plate, damage } = b.look;
      // The number stays with the car: without one, it is the one the others saw on it while it was driven.
      const look = { model, paint, plate: plate ?? plateFor(b.id), ...(damage && { damage }) };
      b.car = this.add(b.x, b.y, b.z, now, { name: '', kind: 'parked', ...look });
      b.car.owner = b;
      b.car.yaw = b.yaw;
    }
    b.insists = undefined;
    b.door = now;
  }

  /** Flying over the city or hiding under it. One who is off already may come back, and only come back. */
  private aloft(b: Body, m: InputMsg) {
    const off = (p: { x: number; y: number; z: number }) => Math.abs(p.y - (this.ground(p.x, p.z) ?? p.y));
    const far = off(m);
    return far > STOREYS && far >= off(b);
  }

  /**
   * Accepts the claimed position only if the body could have got there. Every body has a store of metres that fills with time
   * and is used up by moving, so many small steps get no farther than one big one.
   */
  apply(b: Body, m: InputMsg, now: number): boolean {
    if (((m.seq - b.ack) | 0) <= 0) return false; // old or repeated; survives the wrap of the counter
    b.ack = m.seq;
    // Carried: place, doors and gestures are not the client's to say, and no metres are saved up meanwhile.
    if (b.held) {
      b.filled = b.moved = now;
      b.metres = b.climb = 0;
      return false;
    }
    this.useDoor(b, (m.flags & Flag.OnFoot) !== 0, now);
    b.flags = b.car ? m.flags | Flag.OnFoot : m.flags & ~Flag.OnFoot;
    const top = b.car ? TOP_WALK : TOP_SPEED;
    const seconds = b.still ? 0 : Math.max(0, (now - b.filled) / 1000);
    b.filled = now;
    b.still = false;
    b.metres = Math.min(top * BANK, b.metres + top * seconds);
    b.climb = Math.min(TOP_CLIMB * BANK, b.climb + TOP_CLIMB * seconds);
    const step = Math.hypot(m.x - b.x, m.z - b.z);
    const up = Math.abs(m.y - b.y);
    if (step > b.metres || up > b.climb || Math.abs(m.x) > EDGE || Math.abs(m.z) > EDGE || this.aloft(b, m)) {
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

  /** Call once per tick before `near`. */
  index() {
    this.people.clear();
    this.things.clear();
    for (const b of this.bodies.values()) (b.look.kind === 'player' ? this.people : this.things).add(b);
  }

  /**
   * The visible bodies, nearest first: the nearest PLAYERS players, then the nearest of everything else, so that the
   * traffic around does not push people out of sight. The array is reused by the next call. Riders of buses are in
   * it only when asked for: they are not seen, but they are there to talk with.
   */
  near(me: Body, riders = false): Body[] {
    const { found, players: p, others: o } = this;
    World.collect(this.people, me, p, MAX_SEEN, riders);
    let n = Math.min(PLAYERS, p.list.length);
    World.collect(this.things, me, o, MAX_SEEN - n, riders);
    // the places left go to whoever is nearer: a player beyond the kept ones, or anything else
    let m = 0;
    while (n + m < MAX_SEEN && (n < p.list.length || m < o.list.length)) {
      if (m >= o.list.length || (n < p.list.length && p.distance[n] <= o.distance[m])) n++;
      else m++;
    }
    found.length = 0;
    for (let i = 0, j = 0; i < n || j < m; )
      found.push(j >= m || (i < n && p.distance[i] <= o.distance[j]) ? p.list[i++] : o.list[j++]);
    return found;
  }

  /** The nearest of `grid` within sight, at most `most`: rings of cells outwards until nothing farther can count. */
  private static collect(grid: Grid, me: Body, into: Nearest, most: number, riders: boolean): void {
    const { list, distance } = into;
    list.length = 0;
    const cx = Math.floor(me.x / CELL);
    const cz = Math.floor(me.z / CELL);
    for (let r = 0; r <= RINGS; r++) {
      for (let i = -r; i <= r; i++) {
        // the ring only: its outer columns whole, and the two ends of those between
        for (let j = -r; j <= r; j += i === -r || i === r ? 1 : 2 * r) {
          for (let n = grid.first[cellKey(cx + i, cz + j)]; n; n = grid.next[n - 1]) {
            const b = grid.bodies[n - 1];
            const d = (b.x - me.x) ** 2 + (b.z - me.z) ** 2;
            if (b !== me && b !== me.car && (riders || !b.held) && d <= SIGHT * SIGHT) keep(into, most, b, d);
          }
        }
      }
      // whatever is left lies at least r cells away
      if (list.length === most && distance[most - 1] <= (r * CELL) ** 2) return;
    }
  }
}

/** Cells of the neighbour grid along a side: enough for 40 km each way from the middle of the city. */
const SIDE = 1024;
const cellKey = (cx: number, cz: number) => (cx + SIDE / 2) * SIDE + cz + SIDE / 2;

/** Bodies by the cell they are in, as linked lists in flat arrays: a search looks at many cells, mostly empty. */
class Grid {
  /** One more than the index of the first body of each cell; 0: nobody there. */
  readonly first = new Int32Array(SIDE * SIDE);
  /** The same, for the body after each in its cell. */
  readonly next: number[] = [];
  readonly bodies: Body[] = [];
  private readonly used: number[] = [];

  clear() {
    for (const k of this.used) this.first[k] = 0;
    this.used.length = this.next.length = this.bodies.length = 0;
  }

  add(b: Body) {
    const k = cellKey(Math.floor(b.x / CELL), Math.floor(b.z / CELL));
    if (!this.first[k]) this.used.push(k);
    this.next.push(this.first[k]);
    this.first[k] = this.bodies.push(b);
  }
}

interface Nearest {
  list: Body[];
  /** Squared, in the order of `list`. */
  distance: number[];
}

/** Puts `b` into a list sorted by distance and at most `most` long. */
function keep({ list, distance }: Nearest, most: number, b: Body, d: number): void {
  let k = list.length;
  if (k === most && d >= distance[--k]) return;
  for (; k > 0 && distance[k - 1] > d; k--) {
    distance[k] = distance[k - 1];
    list[k] = list[k - 1];
  }
  distance[k] = d;
  list[k] = b;
}
