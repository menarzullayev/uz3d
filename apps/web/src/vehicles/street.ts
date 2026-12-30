// The first scene's street: cars driving the real roads round the place, lamps lit, stopping at red, so that the city
// lives before the server's traffic is there. They are told as the server tells its own (Remote), so they are drawn,
// lit and run into like them. When the server's traffic comes near, no new ones set off, and these drive out of sight.
import { Flag, type TileLogic } from '@uz3d/core';
import { STREET_PAINTS } from '@uz3d/core/physics/paints';
import { plateFor } from '@uz3d/core/physics/plates';
import { colour, type Junction, junctions } from '@uz3d/core/physics/signals';
import { LIFT } from '@uz3d/core/physics/terrain';
import { rideOf, type VehicleKey } from '@uz3d/core/physics/vehicles';
import type { Remote } from '../net/index.ts';

type TileRoad = TileLogic['roads'][number];
export type Way = Pick<TileRoad, 'id' | 'nodes' | 'line' | 'y' | 'width' | 'lanes' | 'speed'>;
/** A lane to drive from end to end. */
export interface Lane {
  /** x, y, z of every point, the way one drives. */
  p: number[];
  /** Metres from the start to every point. */
  at: number[];
  length: number;
  /** Where to stop for a light (m from the start). */
  lights: { at: number; j: Junction; yaw: number }[];
  /** m/s. */
  speed: number;
}
export interface Point {
  x: number;
  z: number;
}

/** A road driven one way. */
interface Edge {
  way: Way;
  forward: boolean;
  from: string;
  to: string;
  /** x, y, z, the way one drives. */
  p: number[];
}

const REACH = 220,
  /** Roads this near the place get cars, m. */
  NEAR = 90,
  /** The stop line, this far before the junction's node, m. */
  STOP = 9;

function edges(ways: Iterable<Way>): Edge[] {
  const out: Edge[] = [];
  for (const way of ways) {
    const p: number[] = [];
    for (let i = 0; i < way.y.length; i++) p.push(way.line[2 * i], way.y[i] + LIFT, way.line[2 * i + 1]);
    const [a, b] = way.nodes;
    if (way.lanes[0]) out.push({ way, forward: true, from: a, to: b, p });
    if (way.lanes[1]) {
      const back: number[] = [];
      for (let i = way.y.length - 1; i >= 0; i--) back.push(...p.slice(3 * i, 3 * i + 3));
      out.push({ way, forward: false, from: b, to: a, p: back });
    }
  }
  return out;
}
/** The heading over the last or first piece of a line. */
const heading = (p: number[], end: boolean) => {
  const i = end ? p.length - 3 : 3;
  return Math.atan2(p[i] - p[i - 3], p[i + 2] - p[i - 1]);
};
const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const long = (p: number[]) => {
  let sum = 0;
  for (let i = 3; i < p.length; i += 3) sum += Math.hypot(p[i] - p[i - 3], p[i + 2] - p[i - 1]);
  return sum;
};
/** How near a line comes to a place, seen from above. */
function distance(p: number[], { x, z }: Point) {
  let best = Infinity;
  for (let i = 3; i < p.length; i += 3) {
    const [ax, az, dx, dz] = [p[i - 3], p[i - 1], p[i] - p[i - 3], p[i + 2] - p[i - 1]],
      t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx - x, az + t * dz - z));
  }
  return best;
}
/** The road gone on with, straight on as far as it can, `REACH` metres. */
function follow(start: Edge, map: Map<string, Edge[]>, ahead: boolean) {
  const out: Edge[] = [],
    been = new Set([start.way.id]);
  let now = start,
    gone = 0;
  while (gone < REACH) {
    let best: Edge | undefined,
      bend = 0.8;
    for (const e of map.get(ahead ? now.to : now.from) ?? []) {
      if (been.has(e.way.id)) continue;
      const b = ahead
        ? turn(heading(e.p, false), heading(now.p, true))
        : turn(heading(e.p, true), heading(now.p, false));
      if (b < bend) [best, bend] = [e, b];
    }
    if (!best) break;
    out.push(best);
    been.add(best.way.id);
    gone += long(best.p);
    now = best;
  }
  return ahead ? out : out.reverse();
}

