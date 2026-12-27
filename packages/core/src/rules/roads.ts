/**
 * The streets as a graph: jobs pick their places on it and the server measures the way, so a client cannot.
 * Jobs see only `Streets`, so the lines they come from can change: the prototype file today, the city's road graph next.
 */

import { type Adjacency, edges, type Graph, router, type Start } from './router.ts';

/** A street as one line: x, z, x, z, ... in metres. Streets meet where they share a point. */
export interface Road {
  line: number[];
  /** Height of each point, m. Left out where the ground is flat. */
  y?: number[];
  /** Driven only from the first point towards the last. */
  oneWay?: boolean;
}
export type Point = [x: number, z: number];
export interface Way {
  metres: number;
  /** x, z, x, z, ... from start to end. */
  line: number[];
  /** Height of the road at each point of the line, where the streets carry heights: a bridge is above the ground. */
  heights?: number[];
}
/** All a job needs to know of the streets. */
export interface Streets {
  /** A random place a car may stop, between `near` and `far` metres from (x, z). */
  pick(x: number, z: number, near: number, far: number, random: () => number): Point | undefined;
  /** The way by road between the stopping places nearest to two points; undefined when there is none. */
  way(from: Point, to: Point): Way | undefined;
  /** Height of the street at the stopping place nearest to a point; undefined where the streets carry none. */
  height?(at: Point): number | undefined;
}

/** A road's height may differ this much, m, from the straight piece between the points kept. */
const BEND = 0.2;

/**
 * Junctions are only at the ends of a city road, so the points between, laid every few metres, may be thinned: not
 * where the height bends, or the straight piece would run under the deck of a ramp.
 */
function thinned(line: ArrayLike<number>, y?: ArrayLike<number>): number[] {
  const kept = [0];
  for (let i = 1; i < line.length / 2 - 1; i++) {
    const last = kept[kept.length - 1];
    const far = (k: number) => Math.hypot(line[2 * k] - line[2 * last], line[2 * k + 1] - line[2 * last + 1]);
    /** Whether going straight on to the next point would leave the road's height behind. */
    const bends = () => {
      if (!y) return false;
      const rise = (y[i + 1] - y[last]) / (far(i + 1) || 1);
      for (let k = last + 1; k <= i; k++) if (Math.abs(y[k] - y[last] - rise * far(k)) > BEND) return true;
      return false;
    };
    if (far(i) >= 30 || bends()) kept.push(i);
  }
  kept.push(line.length / 2 - 1);
  return kept;
}

/** The drivable streets of the whole city from the graph of the map team: lines in metres, lanes along and against them. */
export function cityRoads(
  roads: { drive: boolean; lanes: [number, number]; line: ArrayLike<number>; y?: ArrayLike<number> }[],
): Road[] {
  return roads.flatMap(({ drive, lanes: [along, against], line, y }) => {
    if (!drive) return [];
    const kept = thinned(line, y);
    // Driven only against the way it is drawn: turned round.
    if (!along) kept.reverse();
    const road: Road = { line: kept.flatMap((i) => [line[2 * i], line[2 * i + 1]]) };
    if (y) road.y = kept.map((i) => y[i]);
    if (!(along && against)) road.oneWay = true;
    return [road];
  });
}

/** Stopping places are kept in squares of this side, metres. */
const CELL = 128;
/** Farther than this from any street there is no street. */
const LOST = 40 * CELL;

function build(roads: Road[]): Graph {
  const x: number[] = [];
  const z: number[] = [];
  const y: number[] = [];
  const ids = new Map<number, number>();
  const node = (px: number, pz: number, py = Number.NaN) => {
    // Points closer than a tenth of a metre are one. The city is far narrower than the 200 km this allows.
    const key = Math.round(px * 10) * 4_000_000 + Math.round(pz * 10);
    let id = ids.get(key);
    if (id === undefined) {
      id = x.push(px) - 1;
      z.push(pz);
      y.push(py);
      ids.set(key, id);
    }
    return id;
  };
  const from: number[] = [];
  const to: number[] = [];
  for (const { line, y: heights, oneWay } of roads) {
    let last = -1;
    for (let i = 0; i + 1 < line.length; i += 2) {
      const at = node(line[i], line[i + 1], heights?.[i / 2]);
      if (last >= 0 && last !== at) {
        from.push(last);
        to.push(at);
        if (!oneWay) {
          from.push(at);
          to.push(last);
        }
      }
      last = at;
    }
  }
  const sorted = edges(x.length, from, to);
  const metres = new Float64Array(from.length);
  sorted.order.forEach((i, at) => {
    metres[at] = Math.hypot(x[to[i]] - x[from[i]], z[to[i]] - z[from[i]]);
  });
  const points = { x: Float64Array.from(x), z: Float64Array.from(z), y: Float64Array.from(y) };
  return { ...points, head: sorted.head, to: sorted.to, metres };
}

/**
 * The biggest part in which every point can reach every other by the rules of the road (Kosaraju). Job places come
 * only from here, so that there is always a way there and back and nobody is sent into a dead end of one-way streets.
 */
