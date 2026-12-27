// The shortest way through the street graph, quickly enough to be asked for in the middle of a tick. Three points in
// four lie between just two others, so the search goes from junction to junction, through a hierarchy made once when
// the streets are read (contract.ts).
import { contract, createHeap } from './contract.ts';

/** The neighbours of node i are to[head[i]] up to to[head[i + 1] - 1]. */
export interface Adjacency {
  head: Int32Array;
  to: Int32Array;
}
/** The graph in typed arrays, as the whole city has some hundreds of thousands of points. */
export interface Graph extends Adjacency {
  x: Float64Array;
  z: Float64Array;
  /** Height, NaN where none is known. */
  y: Float64Array;
  /** Length of each edge. */
  metres: Float64Array;
}
/** Where a way may begin: the point of a street a car is at, and how far the node ahead of it still is. */
export interface Start {
  node: number;
  metres: number;
  x: number;
  z: number;
  y: number;
}

/** Edges sorted by the node they leave; `order` says which of the given ones each is. */
export function edges(nodes: number, from: ArrayLike<number>, to: ArrayLike<number>) {
  const head = new Int32Array(nodes + 1);
  for (let i = 0; i < from.length; i++) head[from[i] + 1]++;
  for (let i = 0; i < nodes; i++) head[i + 1] += head[i];
  const next = head.slice();
  const sorted = new Int32Array(from.length);
  const order = new Int32Array(from.length);
  for (let i = 0; i < from.length; i++) {
    const at = next[from[i]]++;
    sorted[at] = to[i];
    order[at] = i;
  }
  return { head, to: sorted, order };
}

/**
 * The way from the best of the starts to a node. `back` is the graph turned round. The same arrays serve every
 * search: `asked` tells which entries are this search's.
 */
