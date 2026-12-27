/**
 * The streets as a graph: jobs pick their places on it and the server measures the way, so a client cannot.
 * Jobs see only `Streets`, so the lines they come from can change: the prototype file today, the city's road graph next.
 */

/** A street as one line: x, z, x, z, ... in metres. Streets meet where they share a point. */
export interface Road {
  line: number[];
  /** Driven only from the first point towards the last. */
  oneWay?: boolean;
}
export type Point = [x: number, z: number];
export interface Way {
  metres: number;
  /** x, z, x, z, ... from start to end. */
  line: number[];
}
/** All a job needs to know of the streets. */
export interface Streets {
  /** A random place a car may stop, between `near` and `far` metres from (x, z). */
  pick(x: number, z: number, near: number, far: number, random: () => number): Point | undefined;
  /** The way by road between the stopping places nearest to two points; undefined when there is none. */
  way(from: Point, to: Point): Way | undefined;
}

/** Stopping places are kept in squares of this side, metres. */
const CELL = 128;
/** Farther than this from any street there is no street. */
const LOST = 40 * CELL;

interface Graph {
  x: number[];
  z: number[];
  next: [node: number, metres: number][][];
}

function build(roads: Road[]): Graph {
  const g: Graph = { x: [], z: [], next: [] };
  const ids = new Map<string, number>();
  const node = (x: number, z: number) => {
    const key = `${Math.round(x * 10)},${Math.round(z * 10)}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = g.x.push(x) - 1;
      g.z.push(z);
      g.next.push([]);
      ids.set(key, id);
    }
    return id;
  };
  for (const { line, oneWay } of roads) {
    let last = -1;
    for (let i = 0; i + 1 < line.length; i += 2) {
      const at = node(line[i], line[i + 1]);
      if (last >= 0 && last !== at) {
        const metres = Math.hypot(g.x[at] - g.x[last], g.z[at] - g.z[last]);
        g.next[last].push([at, metres]);
        if (!oneWay) g.next[at].push([last, metres]);
      }
      last = at;
    }
  }
  return g;
}

/**
 * The biggest part in which every point can reach every other by the rules of the road (Kosaraju). Job places come
 * only from here, so that there is always a way there and back and nobody is sent into a dead end of one-way streets.
 */
function mainPart(g: Graph): number[] {
  const back: number[][] = g.x.map(() => []);
  g.next.forEach((edges, from) => {
    for (const [to] of edges) back[to].push(from);
  });
  const seen = new Uint8Array(g.x.length);
  const finished: number[] = [];
  for (let start = 0; start < g.x.length; start++) {
    if (seen[start]) continue;
    seen[start] = 1;
    const stack = [start];
    const tried = [0];
    while (stack.length) {
      const top = stack.length - 1;
      const edge = g.next[stack[top]][tried[top]++];
      if (!edge) {
        finished.push(stack.pop()!);
        tried.pop();
      } else if (!seen[edge[0]]) {
        seen[edge[0]] = 1;
        stack.push(edge[0]);
        tried.push(0);
      }
    }
  }
  let best: number[] = [];
  const taken = new Uint8Array(g.x.length);
  for (let k = finished.length - 1; k >= 0; k--) {
    if (taken[finished[k]]) continue;
    taken[finished[k]] = 1;
    const part = [finished[k]];
    for (let i = 0; i < part.length; i++) {
      for (const from of back[part[i]]) {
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

/** The shortest way between two points of the graph (A*). */
function shortest(g: Graph, from: number, to: number): Way | undefined {
  const left = (i: number) => Math.hypot(g.x[i] - g.x[to], g.z[i] - g.z[to]);
  const dist = new Map<number, number>([[from, 0]]);
  const prev = new Map<number, number>();
  const heap: [number, number][] = [[left(from), from]];
  const closed = new Set<number>();
  const push = (item: [number, number]) => {
    let i = heap.push(item) - 1;
    for (let up = (i - 1) >> 1; i > 0 && heap[up][0] > item[0]; i = up, up = (i - 1) >> 1) heap[i] = heap[up];
    heap[i] = item;
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      for (let c = 1; c < heap.length; i = c, c = 2 * c + 1) {
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[c][0] >= last[0]) break;
        heap[i] = heap[c];
      }
      heap[i] = last;
    }
    return top;
  };
  while (heap.length) {
    const [, at] = pop();
    if (at === to) {
      const line = [g.x[to], g.z[to]];
      for (let i = prev.get(to); i !== undefined; i = prev.get(i)) line.unshift(g.x[i], g.z[i]);
      return { metres: dist.get(to)!, line };
    }
    if (closed.has(at)) continue;
    closed.add(at);
    for (const [next, metres] of g.next[at]) {
      const d = dist.get(at)! + metres;
      if (d < (dist.get(next) ?? Number.POSITIVE_INFINITY)) {
        dist.set(next, d);
        prev.set(next, at);
        push([d + left(next), next]);
      }
    }
  }
  return undefined;
}

/** `Streets` made of lines. shortcut: turn restrictions are not kept; add them when a job route must obey signs. */
export function streetsOf(roads: Road[]): Streets {
  const g = build(roads);
  const cells = new Map<string, number[]>();
  for (const i of mainPart(g)) {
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
      const a = nearest(from);
      const b = nearest(to);
      return a < 0 || b < 0 ? undefined : shortest(g, a, b);
    },
  };
}
