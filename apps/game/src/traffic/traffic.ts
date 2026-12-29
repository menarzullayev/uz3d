/**
 * The cars of the city. Every car follows lanes, keeps its distance, and enters a junction only when the whole way
 * through it, and room behind it, is free. Two bodies never overlap: a car moves only into free road.
 * No network code here, so it can be tested and measured alone.
 */
import { colour, type Junction } from '@uz3d/core/physics/signals';
import { VEHICLES, type VehicleKey, type VehicleSpec } from '@uz3d/core/physics/vehicles';
import { showAt } from '@uz3d/core/rules/shows';
import type { Line } from './buses.ts';
import { createKerbs } from './kerb.ts';
import { busy, type Point, type Roads, type Way } from './roads.ts';
import { type Approach, approach, CARS, GATE, LEAVES, SEDANS, SETS_OFF } from './wedding.ts';

export interface Model {
  /** Asset code, e.g. car-cobalt. */
  code: string;
  length: number;
  width: number;
  bus: boolean;
  /** How common it is among the others. */
  share: number;
}
/** Something on the road that the traffic does not drive: a player's car, a parked one, somebody on foot. */
export interface Obstacle {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  length: number;
  width: number;
}
export interface Options {
  roads: Roads;
  models: Model[];
  count: number;
  seed?: number;
  /** Where the players are: cars live around them. Without players they live anywhere. */
  focus?: () => [x: number, z: number][];
  /** Bus lines. Some of the cars are their buses, which stay on them wherever the players are. */
  lines?: Line[];
}

/** Numbers per car in `snapshot`. */
export const WIDTH = 14;
/** A bus for about this much of a line, m, and never more than this share of all cars. */
const BUS_EVERY = 1500,
  BUS_SHARE = 0.2;
/** A bus stands this long at a stop, and leaves the first one of its line on every `EVERY` seconds of the clock. s */
const DWELL = 12,
  EVERY = 40;
/** How far short of a car left in its lane a bus stops, when there is a lane beside: room to pull out. m */
const PULL_OUT = 10;
/** Going round what stands in the lane: over how many metres a car moves aside and back, and what it looks ahead. */
const RAMP = 8,
  ONCOMING = 30;
/** Distance kept to the car in front when standing, m. */
const GAP = 2;
/** Seconds of headway at speed. */
const HEADWAY = 1.2;
/** Comfortable braking, m/s². */
const BRAKE = 2.5;
/** A stop this near is where a bus pulls in for who wants to get off, rather than one made for them, m. */
const SOON = 200;
const HARDEST = 8;
/** A car that has not moved for this long is taken off the road, s; two that block each other, much sooner. */
const PATIENCE = 60,
  DEADLOCK = 8;
/** After waiting this long at a junction, a car's way through is kept free of newcomers, s. */
const TURN_DUE = 8;
/** After waiting this long at a junction without lights, a car gives up that way and takes another, s. */
const GIVE_UP = 12;
/** And one still standing in a queue for such a junction after this long is taken off the road, s. */
const HOPELESS = 28;
/** A car this near a player is in their sight: standing is no reason to take it off the road before their eyes, m. */
const SEEN = 80;
/** Unless it has stood so long that nothing else will move it, s. */
const FOREVER = 180;
/** Cars live between these distances from the nearest player, m. */
const NEAR = 60,
  FAR = 400;
/** A car behind a newly come player goes only if no other player is this near to see it go. */
const WITNESS = 150;
/**
 * A newly come player's quiet: where they are and face, how far it reaches; `fresh` on the step they are put there;
 * `way` the ids of the roads they will be sent along, which nobody turns into meanwhile.
 */
export type Calm = [x: number, z: number, yaw: number, radius: number, fresh: boolean, way?: readonly string[]];
const CELL = 8;
/** Cells share this many lists (a power of two); strangers in a list are told apart by distance. */
const LISTS = 1 << 17;
/** Spacing of the points looked at ahead: two circles of half a car's width cannot slip between them. */
const STEP = 1.6;
/** Bodies this far apart in height are on different levels of a bridge. */
const LEVEL = 3;
/** Cars put somewhere new in one step at most: all at once would stall the tick. */
const SPAWNS = 25;
/** Lane changes worked out in one step at most, for the same reason: it is the dearest thing done for a car. */
const PASSES = 8;

/** A way and the sum of the weights up to and including it, to draw one at random. */
interface Start {
  way: Way;
  upTo: number;
}

interface Zone {
  from: number;
  to: number;
  /** Speed for the turn inside, m/s. */
  speed: number;
  /** -1 left, 1 right, 0 straight on. */
  side: number;
  major: number;
  held: boolean;
  /** The light before it, and the direction the car faces it from. */
  light?: { j: Junction; yaw: number };
  /** Circles claimed while held. */
  at: number[];
}
interface Leg {
  way: Way;
  lane: number;
  /** Odometer at the start and end of the lane part, and how far along the way it starts. */
  from: number;
  to: number;
  along: number;
}
/** Circles that cover a body or a claimed stretch: x, y, z triples, all of one radius. */
interface Shape {
  at: number[];
  radius: number;
  cells: number[];
}
export interface Car {
  /** Grows every time the car starts somewhere else: whoever shows it must treat it as a new one. */
  life: number;
  model: Model;
  /** Position of the front bumper. */
  odo: number;
  speed: number;
  /** Heading, rad. */
  yaw: number;
  braking: boolean;
  /** How fast this driver likes to go compared with the limit. */
  temper: number;
  still: number;
  /** The path cannot be made longer: the road ends. */
  ends: boolean;
  /** Whose body is in the way. */
  by: Car | undefined;
  /** Seconds spent waiting at a junction. */
  waiting: number;
  /** What `waiting` was when it last tried to give its way up, s. */
  asked: number;
  changed: number;
  /** How far its path is bent round something: it is not bent again before that. */
  bent: number;
  x: number[];
  y: number[];
  z: number[];
  d: number[];
  legs: Leg[];
  zones: Zone[];
  /** The light last put on the way: inside its junction no other one stops the car. */
  lit?: { j: Junction; at: number };
  body: Shape;
  claim: Shape;
  /** The way a long-waiting car wants through its junction. */
  want: Shape;
  /** Placed on the road. A car that found no free place waits for the next tick. */
  on: boolean;
  /**
   * A bus of a line: the way of the line its path goes on with, where on the path it next stops (as `odo` counts), and
   * for how long it has stood there with its doors open.
   */
  route?: { line: Line; next: number; halts: { at: number; first: boolean }[]; waited: number };
  /**
   * A car of the wedding motorcade: its place in line, the ways still ahead of it, and where on its path it stands
   * before the gate, as `odo` counts; not known until the last way is on the path.
   */
  convoy?: { n: number; ways: Way[]; next: number; stop: number; halt: number };
}