/** The lane `n` of a road, counted from the middle of a two-way one: a point's place moved to the driver's right, m. */
const offset = ({ way, forward }: Edge, n: number) => {
  const [mine, other] = forward ? way.lanes : [way.lanes[1], way.lanes[0]],
    wide = way.width / (mine + other);
  return (Math.min(n, mine - 1) + 0.5) * wide - (other ? 0 : way.width / 2);
};

function lane(route: Edge[], n: number, lights: Map<string, Junction>): Lane {
  const p: number[] = [],
    ends: { at: number; node: string; yaw: number }[] = [];
  let gone = 0;
  for (const e of route) {
    const side = offset(e, n),
      count = e.p.length / 3;
    for (let i = 0; i < count; i++) {
      // the right of the line here: across the pieces before and after the point
      const [a, b] = [3 * Math.max(0, i - 1), 3 * Math.min(count - 1, i + 1)],
        [dx, dz] = [e.p[b] - e.p[a], e.p[b + 2] - e.p[a + 2]],
        l = Math.hypot(dx, dz) || 1,
        [x, y, z] = [e.p[3 * i] - (dz / l) * side, e.p[3 * i + 1], e.p[3 * i + 2] + (dx / l) * side];
      if (p.length) {
        const step = Math.hypot(x - p[p.length - 3], z - p[p.length - 1]);
        if (step < 0.05) continue;
        gone += step;
      }
      p.push(x, y, z);
    }
    ends.push({ at: gone, node: e.to, yaw: heading(e.p, true) });
  }
  const at = [0];
  for (let i = 3; i < p.length; i += 3) at.push(at[at.length - 1] + Math.hypot(p[i] - p[i - 3], p[i + 2] - p[i - 1]));
  return {
    p,
    at,
    length: gone,
    lights: ends.flatMap(({ at, node, yaw }) => {
      const j = lights.get(node);
      return j && at > STOP ? [{ at: at - STOP, j, yaw }] : [];
    }),
    speed: Math.min(...route.map((e) => e.way.speed), 50) / 3.6,
  };
}

/** Where a car `s` metres along a lane is, and which way it looks. */
export function pose({ p, at }: Lane, s: number) {
  let i = 1;
  while (i < at.length - 1 && at[i] < s) i++;
  const t = Math.max(0, Math.min(1, (s - at[i - 1]) / (at[i] - at[i - 1] || 1))),
    a = 3 * (i - 1),
    b = 3 * i;
  return {
    x: p[a] + (p[b] - p[a]) * t,
    y: p[a + 1] + (p[b + 1] - p[a + 1]) * t,
    z: p[a + 2] + (p[b + 2] - p[a + 2]) * t,
    yaw: Math.atan2(p[b] - p[a], p[b + 2] - p[a + 2]),
  };
}

/** Where a lane passes nearest to a point: how far along it that is, and how far off it the point lies, m. */
function beside({ p, at }: Lane, { x, z }: Point) {
  let s = 0,
    off = Number.POSITIVE_INFINITY;
  for (let i = 1; i < at.length; i++) {
    const a = 3 * (i - 1),
      [dx, dz] = [p[a + 3] - p[a], p[a + 5] - p[a + 2]],
      t = Math.max(0, Math.min(1, ((x - p[a]) * dx + (z - p[a + 2]) * dz) / (dx * dx + dz * dz || 1))),
      far = Math.hypot(x - p[a] - dx * t, z - p[a + 2] - dz * t);
    if (far < off) [s, off] = [at[i - 1] + (at[i] - at[i - 1]) * t, far];
  }
  return { s, off };
}

