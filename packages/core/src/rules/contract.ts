// A contraction hierarchy: junctions are taken out of the graph one by one, the least needed first, and where a
// shortest way ran through one a shortcut is left in its place. A search then only ever climbs towards the junctions
// taken out later, from both ends, and looks at a few hundred instead of tens of thousands. Lengths are exact.

/** A binary heap of items by key, in two arrays that grow as needed. */
export function createHeap() {
  let keys = new Float64Array(1024);
  let items = new Int32Array(1024);
  let size = 0;
  return {
    get size() {
      return size;
    },
    /** The smallest key; only when not empty. */
    get key() {
      return keys[0];
    },
    clear() {
      size = 0;
    },
    push(key: number, item: number) {
      if (size === keys.length) {
        const [k, i] = [keys, items];
        keys = new Float64Array(2 * size);
        items = new Int32Array(2 * size);
        keys.set(k);
        items.set(i);
      }
      let i = size++;
      for (let up = (i - 1) >> 1; i > 0 && keys[up] > key; i = up, up = (i - 1) >> 1) {
        keys[i] = keys[up];
        items[i] = items[up];
      }
      keys[i] = key;
      items[i] = item;
    },
    pop() {
      const top = items[0];
      const key = keys[--size];
      const item = items[size];
      let i = 0;
      for (let c = 1; c < size; i = c, c = 2 * c + 1) {
        if (c + 1 < size && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= key) break;
        keys[i] = keys[c];
        items[i] = items[c];
      }
      keys[i] = key;
      items[i] = item;
      return top;
    },
  };
}

/**
 * The hierarchy of a directed graph of `count` nodes. The edges given come first and keep their numbers; a shortcut
 * stands for the edges `first` then `second`, a given edge has `first` -1. Without `prepare` nothing is taken out: a
 * search then climbs through everything from the start and only waits at the goals, which is plain Dijkstra and costs
 * nothing to set up.
 */
export function contract(count: number, froms: number[], tos: number[], lengths: number[], prepare: boolean) {
  const from = froms.slice();
  const to = tos.slice();
  const long = lengths.slice();
  const first = froms.map(() => -1);
  const second = froms.map(() => -1);
  /** The edges of the graph that is left: out of and into each node. */
  const outs: number[][] = Array.from({ length: count }, () => []);
  const ins: number[][] = Array.from({ length: count }, () => []);
  from.forEach((f, e) => {
    if (f === to[e]) return;
    outs[f].push(e);
    ins[to[e]].push(e);
  });

  const heap = createHeap();
  const dist = new Float64Array(count);
  const asked = new Uint32Array(count);
  let search = 0;
  /** Ways from `source` that do not pass `without`, no longer than `far`, looking at `most` nodes at most. */
  const witness = (source: number, without: number, far: number, most: number) => {
    search++;
    heap.clear();
    asked[source] = search;
    dist[source] = 0;
    heap.push(0, source);
    for (let n = 0; heap.size && heap.key <= far && n < most; n++) {
      const key = heap.key;
      const at = heap.pop();
      if (key > dist[at]) continue;
      for (const e of outs[at]) {
        const next = to[e];
        const metres = dist[at] + long[e];
        if (next === without || (asked[next] === search && metres >= dist[next])) continue;
        asked[next] = search;
        dist[next] = metres;
        heap.push(metres, next);
      }
    }
  };
  /** The shortcuts that taking `v` out calls for, as pairs of edges. */
  const needed = (v: number, most: number) => {
    const pairs: [number, number][] = [];
    for (const a of ins[v]) {
      const u = from[a];
      let far = 0;
      for (const b of outs[v]) if (to[b] !== u && long[b] > far) far = long[b];
      if (!far && !outs[v].some((b) => to[b] !== u)) continue;
      witness(u, v, long[a] + far, most);
      for (const b of outs[v]) {
        const w = to[b];
        if (w !== u && !(asked[w] === search && dist[w] <= long[a] + long[b])) pairs.push([a, b]);
      }
    }
    return pairs;
  };

  const gone = new Int32Array(count);
  const level = new Int32Array(count);
  // Few shortcuts for the edges taken away, and spread evenly: neighbours of what is gone wait, and tall stacks too.
  const weight = (v: number) => 4 * (needed(v, 40).length - ins[v].length - outs[v].length) + 2 * gone[v] + level[v];
  const order = createHeap();
  for (let v = 0; prepare && v < count; v++) order.push(weight(v), v);
  const done = new Uint8Array(count);
  /** Edges from a node to those taken out after it, and into it from them. */
  const up: number[][] = prepare ? new Array(count) : outs;
  const down: number[][] = prepare ? new Array(count) : Array.from({ length: count }, () => []);
  while (order.size) {
    const v = order.pop();
    if (done[v]) continue;
    const now = weight(v);
    if (order.size && now > order.key) {
      order.push(now, v);
      continue;
    }
    done[v] = 1;
    for (const [a, b] of needed(v, 200)) {
      const [u, w, metres] = [from[a], to[b], long[a] + long[b]];
      if (outs[u].some((e) => to[e] === w && long[e] <= metres)) continue;
      const e = from.push(u) - 1;
      to.push(w);
      long.push(metres);
      first.push(a);
      second.push(b);
      outs[u].push(e);
      ins[w].push(e);
    }
    up[v] = outs[v];
    down[v] = ins[v];
    const beside = new Set<number>();
    for (const e of outs[v]) beside.add(to[e]);
    for (const e of ins[v]) beside.add(from[e]);
    for (const n of beside) {
      outs[n] = outs[n].filter((e) => to[e] !== v);
      ins[n] = ins[n].filter((e) => from[e] !== v);
      gone[n]++;
      level[n] = Math.max(level[n], level[v] + 1);
    }
  }

  const packed = (lists: number[][]) => {
    const head = new Int32Array(count + 1);
    for (let v = 0; v < count; v++) head[v + 1] = head[v] + lists[v].length;
    const edge = new Int32Array(head[count]);
    for (let v = 0; v < count; v++) edge.set(lists[v], head[v]);
    return { head, edge };
  };
  return {
    from: Int32Array.from(from),
    to: Int32Array.from(to),
    long: Float64Array.from(long),
    first: Int32Array.from(first),
    second: Int32Array.from(second),
    up: packed(up),
    down: packed(down),
  };
}