interface Entry {
  car: Car;
  /** Radius of each circle. */
  radius: number;
  at: number[];
}
/** A grid of whose circles are where, so that nobody has to look at everything. */
class Space {
  private readonly cells: Entry[][] = Array.from({ length: LISTS }, () => []);
  private readonly shape: (c: Car) => Shape;
  private widest = 0;
  constructor(shape: (c: Car) => Shape) {
    this.shape = shape;
  }
  private static key = (i: number, k: number) => (Math.imul(i, 73856093) ^ Math.imul(k, 19349663)) & (LISTS - 1);
  remove(car: Car) {
    const s = this.shape(car);
    for (const key of s.cells) {
      const cell = this.cells[key];
      for (let i = 0; i < cell.length; i++)
        if (cell[i].car === car) {
          cell[i] = cell[cell.length - 1];
          cell.pop();
          break;
        }
    }
    s.cells.length = 0;
  }
  add(car: Car) {
    const s = this.shape(car);
    this.widest = Math.max(this.widest, s.radius);
    for (let i = 0; i < s.at.length; i += 3) {
      const key = Space.key(Math.floor(s.at[i] / CELL), Math.floor(s.at[i + 2] / CELL));
      const cell = this.cells[key];
      let entry = cell.find((e) => e.car === car);
      if (!entry) {
        cell.push((entry = { car, radius: s.radius, at: [] }));
        s.cells.push(key);
      }
      entry.at.push(s.at[i], s.at[i + 1], s.at[i + 2]);
    }
  }
  /** Somebody else whose circles touch this one; `past` names those that do not count. */
  hit(x: number, y: number, z: number, radius: number, self: Car, past?: (other: Car) => boolean): Car | undefined {
    const reach = radius + this.widest,
      k1 = Math.floor((z - reach) / CELL),
      k2 = Math.floor((z + reach) / CELL);
    for (let i = Math.floor((x - reach) / CELL), end = Math.floor((x + reach) / CELL); i <= end; i++)
      for (let k = k1; k <= k2; k++) {
        const cell = this.cells[Space.key(i, k)];
        for (let e = 0; e < cell.length; e++) {
          const { car, at } = cell[e];
          if (car === self || past?.(car)) continue;
          const touch = (radius + cell[e].radius) * (radius + cell[e].radius);
          for (let c = 0; c < at.length; c += 3) {
            const dx = at[c] - x,
              dz = at[c + 2] - z;
            if (dx * dx + dz * dz < touch && Math.abs(at[c + 1] - y) < LEVEL) return car;
          }
        }
      }
    return undefined;
  }
}

/**
 * Whether `other`, a car of the traffic going much the same way, is the farther back of the two: it is beside or behind,
 * and nothing `car` drives into. Their middles are compared along the heading between theirs, so that of any two only one
 * says so of the other.
 */
function behind(other: Car, car: Car) {
  if (!other.model || Math.cos(other.yaw - car.yaw) < 0.7) return false;
  const a = car.body.at,
    b = other.body.at,
    x = b[0] + b[b.length - 3] - a[0] - a[a.length - 3],
    z = b[2] + b[b.length - 1] - a[2] - a[a.length - 1];
  return x * (Math.sin(car.yaw) + Math.sin(other.yaw)) + z * (Math.cos(car.yaw) + Math.cos(other.yaw)) < 0;
}

/**
 * Whether the vehicles themselves, and not only the padding of the circles `a` and `b` that cover them, are in each
 * other: two rectangles are apart when along some side of one of them nothing of the other reaches.
 */
function meet(car: Car, a: number[], other: Car, b: number[]) {
  const box = ({ model }: Car, at: number[]) => {
    const x = at[at.length - 3] - at[0],
      z = at[at.length - 1] - at[2],
      d = Math.hypot(x, z) || 1;
    return {
      x: (at[0] + at[at.length - 3]) / 2,
      z: (at[2] + at[at.length - 1]) / 2,
      ux: x / d,
      uz: z / d,
      l: (model?.length ?? 0) / 2,
      w: (model?.width ?? 0) / 2,
    };
  };
  const p = box(car, a),
    q = box(other, b);
  return [p, q].every((side) =>
    [
      [side.ux, side.uz],
      [-side.uz, side.ux],
    ].every(([x, z]) => {
      const reach = ({ ux, uz, l, w }: typeof p) => Math.abs(ux * x + uz * z) * l + Math.abs(ux * z - uz * x) * w;
      return Math.abs((q.x - p.x) * x + (q.z - p.z) * z) < reach(p) + reach(q);
    }),
  );
}

export class Traffic {
  readonly cars: Car[] = [];
  private readonly roads: Roads;
  /** The pavement beside a place; only where there are buses. */
  private kerbs?: ReturnType<typeof createKerbs>;
  private readonly models: Model[];
  /** Those that drive where they like, and those that drive the lines. */
  private readonly free: Model[];
  private readonly buses: Model[];
  private readonly focus: () => [number, number][];
  private readonly bodies = new Space((c) => c.body);
  private readonly claims = new Space((c) => c.claim);
  private readonly wants = new Space((c) => c.want);
  private readonly starts: Start[] = [];
  /** The same by the square of side FAR they touch. */
  private readonly blocks = new Map<string, Start[]>();
  private readonly others: Car[] = [];
  private calm: Calm[] = [];
  /** The roads kept for the newly come, by id. */
  private shut = new Set<string>();
  private seed: number;
  /** The server's clock, seconds: what the lights go by. */
  private time = 0;
  /** Cars taken off the road because they stopped moving. */
  stuck = 0;
  /** The motorcade's way, once looked for; null where the city has none. */
  private wayToGate?: Approach | null;
  /** When the wedding began that the motorcade last set off for, s. */
  private wed?: number;

  constructor(o: Options) {
    this.roads = o.roads;
    this.models = o.models;
    this.focus = o.focus ?? (() => []);
    this.seed = o.seed ?? 1;
    for (const way of this.roads.ways) {
      if (way.length < 20) continue;
      this.add(this.starts, way);
      const { line } = way.edge,
        touched = new Set<string>();
      for (let i = 0; i + 3 < line.length; i += 2) {
        const [x1, x2] = [line[i], line[i + 2]].sort((a, b) => a - b),
          [z1, z2] = [line[i + 1], line[i + 3]].sort((a, b) => a - b);
        for (let x = Math.floor(x1 / FAR); x * FAR <= x2; x++)
          for (let z = Math.floor(z1 / FAR); z * FAR <= z2; z++) touched.add(`${x},${z}`);
      }
      for (const k of touched) {
        let list = this.blocks.get(k);
        if (!list) this.blocks.set(k, (list = []));
        this.add(list, way);
      }
    }
    if (!this.starts.length) throw new Error('no road long enough to drive on');
    this.buses = this.models.filter((m) => m.bus);
    const lines = this.buses.length ? (o.lines ?? []) : [];
    this.free = lines.length ? this.models.filter((m) => !m.bus) : this.models;
    if (lines.length) this.kerbs = createKerbs(o.roads);
    // One bus to every line in turn while there are buses to give, then each line's own spread evenly along it.
    const wanted = lines.map((l) => Math.ceil(l.ways.reduce((sum, w) => sum + w.length, 0) / BUS_EVERY)),
      given = lines.map(() => 0);
    let buses = Math.min(
      Math.floor(o.count * BUS_SHARE),
      wanted.reduce((a, b) => a + b, 0),
    );
    while (buses > 0)
      for (const [i, most] of wanted.entries())
        if (buses > 0 && given[i] < most) {
          given[i]++;
          buses--;
        }
    const routes = lines.flatMap((line, i) =>
      Array.from({ length: given[i] }, (_, n) => ({ line, next: Math.floor((n * line.ways.length) / given[i]) })),
    );
    for (let i = 0; i < o.count; i++) {
      const car = {
        life: 0,
        x: [],
        y: [],
        z: [],
        d: [],
        legs: [],
        zones: [],
        body: { at: [], radius: 0, cells: [] },
        claim: { at: [], radius: 0, cells: [] },
        want: { at: [], radius: 0, cells: [] },
        on: false,
      } as unknown as Car;
      if (routes[i]) car.route = { ...routes[i], halts: [], waited: 0 };
      this.cars.push(car);
      this.spawn(car);
    }
  }

  private add(list: Start[], way: Way) {
    list.push({ way, upTo: (list.at(-1)?.upTo ?? 0) + way.length * way.lanes * busy(way.edge.kind) });
  }