export function router(g: Graph, back: Adjacency, prepare: boolean) {
  const nodes = g.x.length;
  const length = (a: number, b: number) => Math.hypot(g.x[b] - g.x[a], g.z[b] - g.z[a]);
  const has = (a: Adjacency, i: number, n: number) => {
    for (let e = a.head[i]; e < a.head[i + 1]; e++) if (a.to[e] === n) return true;
    return false;
  };

  /** An end, a crossing or a change of direction: anywhere a driver may do other than go on. */
  const junction = new Uint8Array(nodes);
  for (let i = 0; i < nodes; i++) {
    const near: number[] = [];
    for (const a of [g, back]) {
      for (let e = a.head[i]; e < a.head[i + 1]; e++) if (!near.includes(a.to[e])) near.push(a.to[e]);
    }
    const [p, q] = near;
    const through = (a: number, b: number) => has(back, i, a) && has(g, i, b) && !has(g, i, a) && !has(back, i, b);
    const twoWay = () => has(g, i, p) && has(g, i, q) && has(back, i, p) && has(back, i, q);
    if (near.length !== 2 || !(twoWay() || through(p, q) || through(q, p))) junction[i] = 1;
  }

  /** From `u` to its neighbour `v` and on while there is but one way, to a junction or till `stop` says so. */
  const follow = (a: Adjacency, u: number, v: number, stop?: (node: number, metres: number) => boolean) => {
    let prev = u;
    let at = v;
    let metres = length(u, v);
    while (!stop?.(at, metres) && !junction[at]) {
      let e = a.head[at];
      while (a.to[e] === prev) e++;
      metres += length(at, a.to[e]);
      prev = at;
      at = a.to[e];
    }
    return { at, prev, metres };
  };

  // A ring with no junction on it gets one, or a walk round it would never end.
  const passed = new Uint8Array(nodes);
  const walkFrom = (u: number) => {
    for (let e = g.head[u]; e < g.head[u + 1]; e++) {
      follow(g, u, g.to[e], (n) => {
        passed[n] = 1;
        return false;
      });
    }
  };
  for (let i = 0; i < nodes; i++) if (junction[i]) walkFrom(i);
  for (let i = 0; i < nodes; i++) {
    if (junction[i] || passed[i]) continue;
    junction[i] = 1;
    walkFrom(i);
  }

  // The graph of junctions: an edge is a whole run between two of them, kept by the node it sets off through.
  const id = new Int32Array(nodes);
  const place: number[] = [];
  for (let i = 0; i < nodes; i++) if (junction[i]) id[i] = place.push(i) - 1;
  const froms: number[] = [];
  const tos: number[] = [];
  const longs: number[] = [];
  const vias: number[] = [];
  place.forEach((u, j) => {
    for (let e = g.head[u]; e < g.head[u + 1]; e++) {
      const end = follow(g, u, g.to[e]);
      if (end.at === u) continue; // a run back to where it began is on no shortest way
      froms.push(j);
      tos.push(id[end.at]);
      longs.push(end.metres);
      vias.push(g.to[e]);
    }
  });
  const count = place.length;
  const h = contract(count, froms, tos, longs, prepare);

  // Two searches in one: a node's entry 2j is the way to it from the car, 2j + 1 the way from it to the target.
  const heap = createHeap();
  const dist = new Float64Array(2 * count);
  const by = new Int32Array(2 * count);
  const asked = new Uint32Array(2 * count);
  let search = 0;

  return (starts: Start[], target: number, most = Number.POSITIVE_INFINITY) => {
    search++;
    heap.clear();
    let best = Number.POSITIVE_INFINITY;
    /** The way found goes through no junction, when the target is on the very run a start is on. */
    let direct: { start: number; toward: number } | undefined;
    const seeds: { node: number; metres: number; start: number; toward: number }[] = [];
    starts.forEach((s, start) => {
      const hit = (metres: number, toward: number) => {
        if (s.metres + metres >= best) return;
        best = s.metres + metres;
        direct = { start, toward };
      };
      if (s.node === target) hit(0, -1);
      else if (junction[s.node]) seeds.push({ node: s.node, metres: s.metres, start, toward: -1 });
      else {
        for (let e = g.head[s.node]; e < g.head[s.node + 1]; e++) {
          const toward = g.to[e];
          let met = false;
          const end = follow(g, s.node, toward, (n, metres) => {
            if (n === target) {
              hit(metres, toward);
              met = true;
            }
            return met;
          });
          if (!met) seeds.push({ node: end.at, metres: s.metres + end.metres, start, toward });
        }
      }
    });

    /** The junctions the target is reached from, how far it is from each, and the node to set off through. */
    const goals: { node: number; metres: number; toward: number }[] = [];
    if (junction[target]) goals.push({ node: target, metres: 0, toward: -1 });
    else {
      for (let e = back.head[target]; e < back.head[target + 1]; e++) {
        const end = follow(back, target, back.to[e]);
        goals.push({ node: end.at, metres: end.metres, toward: end.prev });
      }
    }

    let meet = -1;
    /** Takes this way to an entry if it is the shortest so far: `how` is the edge, or -1 - the seed or goal. */
    const reach = (i: number, metres: number, how: number) => {
      if (asked[i] === search && metres >= dist[i]) return;
      asked[i] = search;
      dist[i] = metres;
      by[i] = how;
      heap.push(metres, i);
      if (asked[i ^ 1] === search && metres + dist[i ^ 1] < best) {
        best = metres + dist[i ^ 1];
        meet = i >> 1;
        direct = undefined;
      }
    };
    seeds.forEach((s, i) => {
      reach(2 * id[s.node], s.metres, -1 - i);
    });
    goals.forEach((o, i) => {
      reach(2 * id[o.node] + 1, o.metres, -1 - i);
    });
    // Both climb; a side has nothing left to find once its nearest is farther than the best way met.
    while (heap.size && heap.key < best && heap.key <= most) {
      const key = heap.key;
      const i = heap.pop();
      if (key > dist[i]) continue;
      const [j, side] = [i >> 1, i & 1];
      const climb = side ? h.down : h.up;
      const over = side ? h.up : h.down;
      const next = side ? h.from : h.to;
      const behind = side ? h.to : h.from;
      // Reached more cheaply from higher up: nothing through it by this way can be shortest.
      let stalled = false;
      for (let k = over.head[j]; !stalled && k < over.head[j + 1]; k++) {
        const e = over.edge[k];
        const n = 2 * behind[e] + side;
        stalled = asked[n] === search && dist[n] + h.long[e] < key;
      }
      if (stalled) continue;
      for (let k = climb.head[j]; k < climb.head[j + 1]; k++) {
        const e = climb.edge[k];
        reach(2 * next[e] + side, key + h.long[e], e);
      }
    }
    if (best === Number.POSITIVE_INFINITY || best > most) return undefined;

    // The points passed, run by run.
    const route: number[] = [];
    const run = (u: number, v: number, until = -1) =>
      follow(g, u, v, (n) => {
        route.push(n);
        return n === until;
      });
    let start: Start;
    if (direct) {
      start = starts[direct.start];
      route.push(start.node);
      if (direct.toward >= 0) run(start.node, direct.toward, target);
    } else {
      // Back down to the start it came from, and on down to the goal.
      const taken: number[] = [];
      let j = meet;
      for (; by[2 * j] >= 0; j = h.from[by[2 * j]]) taken.push(by[2 * j]);
      const seed = seeds[-1 - by[2 * j]];
      taken.reverse();
      for (j = meet; by[2 * j + 1] >= 0; j = h.to[by[2 * j + 1]]) taken.push(by[2 * j + 1]);
      const goal = goals[-1 - by[2 * j + 1]];
      start = starts[seed.start];
      route.push(start.node);
      if (seed.toward >= 0) run(start.node, seed.toward);
      // Shortcuts opened into the runs they stand for, in order.
      const stack = taken.reverse();
      while (stack.length) {
        const e = stack.pop()!;
        if (h.first[e] >= 0) stack.push(h.second[e], h.first[e]);
        else run(place[h.from[e]], vias[e]);
      }
      if (goal.toward >= 0) run(goal.node, goal.toward, target);
    }
    const line: number[] = [];
    const heights: number[] = [];
    if (Math.hypot(start.x - g.x[route[0]], start.z - g.z[route[0]]) > 0.5) {
      line.push(start.x, start.z);
      heights.push(start.y);
    }
    for (const n of route) {
      line.push(g.x[n], g.z[n]);
      heights.push(g.y[n]);
    }
    return heights.some(Number.isNaN) ? { metres: best, line } : { metres: best, line, heights };
  };
}