function mainPart(g: Graph, back: Adjacency): number[] {
  const nodes = g.x.length;
  const seen = new Uint8Array(nodes);
  const finished: number[] = [];
  for (let start = 0; start < nodes; start++) {
    if (seen[start]) continue;
    seen[start] = 1;
    const stack = [start];
    const tried = [g.head[start]];
    while (stack.length) {
      const top = stack.length - 1;
      const e = tried[top]++;
      if (e >= g.head[stack[top] + 1]) {
        finished.push(stack.pop()!);
        tried.pop();
      } else if (!seen[g.to[e]]) {
        seen[g.to[e]] = 1;
        stack.push(g.to[e]);
        tried.push(g.head[g.to[e]]);
      }
    }
  }
  let best: number[] = [];
  const taken = new Uint8Array(nodes);
  for (let k = finished.length - 1; k >= 0; k--) {
    if (taken[finished[k]]) continue;
    taken[finished[k]] = 1;
    const part = [finished[k]];
    for (let i = 0; i < part.length; i++) {
      for (let e = back.head[part[i]]; e < back.head[part[i] + 1]; e++) {
        const from = back.to[e];
        if (!taken[from]) {
          taken[from] = 1;
          part.push(from);
        }
      }
    }
    if (part.length > best.length) best = part;
  }
  return best;
}

/** `Streets` made of lines. shortcut: turn restrictions are not kept; add them when a job route must obey signs. */
export function streetsOf(roads: Road[], prepare = false): Streets {
  const g = build(roads);
  const sources = new Int32Array(g.to.length);
  for (let i = 0; i < g.x.length; i++) sources.fill(i, g.head[i], g.head[i + 1]);
  const back = edges(g.x.length, g.to, sources);
  const cells = new Map<string, number[]>();
  const part = mainPart(g, back);
  const shortest = router(g, back, prepare);
  const inMain = new Uint8Array(g.x.length);
  for (const i of part) inMain[i] = 1;
  /** The longest piece between two points: how far round a car a street passing it may have its ends. */
  let longest = 0;
  for (const i of part) {
    for (let e = g.head[i]; e < g.head[i + 1]; e++) {
      if (inMain[g.to[e]] && g.metres[e] > longest) longest = g.metres[e];
    }
  }
  for (const i of part) {
    const key = `${Math.floor(g.x[i] / CELL)}:${Math.floor(g.z[i] / CELL)}`;
    const cell = cells.get(key);
    if (cell) cell.push(i);
    else cells.set(key, [i]);
  }
  const each = (x: number, z: number, reach: number, f: (node: number, metres: number) => void) => {
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
      for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) {
        for (const n of cells.get(`${i}:${j}`) ?? []) f(n, Math.hypot(g.x[n] - x, g.z[n] - z));
      }
    }
  };
  const nearest = ([x, z]: Point) => {
    let best = -1;
    let far = Number.POSITIVE_INFINITY;
    // A wider square each time, until what is found cannot be beaten from outside it.
    for (let reach = CELL; reach <= LOST && !(far <= reach); reach *= 2) {
      each(x, z, reach, (n, metres) => {
        if (metres < far) {
          best = n;
          far = metres;
        }
      });
    }
    return best;
  };
  /**
   * Where a car at a point joins the network: the nearest street, not the nearest node, which may be on the
   * carriageway across. A two-way street is joined in both directions, a one-way one only forwards.
   */
  const join = ([px, pz]: Point) => {
    const node = nearest([px, pz]);
    let starts: Start[] = [];
    if (node < 0) return starts;
    let best = Number.POSITIVE_INFINITY;
    each(px, pz, Math.hypot(g.x[node] - px, g.z[node] - pz) + longest, (a) => {
      for (let e = g.head[a]; e < g.head[a + 1]; e++) {
        const [b, m] = [g.to[e], g.metres[e]];
        if (!inMain[b]) continue;
        const [dx, dz] = [g.x[b] - g.x[a], g.z[b] - g.z[a]];
        const t = Math.max(0, Math.min(1, ((px - g.x[a]) * dx + (pz - g.z[a]) * dz) / (m * m)));
        const [x, z] = [g.x[a] + dx * t, g.z[a] + dz * t];
        const off = Math.hypot(px - x, pz - z);
        if (off < best - 0.5) {
          best = off;
          starts = [];
        }
        if (off <= best + 0.5) starts.push({ node: b, metres: m * (1 - t), x, z, y: g.y[a] + (g.y[b] - g.y[a]) * t });
      }
    });
    return starts;
  };
  return {
    pick(x, z, near, far, random) {
      // By squares first: a ride picks its end among a few hundred thousand places, too many to list each time.
      const found: number[][] = [];
      let total = 0;
      for (let i = Math.floor((x - far) / CELL); i <= Math.floor((x + far) / CELL); i++) {
        for (let j = Math.floor((z - far) / CELL); j <= Math.floor((z + far) / CELL); j++) {
          const cell = cells.get(`${i}:${j}`);
          if (cell) total += found[found.push(cell) - 1].length;
        }
      }
      const inRing = (n: number) => {
        const metres = Math.hypot(g.x[n] - x, g.z[n] - z);
        return metres >= near && metres <= far;
      };
      // Any place of those squares, again and again until one lies in the ring: each place there is equally likely.
      for (let attempt = 0; attempt < 40 && total; attempt++) {
        let k = Math.floor(random() * total);
        for (const cell of found) {
          if (k < cell.length) {
            if (inRing(cell[k])) return [g.x[cell[k]], g.z[cell[k]]];
            break;
          }
          k -= cell.length;
        }
      }
      // A ring with hardly anything in it: then list what there is.
      const all = found.flat().filter(inRing);
      const n = all[Math.floor(random() * all.length)];
      return n === undefined ? undefined : [g.x[n], g.z[n]];
    },
    way(from, to) {
      const starts = join(from);
      const goal = nearest(to);
      return !starts.length || goal < 0 ? undefined : shortest(starts, goal);
    },
    height(at) {
      const n = nearest(at);
      return n < 0 || Number.isNaN(g.y[n]) ? undefined : g.y[n];
    },
  };
}