/** The lanes of the streets round `spot` that stay clear of what must not be driven through. */
export function lanesNear(
  ways: Way[],
  marked: Iterable<string>,
  spot: Point,
  clear: (x: number, z: number) => boolean,
) {
  const all = edges(ways),
    from = new Map<string, Edge[]>(),
    to = new Map<string, Edge[]>();
  for (const e of all) {
    from.set(e.from, [...(from.get(e.from) ?? []), e]);
    to.set(e.to, [...(to.get(e.to) ?? []), e]);
  }
  const lights = junctions(ways, marked),
    used = new Set<string>(),
    out: Lane[] = [];
  const near = all
    .map((e) => ({ e, far: distance(e.p, spot) }))
    .filter(({ far }) => far < NEAR)
    // the widest and nearest first: the avenue before its side streets
    .sort((a, b) => b.e.way.width - a.e.way.width || a.far - b.far);
  for (const { e } of near) {
    if (used.has(`${e.way.id} ${e.forward}`) || e.way.width < 5) continue;
    const route = [...follow(e, to, false), e, ...follow(e, from, true)];
    for (const q of route) used.add(`${q.way.id} ${q.forward}`);
    for (let n = 0; n < (e.forward ? e.way.lanes[0] : e.way.lanes[1]); n++) {
      const l = lane(route, n, lights);
      if (l.length < 120) continue;
      let free = true;
      for (let s = 0; free && s < l.length; s += 2) {
        const q = pose(l, s);
        free = clear(q.x, q.z);
      }
      if (free) out.push(l);
    }
  }
  return out;
}

interface Car {
  lane: Lane;
  s: number;
  v: number;
  /** What it wants to drive, m/s. */
  top: number;
  kind: string;
  paint: number;
  id: number;
  braking: boolean;
}
export interface Street {
  /** A tile has come (`tile`) or gone. */
  tile(key: string, x: number, z: number, tile?: Pick<TileLogic, 'roads' | 'signals'>): void;
  /** A frame: `t` is the shared clock in s; the player's car is driven behind; once `over`, the cars seen no more go. */
  step(
    dt: number,
    t: number,
    player: Point | undefined,
    over: boolean,
    seen: (x: number, z: number) => boolean,
    /** The server's cars, once the line is there. */
    theirs?: readonly (Point & { yaw: number })[],
    /** The picture of the place: the cars are in it, and stand. */
    still?: boolean,
  ): void;
  /** As the server tells of its cars. */
  cars(): Remote[];
}

