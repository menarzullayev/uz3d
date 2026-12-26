/** The streets as a graph: jobs pick their places on it and the server measures the way, so a client cannot. */

/** A street as one line: x, z, x, z, ... in metres. Streets meet where they share a point. */
export interface Road {
  line: number[];
}
export interface Graph {
  x: number[];
  z: number[];
  next: [node: number, metres: number][][];
  /** The points of the biggest connected part: job places come only from here, so there is always a way. */
  main: number[];
}
export interface Way {
  metres: number;
  /** x, z, x, z, ... from start to end. */
  line: number[];
}

export function roadGraph(roads: Road[]): Graph {
  const g: Graph = { x: [], z: [], next: [], main: [] };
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
  for (const { line } of roads) {
    let last = -1;
    for (let i = 0; i + 1 < line.length; i += 2) {
      const at = node(line[i], line[i + 1]);
      if (last >= 0 && last !== at) {
        const metres = Math.hypot(g.x[at] - g.x[last], g.z[at] - g.z[last]);
        // shortcut: every street runs both ways; take one-way streets from TileLogic lanes when the map team ships it.
        g.next[last].push([at, metres]);
        g.next[at].push([last, metres]);
      }
      last = at;
    }
  }
  const seen = new Uint8Array(g.x.length);
  for (let start = 0; start < g.x.length; start++) {
    if (seen[start]) continue;
    const part = [start];
    seen[start] = 1;
    for (let i = 0; i < part.length; i++) {
      for (const [to] of g.next[part[i]]) {
        if (!seen[to]) {
          seen[to] = 1;
          part.push(to);
        }
      }
    }
    if (part.length > g.main.length) g.main = part;
  }
  return g;
}

/** The point of the main network closest to a place, or -1 when there are no streets. */
export function nearest(g: Graph, x: number, z: number): number {
  // shortcut: looks at every point; add a grid when the whole city is loaded and offers show up in the profile.
  let best = -1;
  let far = Number.POSITIVE_INFINITY;
  for (const i of g.main) {
    const d = (g.x[i] - x) ** 2 + (g.z[i] - z) ** 2;
    if (d < far) {
      far = d;
      best = i;
    }
  }
  return best;
}

/** The shortest way between two points of the graph (A*). */
export function wayBetween(g: Graph, from: number, to: number): Way | undefined {
  if (!g.next[from] || !g.next[to]) return undefined;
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