  /**
   * A way to start on, longer and busier ones more often. With a place, one of the ways around it: looking all over a
   * whole city would almost never come up with one close enough.
   */
  private somewhere(near?: [x: number, z: number]) {
    let lists = [this.starts];
    if (near) {
      lists = [];
      for (let i = -1; i < 2; i++)
        for (let k = -1; k < 2; k++) {
          const list = this.blocks.get(`${Math.floor(near[0] / FAR) + i},${Math.floor(near[1] / FAR) + k}`);
          if (list) lists.push(list);
        }
    }
    let at = this.random() * lists.reduce((sum, l) => sum + l.at(-1)!.upTo, 0);
    for (const list of lists) {
      const total = list.at(-1)!.upTo;
      if (at >= total) {
        at -= total;
        continue;
      }
      let lo = 0,
        hi = list.length - 1;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (list[m].upTo < at) lo = m + 1;
        else hi = m;
      }
      return list[lo].way;
    }
  }

  /** Tells the traffic what else is on the road; it keeps off it until told otherwise. */
  /**
   * A bus stops as soon as it gently can, outside a junction, for somebody who wants to get off between two stops.
   * It makes for the kerb lane as it does before any stop. Nothing for a car that is no bus of a line.
   */
  pullIn(i: number) {
    const car = this.cars[i],
      route = car?.on ? car.route : undefined;
    if (!route || route.waited) return;
    const from = car.odo + car.speed ** 2 / (2 * BRAKE) + 5,
      next = route.halts[0];
    if (next && next.at < from + SOON) return;
    // Only as far as the path goes yet: a bus with no room for it now is asked again at the next step.
    for (const leg of car.legs) {
      const at = Math.max(from, leg.from + car.model.length + GAP + 4);
      if (at >= leg.to - 3) continue;
      if (!next || at < next.at) route.halts.unshift({ at, first: false });
      return;
    }
  }

  obstacles(list: Obstacle[]) {
    for (const other of this.others) this.bodies.remove(other);
    this.others.length = 0;
    for (const { x, y, z, yaw, speed, length, width } of list) {
      const n = Math.max(1, Math.ceil(length / 1.2)),
        at: number[] = [];
      for (let i = 0; i < n; i++) {
        const f = ((i + 0.5) / n - 0.5) * length;
        at.push(x + Math.sin(yaw) * f, y, z + Math.cos(yaw) * f);
      }
      const body = { at, radius: Math.hypot(width / 2, length / (2 * n)), cells: [] };
      const other = { body, speed, yaw } as unknown as Car;
      this.bodies.add(other);
      this.others.push(other);
    }
  }

  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0;
    return (this.seed >>> 0) / 4294967296;
  }
  private pick<T>(list: T[], weight: (t: T) => number): T {
    let at = this.random() * list.reduce((s, t) => s + weight(t), 0);
    for (const t of list) if ((at -= weight(t)) < 0) return t;
    return list[list.length - 1];
  }

  /** x, y, z at a distance along the car's path. */
  point(car: Car, d: number): Point {
    const { d: ds, x, y, z } = car;
    let lo = 0,
      hi = ds.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (ds[m] < d) lo = m;
      else hi = m;
    }
    const span = ds[hi] - ds[lo],
      f = span ? Math.min(1, Math.max(0, (d - ds[lo]) / span)) : 0;
    return [x[lo] + (x[hi] - x[lo]) * f, y[lo] + (y[hi] - y[lo]) * f, z[lo] + (z[hi] - z[lo]) * f];
  }
  /** Middle of the car and the way it faces. */
  pose(car: Car) {
    const front = this.point(car, car.odo),
      rear = this.point(car, car.odo - car.model.length);
    return {
      x: (front[0] + rear[0]) / 2,
      y: (front[1] + rear[1]) / 2,
      z: (front[2] + rear[2]) / 2,
      yaw: Math.atan2(front[0] - rear[0], front[2] - rear[2]),
    };
  }
  /** Which indicator is on: -1 left, 1 right, 0 none. */
  signal(car: Car) {
    const zone = car.zones[0];
    return zone && zone.from - car.odo < 30 ? zone.side : 0;
  }

  /**
   * Every car on the road as numbers, `WIDTH` of them each: index, life, model, x, y, z, yaw, speed, braking (0 or 1),
   * indicator, doors open (0 or 1), for a bus of a line x, z of the pavement beside its front door (else NaN), and 1
   * for a car of the wedding motorcade, 2 while it honks. In the order of the cars.
   */
  snapshot(): Float64Array<ArrayBuffer> {
    const out: number[] = [];
    for (const [i, car] of this.cars.entries()) {
      if (!car.on) continue;
      const { x, y, z, yaw } = this.pose(car);
      const doors = +!!car.route?.waited;
      // For every bus of a line, moving or not: a rider may be put off between two stops.
      const kerb = car.route ? this.kerb(car, x, z, yaw) : undefined;
      out.push(
        i,
        car.life,
        this.models.indexOf(car.model),
        x,
        y,
        z,
        yaw,
        car.speed,
        +car.braking,
        this.signal(car),
        doors,
        ...(kerb ?? [Number.NaN, Number.NaN]),
        car.convoy ? (this.honks(car) ? 2 : 1) : 0,
      );
    }
    return Float64Array.from(out);
  }

  /** Where a rider of a standing bus is let down: beside its front door, off every road. */
  private kerb(car: Car, x: number, z: number, yaw: number) {
    const spec = VEHICLES[car.model.code.slice(4) as VehicleKey] as VehicleSpec | undefined,
      [from, to] = spec?.doors?.[0] ?? [0, 0],
      along = (from + to) / 2;
    return this.kerbs?.(x + Math.sin(yaw) * along, z + Math.cos(yaw) * along, yaw, car.model.width / 2 + 1);
  }

  private cover(car: Car, odo: number, into: number[]) {
    const { length } = car.model,
      front = this.point(car, odo),
      rear = this.point(car, odo - length),
      n = Math.ceil(length / 1.2);
    into.length = 0;
    // Along the straight body, which in a turn reaches past the two points on the path.
    const chord = Math.hypot(front[0] - rear[0], front[2] - rear[2]) || 1;
    for (let i = 0; i < n; i++) {
      const f = 0.5 + (((i + 0.5) / n - 0.5) * length) / chord;
      into.push(rear[0] + (front[0] - rear[0]) * f, (front[1] + rear[1]) / 2, rear[2] + (front[2] - rear[2]) * f);
    }
    return Math.hypot(car.model.width / 2, length / (2 * n));
  }

  private push(car: Car, [x, y, z]: Point) {
    const n = car.d.length;
    const step = n ? Math.hypot(x - car.x[n - 1], z - car.z[n - 1]) : 0;
    if (n && step < 0.05) return;
    car.d.push(n ? car.d[n - 1] + step : 0);
    car.x.push(x);
    car.y.push(y);
    car.z.push(z);
  }
  private end(car: Car) {
    return car.d[car.d.length - 1];
  }

  /** Appends the lane of `way` to the path, joined to what is there by a curve through the node. */
  private follow(car: Car, way: Way, lane: number) {
    const points = this.roads.lane(way, lane),
      last = car.legs.at(-1);
    if (!points.length) return false;
    if (last) {
      const n = car.d.length,
        [ax, ay, az] = [car.x[n - 1], car.y[n - 1], car.z[n - 1]],
        [bx, by, bz] = points[0],
        u = n > 1 ? this.heading(car, n - 2, n - 1) : [0, 1],
        v = points.length > 1 ? [points[1][0] - bx, points[1][2] - bz] : [bx - ax, bz - az],
        vl = Math.hypot(v[0], v[1]) || 1,
        [vx, vz] = [v[0] / vl, v[1] / vl],
        cross = u[0] * vz - u[1] * vx,
        dot = u[0] * vx + u[1] * vz,
        span = Math.hypot(bx - ax, bz - az);
      // The bend point is where the two lane directions meet; if they hardly do, the middle.
      let t = Math.abs(cross) > 0.2 ? ((bx - ax) * vz - (bz - az) * vx) / cross : span / 2;
      if (!(t > 0 && t < span * 1.5)) t = span / 2;
      const [cx, cz] = [ax + u[0] * t, az + u[1] * t];
      const from = this.end(car),
        steps = Math.max(2, Math.ceil(span / 1.5));
      for (let i = 1; i <= steps; i++) {
        const s = i / steps,
          a = (1 - s) ** 2,
          b = 2 * s * (1 - s),
          c = s * s;
        this.push(car, [a * ax + b * cx + c * bx, ay + (by - ay) * s, a * az + b * cz + c * bz]);
      }
      const angle = Math.atan2(cross, dot);
      const light = this.lightAt(car, last.way.to, ax, az, u, from);
      // In a sharp bend the turning lanes cross as well, so it is taken like a junction.
      if (light || this.roads.junction(last.way.to) || Math.abs(angle) > 0.6) {
        const size = this.end(car) - from;
        // Short of the node where other roads run into this one; but not back into a junction already taken.
        const before = car.zones.at(-1),
          short = this.roads.short(last.way, car.model.width),
          back = before?.held && from - short - before.to < car.model.length + GAP + 2 ? 0 : short;
        const zone: Zone = {
          from: from - 0.5 - back,
          to: this.end(car) + 0.5,
          // 2.5 m/s² sideways in the turn.
          speed: Math.abs(angle) > 0.35 ? Math.max(3, Math.sqrt((2.5 * size) / Math.abs(angle))) : 30,
          // x east, z south: a positive cross product turns to the right.
          // Turning back is to the left, whichever way the rounding of an angle of 180 degrees falls.
          side: Math.cos(angle) < -0.9 ? -1 : angle > 0.5 ? 1 : angle < -0.5 ? -1 : 0,
          major: busy(last.way.edge.kind),
          held: false,
          light,
          at: [],
        };
        // A car that cannot stand between two junctions takes them as one, or it would block the first.
        if (before && !before.held && zone.from - before.to < car.model.length + GAP + 2) {
          before.to = zone.to;
          before.speed = Math.min(before.speed, zone.speed);
          before.side ||= zone.side;
          before.light ??= zone.light;
        } else car.zones.push(zone);
      }
    } else this.push(car, points[0]);
    const from = this.end(car);
    for (const p of points.slice(1)) this.push(car, p);
    car.legs.push({ way, lane, from, to: this.end(car), along: 0 });
    return true;
  }
  private heading(car: Car, i: number, j: number) {
    const dx = car.x[j] - car.x[i],
      dz = car.z[j] - car.z[i],
      l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }

  /** Appends the next way of a bus's line to its path, with the stops on it. */
  private onto(car: Car) {
    const route = car.route!,
      i = route.next % route.line.ways.length,
      way = route.line.ways[i],
      last = car.legs.at(-1),
      // The outer lane, or as far from it as before: a bus that has pulled out goes back by a lane change of its own.
      out = last ? last.way.lanes - 1 - last.lane : 0;
    if (!this.follow(car, way, Math.max(0, way.lanes - 1 - out))) return false;
    route.next = i + 1;
    const leg = car.legs[car.legs.length - 1],
      end = way.length - this.roads.cut(way.to, way.length);
    // From where the lane ends: on a bend a lane is shorter or longer than its road.
    for (const [n, stop] of route.line.stops.entries())
      if (stop.way === i) {
        // And not before the whole bus is out of the junction behind it.
        const clear = Math.min(leg.from + car.model.length + GAP + 4, leg.to - 3);
        route.halts.push({
          at: Math.max(clear, leg.to - Math.max(0, end - stop.at)),
          first: n === (route.line.start ?? 0),
        });
      }
    return true;
  }

  /** Keeps enough path ahead and drops what is far behind. */
  private extend(car: Car) {
    // At most a few dozen pieces at once: roads of no length must not keep this busy for ever.
    for (let n = 0; n < 40 && this.end(car) - car.odo < 120; n++) {
      if (car.route) {
        if (!this.onto(car)) return;
        continue;
      }
      const { convoy } = car;
      if (convoy && convoy.next < convoy.ways.length) {
        const way = convoy.ways[convoy.next++];
        if (!this.follow(car, way, way.lanes - 1)) return;
        if (convoy.next === convoy.ways.length)
          convoy.halt = car.legs[car.legs.length - 1].from + convoy.stop - convoy.n * (car.model.length + GAP + 1.5);
        continue;
      }
      const last = car.legs[car.legs.length - 1];
      let ways = this.roads.onward(last.way);
      // Not down a road kept for a newcomer, where there is another: one who is on it already leaves at the junction,
      // but only to the right, for waiting to turn left it would stand in the newcomer's way.
      // Before the rules of kind, so that a bus takes a narrow street rather than the kept one.
      const kept = this.shut.has(last.way.edge.id);
      const open = ways.filter(
        (w) =>
          !this.shut.has(w.edge.id) &&
          (!kept || this.turn(last.way, w) > 0.5) &&
          (car.model.bus || w.edge.kind !== 'busway'),
      );
      if (open.length) ways = open;
      else if (kept) {
        const on = ways.filter((w) => this.turn(last.way, w) > -0.5);
        if (on.length) ways = on;
      }
      const fits = ways.filter((w) => (car.model.bus ? busy(w.edge.kind) >= 2 : w.edge.kind !== 'busway'));
      if (fits.length) ways = fits;
      else if (!car.model.bus) ways = ways.filter((w) => w.edge.kind !== 'busway');
      if (!ways.length) {
        car.ends = true;
        return;
      }
      const way = this.pick(ways, (w) => busy(w.edge.kind) * w.lanes);
      if (!this.follow(car, way, Math.min(last.lane, way.lanes - 1))) return;
    }
    const behind = car.odo - car.model.length - 10;
    let drop = 0;
    while (car.d[drop + 1] < behind) drop++;
    if (drop > 64) for (const list of [car.d, car.x, car.y, car.z]) list.splice(0, drop);
    while (car.legs.length > 1 && car.legs[1].from < behind) car.legs.shift();
  }

  /** Puts the circles of all held junctions on the claims grid. */
  /** Takes `other`'s junction away from it, if it has waited less than `to` and is not yet too near to stop. */
  private yields(other: Car, to: Car) {
    const zone = other.zones?.find((z) => z.held);
    // Only one that still rolls up to it: it is a stream that starves who waits.
    if (!zone || zone.light || other.speed < 1 || other.waiting >= to.waiting) return false;
    if (zone.from - other.odo < other.speed ** 2 / (2 * BRAKE) + 1) return false;
    for (const z of other.zones) z.held = false;
    this.claim(other);
    return true;
  }

  private claim(car: Car) {
    this.claims.remove(car);
    car.claim.at = car.zones.flatMap((z) => (z.held ? z.at : []));
    car.claim.radius = car.model.width / 2 + 0.25;
    this.claims.add(car);
  }

  /** How `to` leaves the end of `from`, radians: to the right positive. */
  private turn(from: Way, to: Way) {
    const [p, q] = this.roads.lane(from, 0).slice(-2),
      [r, s] = this.roads.lane(to, 0);
    if (!q || !s) return 0;
    // x east, z south: the angle grows clockwise on the map, which is to the driver's right.
    const d = Math.atan2(s[2] - r[2], s[0] - r[0]) - Math.atan2(q[2] - p[2], q[0] - p[0]);
    return Math.atan2(Math.sin(d), Math.cos(d));
  }

  /**
   * A car that has waited long at its junction gives up that way and takes another from there: straight on if it can,
   * else to the right, else to the left.
   */
  private giveUp(car: Car) {
    const k = car.legs.findLastIndex((l) => l.from <= car.odo),
      leg = car.legs[k],
      planned = car.legs[k + 1];
    if (!planned) return;
    const kept = this.shut.has(leg.way.edge.id);
    const cost = (w: Way) => {
      const a = this.turn(leg.way, w);
      return Math.abs(a) + (a < -0.5 ? 10 : 0);
    };
    const [way] = this.roads
      .onward(leg.way)
      .filter((w) => w.edge !== planned.way.edge && w.edge !== leg.way.edge)
      // on a newcomer's road it goes on or turns right: turning left it would wait in that road again
      .filter(
        (w) =>
          (car.model.bus || w.edge.kind !== 'busway') &&
          (kept ? this.turn(leg.way, w) > -0.5 : !this.shut.has(w.edge.id)),
      )
      .sort((a, b) => cost(a) - cost(b));
    if (!way) return;
    // Back to where the turn begins, and on the other way from there.
    let n = car.d.length;
    while (n > 1 && car.d[n - 1] > leg.to) n--;
    for (const list of [car.x, car.y, car.z, car.d]) list.length = n;
    car.legs.length = k + 1;
    car.zones.length = 0;
    car.lit = undefined;
    car.ends = false;
    if (this.follow(car, way, Math.min(leg.lane, way.lanes - 1))) this.extend(car);
  }

  /** Whether the queue `car` stands in starts in or before a junction without lights. */
  private jammed(car: Car) {
    let head = car;
    for (let n = 0; head.by && n < 40; n++) head = head.by;
    // What stands in the way may be no car of ours: a player, another's car.
    const zone = head.zones?.[0];
    return !!zone && !zone.light && zone.from - head.odo < 20 && !head.route?.waited;
  }

  private seen(car: Car, players: [number, number][]) {
    const [x, , z] = this.point(car, car.odo);
    return players.some(([px, pz]) => Math.hypot(px - x, pz - z) < SEEN);
  }

  /** Takes a car off the road; the next step puts it somewhere else. */
  private lift(car: Car) {
    this.bodies.remove(car);
    this.claims.remove(car);
    this.wants.remove(car);
    car.want.at = [];
    car.claim.at.length = 0;
    car.body.at.length = 0;
    car.lit = undefined;
    car.on = false;
  }

  /** Puts a car on a free piece of road. */
  private spawn(car: Car) {
    this.lift(car);
    car.life++;
    car.convoy = undefined;
    const players = this.focus(),
      home = players[Math.floor(this.random() * players.length)],
      route = car.route;
    // A bus starts on its line: the first time at its own place, later anywhere on it.
    const from = !route ? 0 : car.life > 1 ? Math.floor(this.random() * route.line.ways.length) : route.next;
    for (let attempt = 0; attempt < (home && !route ? 8 : 40); attempt++) {
      const way = route ? route.line.ways[(from + attempt) % route.line.ways.length] : this.somewhere(home);
      if (!way) return;
      const model = this.pick(route ? this.buses : this.free, (m) => m.share);
      if (!route && (model.bus ? busy(way.edge.kind) < 2 : way.edge.kind === 'busway')) continue;
      if (!route && this.shut.has(way.edge.id)) continue;
      car.model = model;
      for (const list of [car.x, car.y, car.z, car.d, car.legs, car.zones]) list.length = 0;
      if (route) Object.assign(route, { next: from + attempt, waited: 0, halts: [] });
      const started = route ? this.onto(car) : this.follow(car, way, Math.floor(this.random() * way.lanes));
      if (!started || this.end(car) < model.length + 1) continue;
      car.odo = model.length + this.random() * (this.end(car) - model.length);
      if (route) route.halts = route.halts.filter((h) => h.at > car.odo + GAP);
      const [x, , z] = this.point(car, car.odo);
      if (players.length) {
        const near = Math.min(...players.map(([px, pz]) => Math.hypot(px - x, pz - z)));
        // Far enough not to appear before somebody's eyes, near enough to be seen at all: a bus is wherever its line is.
        if (near < NEAR || (!route && near > FAR)) continue;
        if (!route && this.calm.some(([px, pz, , r]) => Math.hypot(px - x, pz - z) < r + model.length)) continue;
      }
      car.body.radius = this.cover(car, car.odo, car.body.at);
      let free = this.clear(car, car.body.at, car.body.radius);
      for (let d = car.odo - model.length; free && d < car.odo + GAP + 2; d += 1) {
        const [px, py, pz] = this.point(car, d);
        const r = car.body.radius + 0.3;
        free = !this.bodies.hit(px, py, pz, r, car) && !this.claims.hit(px, py, pz, r, car);
      }
      if (!free) continue;
      car.temper = 0.85 + this.random() * 0.25;
      car.speed = 0;
      car.braking = false;
      car.still = car.waiting = car.asked = car.changed = car.bent = 0;
      car.ends = false;
      car.by = undefined;
      car.on = true;
      car.yaw = this.pose(car).yaw;
      this.bodies.add(car);
      this.extend(car);
      return;
    }
    car.body.at.length = 0;
  }

  private clear(car: Car, at: number[], radius: number, past?: (other: Car) => boolean) {
    for (let i = 0; i < at.length; i += 3)
      if (this.bodies.hit(at[i], at[i + 1], at[i + 2], radius, car, past)) return false;
    return true;
  }

  /** The light a car meets at a node: only one that guards what lies ahead, and one for each junction. */
  private lightAt(car: Car, node: string, x: number, z: number, [ux, uz]: number[], at: number) {
    const j = this.roads.lights.get(node);
    if (!j || (car.lit?.j === j && at - car.lit.at < 60)) return undefined;
    // Behind the car: the light at the far side of a junction, which is for who comes the other way.
    const [dx, dz] = [j.x - x, j.z - z];
    if (Math.hypot(dx, dz) > 12 && dx * ux + dz * uz < 0) return undefined;
    car.lit = { j, at };
    return { j, yaw: Math.atan2(ux, uz) };
  }

  /** Whether a car `room` metres before a light has to stop at it. */
  private stops(car: Car, { j, yaw }: { j: Junction; yaw: number }, room: number) {
    const shown = colour(j, yaw, this.time);
    // At yellow who can no longer stop gently drives on.
    return shown === 'red' || (shown === 'yellow' && room > car.speed ** 2 / (2 * BRAKE));
  }

  /**
   * Takes the junction if nobody else is on the way to it, through it or in the room needed behind it. The claim starts at
   * the car, so that nobody is put or steers in between and then waits for the one behind.
   */
  private take(car: Car, zone: Zone) {
    const radius = car.model.width / 2 + 0.25,
      upTo = Math.min(this.end(car), zone.to + car.model.length + GAP),
      at: number[] = [];
    let blocked = false,
      crossed = false;
    for (let d = car.odo + radius; d < upTo + 1; d += STEP) {
      const [x, y, z] = this.point(car, d);
      // The road ahead is full where somebody stands. Who drives through is traffic like any other, which a long-waiting
      // car goes before: held back by it, in a stream it would never say it waits.
      const there = this.bodies.hit(x, y, z, radius, car);
      if (there) {
        if (there.speed < 1) blocked = true;
        else crossed = true;
      }
      // Somebody who has waited longer goes first.
      const first = this.wants.hit(x, y, z, radius, car);
      if (first && first.waiting > car.waiting) crossed = true;
      at.push(x, y, z);
    }
    // Somebody has taken it. A car that has waited long goes before one that can still stop short.
    for (let i = 0; !blocked && i < at.length; i += 3)
      for (let other: Car | undefined; (other = this.claims.hit(at[i], at[i + 1], at[i + 2], radius, car)); )
        if (car.waiting <= TURN_DUE || !this.yields(other, car)) {
          crossed = true;
          break;
        }
    if (blocked || crossed) {
      // Only crossing traffic is held back for it: a full road ahead is no reason to stop the others.
      if (!blocked && car.waiting > TURN_DUE) {
        car.want.at = at;
        car.want.radius = radius;
        this.wants.add(car);
      }
      return false;
    }
    zone.at = at;
    zone.held = true;
    this.claim(car);
    return true;
  }

  /** Free road ahead of the front bumper up to `reach`, and the speed of who is there. */
  private look(car: Car, reach: number): { free: number; lead: number } {
    const radius = car.model.width / 2 + 0.1;
    car.by = undefined;
    // Asked anew every time: who can no longer go must not keep the others waiting.
    if (car.want.at.length) {
      this.wants.remove(car);
      car.want.at = [];
    }
    // A junction is asked for only when it is time to brake for it, or it would stand empty while the car drives up.
    const ask = (car.speed * car.speed) / (2 * BRAKE) + 10;
    for (let d = radius; d < reach + radius; d += STEP) {
      const at = car.odo + d;
      for (const zone of car.zones) {
        if (zone.held || at < zone.from) continue;
        if (zone.from - car.odo > ask) return { free: Number.POSITIVE_INFINITY, lead: 0 };
        const room = zone.from - car.odo;
        if ((zone.light && this.stops(car, zone.light, room)) || !this.take(car, zone))
          return { free: Math.max(0, room), lead: 0 };
      }
      if (at > this.end(car)) return { free: Math.max(0, this.end(car) - car.odo), lead: 0 };
      const [x, y, z] = this.point(car, at);
      // Nor into the way of somebody who has taken a junction.
      const other =
        this.bodies.hit(x, y, z, radius, car) ??
        this.claims.hit(x, y, z, radius, car) ??
        // A player's car is seen as wide as it will be met: a corner of it in a turn would stop a car for good.
        this.bodies.hit(x, y, z, radius + 0.15, car, (o) => !!o.model);
      if (other) {
        car.by = other;
        return { free: d - radius, lead: other.speed * Math.max(0, Math.cos(car.yaw - other.yaw)) };
      }
    }
    return { free: Number.POSITIVE_INFINITY, lead: 0 };
  }

  /**
   * A player has been put down here: whoever stands this close starts somewhere else, or would be inside the player's
   * car.
   */
  vacate(x: number, z: number, length = 4.5, radius = 12) {
    // With somebody else near enough to see, only what would stand inside the vehicle put down goes: the rest stay, not to
    // vanish before their eyes. The one put down is one of the focus.
    if (this.focus().filter(([px, pz]) => Math.hypot(px - x, pz - z) < 150).length > 1) radius = length / 2 + 0.25;
    for (const car of this.cars) {
      if (!car.on) continue;
      const p = this.pose(car);
      if (Math.hypot(p.x - x, p.z - z) < radius + car.model.length / 2) this.spawn(car);
    }
  }

  /**
   * Makes the city quiet around newly come players, until the next call: no new car appears there, those there go where
   * nobody sees them leave (at the start, whoever stands), and the kerb lane is left free. Buses run on: people ride them.
   */
  quiet(calm: Calm[]) {
    this.calm = calm;
    this.shut = new Set(calm.flatMap((c) => c[5] ?? []));
    if (!calm.length) return;
    const players = this.focus();
    for (const car of this.cars) {
      if (!car.on || car.route) continue;
      const { x, z } = this.pose(car);
      const goes = calm.some(([px, pz, yaw, radius, fresh]) => {
        const far = Math.hypot(x - px, z - pz),
          unmet = fresh && car.speed < 0.5,
          behind = (x - px) * Math.sin(yaw) + (z - pz) * Math.cos(yaw) < 0;
        if (far > radius || !(unmet || (behind && far > NEAR))) return false;
        const seen = unmet ? NEAR : WITNESS;
        return !players.some(([ox, oz]) => (ox !== px || oz !== pz) && Math.hypot(ox - x, oz - z) < seen);
      });
      if (goes) this.lift(car);
    }
  }

  private hushed(car: Car) {
    if (!this.calm.length || car.route) return false;
    const [x, , z] = this.point(car, car.odo);
    return this.calm.some(([px, pz, , radius]) => Math.hypot(px - x, pz - z) < radius);
  }

  /** Passes a slower car if the lane beside is free; `to` names the lane for a bus that goes back to the kerb. */
  private overtake(car: Car, to?: number) {
    car.changed = 1; // not again at once, whether it works out or not
    const leg = car.legs.findLast((l) => l.from <= car.odo);
    const change = Math.max(14, car.speed * 2);
    if (!leg || leg.way.lanes < 2 || car.zones.some((z) => z.held || z.from < car.odo + change + 10)) return;
    if (leg.to - car.odo < change + 10) return;
    const along = leg.along + car.odo - leg.from;
    for (const lane of to === undefined ? [leg.lane - 1, leg.lane + 1] : [to]) {
      if (lane < 0 || lane >= leg.way.lanes) continue;
      if (to === undefined && lane === leg.way.lanes - 1 && this.hushed(car)) continue;
      const start = this.roads.cut(leg.way.from, leg.way.length) + along,
        old = this.roads.lane(leg.way, leg.lane, start),
        next = this.roads.lane(leg.way, lane, start);
      if (!old.length || !next.length) continue;
      // From here the path slides over to the other lane.
      const path = slide(old, next, change);
      const radius = car.model.width / 2 + 0.25;
      let free = true,
        last = path[0],
        run = 0;
      for (let i = 1; free && i < path.length && run < change + 15; i++) {
        const [x, y, z] = path[i];
        run += Math.hypot(x - last[0], z - last[2]);
        last = path[i];
        free = !this.bodies.hit(x, y, z, radius, car) && !this.claims.hit(x, y, z, radius, car);
      }
      // Room behind in the other lane for who comes there.
      const [hx, , hz] = this.point(car, car.odo),
        [dx, dz] = [next[1 % next.length][0] - next[0][0], next[1 % next.length][2] - next[0][2]],
        l = Math.hypot(dx, dz) || 1;
      for (let back = 0; free && back < car.model.length + 12; back += 1.2) {
        const [nx, ny, nz] = next[0];
        free = !this.bodies.hit(nx - (dx / l) * back, ny, nz - (dz / l) * back, radius, car);
      }
      if (!free || Math.hypot(path[0][0] - hx, path[0][2] - hz) > 1) continue;
      let keep = 0;
      while (car.d[keep] < car.odo) keep++;
      const here = this.point(car, car.odo);
      for (const list of [car.d, car.x, car.y, car.z]) list.length = keep;
      this.push(car, here);
      for (const p of path.slice(1)) this.push(car, p);
      const { route } = car,
        kept = car.legs.indexOf(leg) + 1,
        end = leg.to;
      // The ways beyond are appended again: a bus goes back in its line by as many.
      if (route) {
        const n = route.line.ways.length;
        route.next = (route.next - (car.legs.length - kept) + n) % n;
      }
      car.legs.length = kept;
      car.zones.length = 0;
      // A light not yet reached is put back with its zone.
      if (car.lit && car.lit.at > car.odo) car.lit = undefined;
      Object.assign(leg, { lane, along, from: car.odo, to: this.end(car) });
      // Stops on this way keep their distance from the end of its lane; those beyond come again with their ways.
      if (route)
        route.halts = route.halts.flatMap((h) =>
          h.at > end ? [] : [{ ...h, at: Math.max(car.odo, h.at + leg.to - end) }],
        );
      car.changed = 6;
      this.extend(car);
      return;
    }
  }
  /**
   * Round a player's car or a player that stands in the way, on the path the car has: out to the side, past, and back.
   * Only where nothing comes. The path keeps its distances, so its junctions, lights and stops stay where they are.
   */
  private around(car: Car, free: number) {
    car.changed = 1;
    const by = car.by,
      leg = car.legs.findLast((l) => l.from <= car.odo);
    if (!by || !leg || car.odo < car.bent) return;
    const {
      lane,
      way: { edge, lanes },
    } = leg;
    // Left of the first lane of a one-way street is the pavement: the lane to the right, if there is room for one.
    const side = (edge.lanes[0] && edge.lanes[1]) || lane > 0 ? 1 : lane < lanes - 1 ? -1 : edge.width < 6 ? 0 : 1;
    if (!side) return;
    const [hx, , hz] = this.point(car, car.odo),
      ramp = Math.max(3, Math.min(RAMP, free - 0.5)),
      aside = side * (car.model.width / 2 + by.body.radius + 0.6);
    // Back in its place once the whole car is past the far end of what stands: of the motorcade, past its leader.
    const stands = this.parked(by) ? this.cars.filter((c) => this.parked(c)).flatMap((c) => c.body.at) : by.body.at;
    const ends = Math.max(
        ...Array.from({ length: stands.length / 3 }, (_, i) => Math.hypot(stands[3 * i] - hx, stands[3 * i + 2] - hz)),
      ),
      from = car.odo,
      to = from + ends + by.body.radius + car.model.length + 1 + ramp;
    if (to > this.end(car)) return;
    const smooth = (f: number) => {
      const t = Math.max(0, Math.min(1, f));
      return t * t * (3 - 2 * t);
    };
    /** The point `d` metres along the path, moved `k` metres to the driver's left. */
    const moved = (d: number, k: number): Point => {
      const [x, y, z] = this.point(car, d),
        [ax, , az] = this.point(car, d - 1),
        [bx, , bz] = this.point(car, d + 1),
        l = Math.hypot(bx - ax, bz - az) || 1;
      // x east, z south.
      return [x + ((bz - az) / l) * k, y, z - ((bx - ax) / l) * k];
    };
    const at = car.d.filter((d) => d > from && d < to);
    for (let d = from; d < to; d += 2) at.push(d);
    at.push(to);
    at.sort((a, b) => a - b);
    const path = at.map((d) => moved(d, aside * Math.min(smooth((d - from) / ramp), smooth((to - d) / ramp))));
    const radius = car.model.width / 2 + 0.25;
    for (const [x, y, z] of path)
      if (this.bodies.hit(x, y, z, radius, car) || this.claims.hit(x, y, z, radius, car)) return;
    // And nobody coming on the other side for a while yet.
    for (let d = to; d < Math.min(to + ONCOMING, this.end(car)); d += 2) {
      const [x, y, z] = moved(d, aside);
      if (this.bodies.hit(x, y, z, radius, car, (o) => o.speed >= 0.3 && Math.cos(o.yaw - car.yaw) > 0.7)) return;
    }
    let i = 0;
    while (car.d[i] < from) i++;
    let j = i;
    while (j < car.d.length && car.d[j] <= to) j++;
    car.d.splice(i, j - i, ...at);
    car.x.splice(i, j - i, ...path.map((p) => p[0]));
    car.y.splice(i, j - i, ...path.map((p) => p[1]));
    car.z.splice(i, j - i, ...path.map((p) => p[2]));
    car.changed = 6;
    car.bent = to;
    // What it holds of a junction lies on the new line too.
    for (const z of car.zones)
      if (z.held)
        for (const [n, d] of at.entries()) if (d >= z.from && d <= z.to + car.model.length) z.at.push(...path[n]);
    this.claim(car);
  }

  /** Standing before the wedding gate: a car of the line may stop a few metres short, behind the one before it. */
  private parked(car: Car | undefined) {
    return !!car?.convoy && car.speed < 0.3 && car.convoy.halt - car.odo < 8;
  }

  /** The motorcade sounds its horns as it comes up to the gate, one over another. */
  private honks(car: Car) {
    const { n, halt } = car.convoy!;
    return car.speed > 0.5 && halt - car.odo < 150 && (this.time * 2 + n) % 3 < 1.7;
  }

  /**
   * Sets the motorcade on its way: cars nobody is looking at, put in line a few hundred metres from the gate. False
   * while that cannot be done: nobody near to see it, or somebody in the way.
   */
  private motorcade() {
    if (this.wayToGate === undefined) this.wayToGate = approach(this.roads) ?? null;
    const plan = this.wayToGate,
      players = this.focus(),
      wanted = this.free.filter((m) => SEDANS.test(m.code)),
      sedans = wanted.length ? wanted : this.free;
    if (!plan || !players.some(([x, z]) => Math.hypot(x - GATE.x, z - GATE.z) < FAR)) return false;
    const off = (car: Car) => {
      if (!car.on) return Number.POSITIVE_INFINITY;
      const [x, , z] = this.point(car, car.odo);
      return Math.min(...players.map(([px, pz]) => Math.hypot(px - x, pz - z)));
    };
    const cars = this.cars
      .filter((c) => !c.route)
      .map((car) => ({ car, off: off(car) }))
      .filter((c) => c.off > WITNESS)
      .sort((a, b) => b.off - a.off)
      .slice(0, CARS);
    if (cars.length < CARS) return false;
    const [way] = plan.ways;
    for (const [n, { car }] of cars.entries()) {
      this.lift(car);
      car.life++;
      // the grandest leads
      car.model = sedans.find((m) => n === 0 && m.code === 'car-malibu') ?? this.pick(sedans, (m) => m.share);
      for (const list of [car.x, car.y, car.z, car.d, car.legs, car.zones]) list.length = 0;
      car.convoy = { n, ways: plan.ways, next: 1, stop: plan.stop, halt: Number.POSITIVE_INFINITY };
      car.odo = (CARS - n) * (car.model.length + GAP + 1.5);
      car.temper = 0.9;
      car.speed = 0;
      car.braking = car.ends = false;
      car.still = car.waiting = car.asked = car.changed = car.bent = 0;
      car.by = car.lit = undefined;
      let free = this.follow(car, way, way.lanes - 1);
      if (free) this.extend(car);
      free &&= this.end(car) > car.odo;
      if (free) {
        car.body.radius = this.cover(car, car.odo, car.body.at);
        const [x, , z] = this.point(car, car.odo);
        free =
          this.clear(car, car.body.at, car.body.radius) &&
          players.every(([px, pz]) => Math.hypot(px - x, pz - z) > NEAR);
      }
      if (!free) {
        // The whole line or none: who was placed goes back to the traffic.
        for (const c of cars.slice(0, n + 1)) {
          this.lift(c.car);
          c.car.convoy = undefined;
        }
        return false;
      }
      car.on = true;
      car.yaw = this.pose(car).yaw;
      this.bodies.add(car);
    }
    return true;
  }

  step(dt: number, time = this.time + dt) {
    // The clock, not `dt`: a late step must not jump over the moment a bus leaves its first stop.
    const before = this.time;
    this.time = time;
    // Who has waited longest, then who comes on the bigger road, gets the junction first.
    const rank = (c: Car) => c.waiting * 2 + (c.zones[0]?.major ?? 0);
    const players = this.focus();
    // The wedding's motorcade, once for each show; it leaves before the guests do.
    const show = showAt('wedding', time * 1000),
      began = show && Math.round(time - show.at);
    if (show && show.at < SETS_OFF && began !== this.wed && this.motorcade()) this.wed = began;
    // Putting many cars at once, as when the first player arrives, is spread over several steps.
    let spawns = SPAWNS,
      passes = PASSES;
    for (const car of [...this.cars].sort((a, b) => rank(b) - rank(a))) {
      if (!car.on) {
        if (spawns-- > 0) this.spawn(car);
        continue;
      }
      if (car.convoy && !(show && show.at < LEAVES)) car.convoy = undefined;
      const { model, convoy } = car,
        leg = car.legs.findLast((l) => l.from <= car.odo) ?? car.legs[0],
        most = model.bus ? 1.2 : 2.5;
      let want = (leg.way.edge.speed / 3.6) * car.temper;
      const zone = car.zones[0];
      if (zone) want = Math.min(want, Math.sqrt(zone.speed ** 2 + 2 * BRAKE * Math.max(0, zone.from - car.odo)));
      want = Math.max(want, 2);
      const route = car.route,
        halt = route?.halts[0],
        // Once its doors are open it stands where it is.
        toHalt = halt
          ? route.waited
            ? 0
            : Math.max(0, halt.at - car.odo)
          : convoy
            ? Math.max(0, convoy.halt - car.odo)
            : Number.POSITIVE_INFINITY;
      // No farther than its next stop: a junction taken beyond it would stand empty while the bus waits.
      const reach = Math.min((car.speed * car.speed) / (2 * BRAKE) + car.speed * HEADWAY + GAP + 6 + PULL_OUT, toHalt);
      let { free, lead } = this.look(car, reach);
      if (toHalt < free) [free, lead] = [toHalt, 0];
      // A player's car or a player standing in the lane, or the motorcade before the gate: it is gone round, from far
      // enough back to get out.
      const blocked =
          !!car.by && car.by.speed < 0.3 && (this.others.includes(car.by) || (!convoy && this.parked(car.by))),
        short = free;
      if (blocked) free = Math.max(0, free - PULL_OUT);
      // The "intelligent driver" rule: pull towards the wished speed, push away from what is ahead.
      const wished =
          GAP + Math.max(0, car.speed * HEADWAY + (car.speed * (car.speed - lead)) / (2 * Math.sqrt(most * BRAKE))),
        gap = Math.max(0.1, free),
        push = free === Number.POSITIVE_INFINITY ? 0 : (wished / gap) ** 2,
        a = Math.max(-HARDEST, most * (1 - (car.speed / want) ** 4 - push));
      car.speed = Math.max(0, car.speed + a * dt);
      // The brake lamps of a standing car are lit: the foot is on the pedal.
      car.braking = a < -1 || car.speed < 0.5;
      const move = Math.min(car.speed * dt, Math.max(0, free - 0.3), this.end(car) - car.odo);
      if (move > 0.001) {
        const body: number[] = [];
        const radius = this.cover(car, car.odo + move, body);
        // Two side by side whose lanes run together would each wait for the other: the one farther along goes, though
        // never into the other itself, as a long one turning would with its tail.
        // Nor for one who waits for this one, or neither would ever move.
        if (
          this.clear(
            car,
            body,
            radius,
            (other) => (behind(other, car) || other.by === car) && !meet(car, body, other, other.body.at),
          )
        ) {
          this.bodies.remove(car);
          car.body.at = body;
          car.body.radius = radius;
          this.bodies.add(car);
          car.odo += move;
          car.yaw = this.pose(car).yaw;
        } else car.speed = 0;
      } else if (free < 0.4) car.speed = 0;

      car.still = car.speed < 0.3 ? car.still + dt : 0;
      car.waiting = car.zones[0] && !car.zones[0].held && car.speed < 1 ? car.waiting + dt : 0;
      if (!car.waiting) car.asked = 0;
      car.changed = Math.max(0, car.changed - dt);
      // At the head of a queue for a junction without lights a car gives its way up after a while, at once if it waits
      // to turn on a newcomer's road.
      const next = car.zones[0];
      if (!route && !convoy && !car.by && next && !next.held && !next.light && next.from - car.odo < 20) {
        const road = car.legs.findLast((l) => l.from <= car.odo)?.way.edge.id;
        // Its wait goes on counting, and with it its turn before those who have waited less.
        if (car.waiting > car.asked + (next.side && road && this.shut.has(road) ? 1 : GIVE_UP)) {
          car.asked = car.waiting;
          this.giveUp(car);
        }
      }
      if (route && halt && car.speed < 0.3 && halt.at - car.odo < GAP + 1.5) {
        route.waited += dt;
        car.still = 0;
        car.braking = true;
        // From the first stop buses leave by the timetable.
        const due = !halt.first || Math.floor(time / EVERY) > Math.floor(before / EVERY);
        if (route.waited >= DWELL && due) {
          route.halts.shift();
          route.waited = 0;
        }
      }
      const slower = !route && lead < want * 0.6 && free < reach && car.speed > 1;
      if (convoy) {
        // It keeps its lane and goes round only what stands in it, and it is never taken off the road for standing.
        car.still = 0;
        if (!car.changed && blocked && passes-- > 0) this.around(car, short);
      } else if (!car.changed && (slower || blocked) && passes-- > 0) {
        this.overtake(car);
        // No lane to change into from here: round it on the path it has, junction or no junction.
        if (blocked && car.changed <= 1) this.around(car, short);
      }
      // A bus that has pulled out goes back to the kerb as soon as there is room.
      // shortcut: if the kerb lane stays taken as far as the stop, it opens its doors from the lane it is in.
      else if (route && !car.changed && leg.lane < leg.way.lanes - 1 && car.speed > 1 && passes-- > 0)
        this.overtake(car, leg.way.lanes - 1);
      else if (!car.changed && leg.lane && leg.lane === leg.way.lanes - 1 && car.speed > 1 && this.hushed(car))
        if (passes-- > 0) this.overtake(car, leg.lane - 1);

      while (car.zones[0] && car.odo - model.length > car.zones[0].to) {
        if (car.zones.shift()!.held) this.claim(car);
      }
      this.extend(car);

      if (car.ends && this.end(car) - car.odo < GAP + 1) this.spawn(car);
      else if (
        ((car.still > PATIENCE || (car.still > HOPELESS && !route && this.jammed(car))) &&
          (car.still > FOREVER || !this.seen(car, players))) ||
        (car.still > DEADLOCK && car.by?.by === car)
      ) {
        this.stuck++;
        this.spawn(car);
      } else if (players.length && !route && !convoy) {
        const [x, , z] = this.point(car, car.odo);
        if (players.every(([px, pz]) => Math.hypot(px - x, pz - z) > FAR + 50) && spawns-- > 0) this.spawn(car);
      }
    }
  }
}