/** A small repeatable dice, so that pictures of the scene show the same street. */
const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export function createStreet(
  spot: Point,
  clear: (x: number, z: number) => boolean,
  /** The vehicles that may drive by, with how often each is seen in the city. */
  kinds: { kind: string; share: number }[],
  count: number,
): Street {
  const tiles = new Map<string, { ways: Way[]; signals: string[] }>(),
    random = dice(20261230),
    total = kinds.reduce((a, k) => a + k.share, 0);
  let cars: Car[] = [],
    /** Seconds since the last tile came: the streets are laid once no more are coming. */
    quiet = 0,
    laid = false;
  const car = (lane: Lane, s: number, n: number): Car => {
    let r = random() * total;
    const kind = (kinds.find((k) => (r -= k.share) <= 0) ?? kinds[0]).kind,
      top = lane.speed * (0.7 + random() * 0.3);
    return {
      lane,
      s,
      v: top,
      top,
      kind,
      paint: STREET_PAINTS[Math.floor(random() * STREET_PAINTS.length)],
      id: 1_000_000_000 + n,
      braking: false,
    };
  };
  let stands = false;
  const lay = () => {
    const ways = new Map<string, Way>(),
      signals: string[] = [];
    for (const t of tiles.values()) {
      for (const w of t.ways) ways.set(w.id, w);
      signals.push(...t.signals);
    }
    const lanes = lanesNear([...ways.values()], signals, spot, clear);
    // the near streets are looked at: they get the most cars
    const weights = lanes.map((l) => l.length / (1 + distance(l.p, spot) / 20)),
      sum = weights.reduce((a, w) => a + w, 0);
    let n = 0;
    for (const [k, l] of lanes.entries()) {
      const many = Math.max(1, Math.round((count * weights[k]) / sum));
      for (let i = 0; i < many && n < count; i++)
        cars.push(car(l, ((i + 0.2 + random() * 0.6) / many) * l.length, n++));
    }
    // the streets round the spot may come after others: with no lane yet, try again when the next tile has come
    if (lanes.length) laid = true;
    else quiet = Number.NEGATIVE_INFINITY;
  };
  return {
    tile(key, x, z, tile) {
      if (tile)
        tiles.set(key, {
          ways: tile.roads.map((w) => ({ ...w, line: w.line.map((v, i) => v + (i % 2 ? z : x)) })),
          signals: tile.signals,
        });
      else tiles.delete(key);
      quiet = 0;
    },
    step(real, t, player, over, seen, theirs = [], still = false) {
      // the streets are laid while everything stands too, or cars would pop up when it starts to move
      quiet += real;
      stands = still;
      const dt = still ? 0 : real;
      if (!laid && !over && tiles.size && quiet > 0.5) lay();
      const at = cars.map((c) => pose(c.lane, c.s)),
        // the server's cars are in the way as well as one another
        ahead = [...at, ...theirs],
        passes = new Map<Lane, ReturnType<typeof beside>>(),
        gone = new Set<Car>();
      for (const [i, c] of cars.entries()) {
        const { lane } = c,
          here = at[i],
          [sin, cos] = [Math.sin(here.yaw), Math.cos(here.yaw)];
        let want = c.top;
        /** Something to stop behind, `d` metres ahead, keeping `room`. */
        const behind = (d: number, room: number) => {
          want = Math.min(want, Math.max(0, (d - room) * 0.6));
        };
        // whoever goes the same way just ahead, on whichever lane: ways into one road share it
        for (const [j, q] of ahead.entries()) {
          const [dx, dz] = [q.x - here.x, q.z - here.z],
            forward = dx * sin + dz * cos;
          if (j === i || forward > 40 || Math.abs(dx * cos - dz * sin) > 2 || Math.cos(q.yaw - here.yaw) < 0.7)
            continue;
          // of two in one spot, one yields
          if (forward > 0.3 || (forward > -0.3 && (cars[j]?.id ?? 0) < c.id)) behind(forward, 7);
        }
        const light = lane.lights.find((l) => l.at > c.s - 0.5);
        if (light && colour(light.j, light.yaw, t) !== 'green') {
          const d = light.at - c.s;
          // one too near to stop drives on
          if (d > (c.v * c.v) / 9) want = Math.min(want, Math.sqrt(5 * Math.max(0, d - 0.5)));
          else if (c.v < 1) want = 0;
        }
        /** As far as this frame may take it, whatever its brakes can do. */
        let reach = Number.POSITIVE_INFINITY;
        if (player) {
          // measured along the lane, so that what stands beside a bend is not taken for something in the way
          let near = passes.get(lane);
          if (!near) passes.set(lane, (near = beside(lane, player)));
          const forward = near.s - c.s;
          if (near.off < 2.8 && forward > 0 && forward < 30) {
            // nobody queues behind the player: unseen, it sets off again from the start of its lane
            const start = pose(lane, 0);
            if (seen(here.x, here.z)) {
              behind(forward, 9);
              reach = Math.max(0, forward - 5.5);
            } else if (!over && !seen(start.x, start.z) && Math.hypot(player.x - start.x, player.z - start.z) > 40) {
              c.s = 0;
              continue;
            } else gone.add(c);
          }
        }
        c.braking = want < c.v - 0.6;
        c.v += Math.max(-7 * dt, Math.min(2.5 * dt, want - c.v));
        // one that finds the player closer than it can brake in stops short of them at once
        const go = Math.min(c.v * dt, reach);
        if (go < c.v * dt) c.v = 0;
        c.s += go;
        if (c.s >= lane.length) {
          const start = pose(lane, 0);
          // none sets off again on top of the player
          if (over || (player && Math.hypot(player.x - start.x, player.z - start.z) < 20)) gone.add(c);
          else c.s -= lane.length;
        } else if (over && !seen(here.x, here.z)) gone.add(c);
      }
      if (gone.size) cars = cars.filter((c) => !gone.has(c));
    },
    cars() {
      return cars.map((c) => {
        const { x, y, z, yaw } = pose(c.lane, c.s);
        return {
          id: c.id,
          x,
          y: y + rideOf(c.kind as VehicleKey),
          z,
          yaw,
          // or its wheels would turn where it stands
          speed: stands ? 0 : c.v,
          flags: Flag.Lights | (c.braking ? Flag.Brake : 0),
          look: {
            id: c.id,
            name: '',
            kind: 'traffic',
            model: `car-${c.kind}`,
            paint: c.paint,
            plate: plateFor(c.id),
          },
        } as Remote;
      });
    },
  };
}