/**
 * A path that starts on `from` and is on `to` after `over` metres. Both are lanes of one road from the same place, with
 * the same corners; they are split alike, so that a point of one always goes with the point beside it.
 */
export function slide(from: Point[], to: Point[], over: number): Point[] {
  const old = (i: number) => from[Math.min(i, from.length - 1)],
    between = (a: Point, b: Point, f: number): Point => [
      a[0] + (b[0] - a[0]) * f,
      a[1] + (b[1] - a[1]) * f,
      a[2] + (b[2] - a[2]) * f,
    ];
  /** The point `d` metres along: partly across from `q` to `p`. */
  const across = (p: Point, q: Point, d: number): Point => {
    const f = Math.min(1, d / over),
      s = f * f * (3 - 2 * f);
    return [q[0] + (p[0] - q[0]) * s, p[1], q[2] + (p[2] - q[2]) * s];
  };
  const out = [across(to[0], from[0], 0)];
  let d = 0;
  for (let i = 1; i < to.length; i++) {
    const size = Math.hypot(to[i][0] - to[i - 1][0], to[i][2] - to[i - 1][2]);
    // Close points only near the change: a road can go on for kilometres. The free-lane check looks at the points of the
    // path, as far as 15 m past the change.
    for (let m = 2; m < size && d + m < over + 17; m += 2)
      out.push(across(between(to[i - 1], to[i], m / size), between(old(i - 1), old(i), m / size), d + m));
    d += size;
    out.push(across(to[i], old(i), d));
  }
  return out;
}
