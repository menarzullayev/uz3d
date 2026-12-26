/**
 * Heights for the roads. Ordinary roads lie on the ground; a bridge spans the straight line between its ends, goes at
 * least a clearance above whatever it crosses, and the roads joined to it climb with a limited grade; tunnels mirror it.
 */
import type { Edge } from './graph.ts';

export const SPACING = 8;
export const GRADE = 0.06;
/** Footways climb by stairs. */
export const WALK_GRADE = 0.3;
/** Deck to road surface below: 4.5 m free height and 1 m of structure. */
export const CLEARANCE = 5.5;
/** The same over people only. */
export const WALK_CLEARANCE = 3.5;
export const clearance = (below: Edge) => (below.drive ? CLEARANCE : WALK_CLEARANCE);

export interface Road extends Edge {
  /** Height of every point of the line. */
  y: number[];
}

/** Points no further apart than the spacing, so that the road follows the ground between the mapped nodes. */
export function densify(line: number[], spacing = SPACING): number[] {
  const out = [line[0], line[1]];
  for (let i = 2; i < line.length; i += 2) {
    const [x0, z0, x1, z1] = [line[i - 2], line[i - 1], line[i], line[i + 1]];
    const parts = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / spacing));
    for (let k = 1; k <= parts; k++) out.push(x0 + ((x1 - x0) * k) / parts, z0 + ((z1 - z0) * k) / parts);
  }
  return out.map((v) => Math.round(v * 100) / 100);
}

/** A small priority queue: the entry with the highest key comes out first. */
function heap() {
  const items: [number, number][] = [];
  const swap = (i: number, j: number) => ([items[i], items[j]] = [items[j], items[i]]);
  return {
    push(key: number, value: number) {
      items.push([key, value]);
      for (let i = items.length - 1; i && items[i][0] > items[(i - 1) >> 1][0]; i = (i - 1) >> 1) swap(i, (i - 1) >> 1);
    },
    pop(): [number, number] | undefined {
      const top = items[0];
      const last = items.pop();
      if (!items.length || !last) return top;
      items[0] = last;
      for (let i = 0; ; ) {
        let big = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < items.length && items[c][0] > items[big][0]) big = c;
        if (big === i) return top;
        swap(i, big);
        i = big;
      }
    },
  };
}

export interface Crossing {
  /** Index of the road above and below, and of the segment of each. */
  over: number;
  overAt: number;
  under: number;
  underAt: number;
  /** Position along the two segments, 0..1. */
  t: number;
  u: number;
}

const ends = (r: Edge): [string, number, number][] => [
  [r.a, r.line[0], r.line[1]],
  [r.b, r.line[r.line.length - 2], r.line[r.line.length - 1]],
];

/** Places where a road passes over another one without meeting it. */
export function crossings(roads: Edge[]): Crossing[] {
  const CELL = 64;
  const grid = new Map<string, [number, number][]>();
  const cells = (l: number[], i: number) => {
    const out: string[] = [];
    for (let x = Math.floor(Math.min(l[i], l[i + 2]) / CELL); x <= Math.floor(Math.max(l[i], l[i + 2]) / CELL); x++)
      for (
        let z = Math.floor(Math.min(l[i + 1], l[i + 3]) / CELL);
        z <= Math.floor(Math.max(l[i + 1], l[i + 3]) / CELL);
        z++
      )
        out.push(`${x},${z}`);
    return out;
  };
  // Only roads at another level than the ground can be above or below anything.
  const special = roads.flatMap((r, id) => (r.layer ? [id] : []));
  for (const id of special) {
    const l = roads[id].line;
    for (let i = 0; i + 3 < l.length; i += 2)
      for (const key of cells(l, i)) {
        const list = grid.get(key);
        if (list) list.push([id, i / 2]);
        else grid.set(key, [[id, i / 2]]);
      }
  }
  const out: Crossing[] = [];
  const seen = new Set<string>();
  roads.forEach((b, id) => {
    const l = b.line;
    for (let i = 0; i + 3 < l.length; i += 2)
      for (const key of cells(l, i))
        for (const [other, seg] of grid.get(key) ?? []) {
          const a = roads[other];
          if (a.layer === b.layer) continue;
          const j = seg * 2;
          const [px, pz, rx, rz] = [a.line[j], a.line[j + 1], a.line[j + 2] - a.line[j], a.line[j + 3] - a.line[j + 1]];
          const [sx, sz] = [l[i + 2] - l[i], l[i + 3] - l[i + 1]];
          const d = rx * sz - rz * sx;
          if (Math.abs(d) < 1e-9) continue;
          const t = ((l[i] - px) * sz - (l[i + 1] - pz) * sx) / d;
          const u = ((l[i] - px) * rz - (l[i + 1] - pz) * rx) / d;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          // Where the two meet at a shared node they do not cross; elsewhere they still may.
          const meet = ends(a).some(
            ([node, x, z]) => (node === b.a || node === b.b) && Math.hypot(px + rx * t - x, pz + rz * t - z) < 0.5,
          );
          if (meet) continue;
          const above = a.layer > b.layer;
          const c: Crossing = above
            ? { over: other, overAt: seg, under: id, underAt: i / 2, t, u }
            : { over: id, overAt: i / 2, under: other, underAt: seg, t: u, u: t };
          // Meeting at a point of the line finds both segments beside it: once is enough.
          const name = `${c.over}/${c.under}@${Math.round(px + rx * t)},${Math.round(pz + rz * t)}`;
          if (!seen.has(name)) {
            seen.add(name);
            out.push(c);
          }
        }
  });
  return out;
}

export function lift(
  edges: Edge[],
  ground: (x: number, z: number) => number,
): { roads: Road[]; crossings: Crossing[] } {
  const roads: Road[] = edges.map((e) => ({ ...e, line: densify(e.line), y: [] }));
  // One vertex for every point; roads meeting at a node share it.
  const floor: number[] = [];
  // Neighbour, distance along the road, whether cars drive there.
  const next: [number, number, boolean][][] = [];
  const paved: boolean[] = [];
  const nodes = new Map<string, number>();
  const vertex = (x: number, z: number) => {
    floor.push(ground(x, z));
    next.push([]);
    return floor.length - 1;
  };
  const of = roads.map((r) => {
    const n = r.line.length / 2;
    const ids: number[] = [];
    for (let i = 0; i < n; i++) {
      const node = i === 0 ? r.a : i === n - 1 ? r.b : undefined;
      let v = node === undefined ? undefined : nodes.get(node);
      v ??= vertex(r.line[2 * i], r.line[2 * i + 1]);
      if (node !== undefined) nodes.set(node, v);
      ids.push(v);
      if (r.drive) paved[v] = true;
      if (i) {
        const d = Math.hypot(r.line[2 * i] - r.line[2 * i - 2], r.line[2 * i + 1] - r.line[2 * i - 1]);
        next[ids[i - 1]].push([v, d, r.drive]);
        next[v].push([ids[i - 1], d, r.drive]);
      }
    }
    return ids;
  });
  const y = floor.slice();

  // Bridges and tunnels: every connected group spans from where it leaves the ground to where it returns.
  for (const kind of ['bridge', 'tunnel'] as const) {
    const inside = new Set<number>();
    const links = new Map<number, [number, number][]>();
    const outside = new Set<number>();
    roads.forEach((r, i) => {
      const ids = of[i];
      if (!r[kind]) {
        for (const v of ids) outside.add(v);
        return;
      }
      for (let k = 1; k < ids.length; k++) {
        const d = Math.hypot(r.line[2 * k] - r.line[2 * k - 2], r.line[2 * k + 1] - r.line[2 * k - 1]);
        for (const [a, b] of [
          [ids[k - 1], ids[k]],
          [ids[k], ids[k - 1]],
        ]) {
          inside.add(a);
          const list = links.get(a);
          if (list) list.push([b, d]);
          else links.set(a, [[b, d]]);
        }
      }
    });
    const done = new Set<number>();
    for (const start of inside) {
      if (done.has(start)) continue;
      const group = [start];
      done.add(start);
      for (let i = 0; i < group.length; i++)
        for (const [to] of links.get(group[i])!)
          if (!done.has(to)) {
            done.add(to);
            group.push(to);
          }
      // Stairs that join a bridge in the middle do not hold it down: only its tips are ends.
      const ends = group.filter((v) => outside.has(v) && links.get(v)!.length === 1);
      if (ends.length < 2) continue;
      // Weighted by the inverse path distance to every end: a straight ramp between two of them.
      const sum = new Map<number, [number, number]>();
      for (const end of ends) {
        const dist = new Map([[end, 0]]);
        const queue = heap();
        queue.push(0, end);
        for (let top = queue.pop(); top; top = queue.pop()) {
          const [key, v] = top;
          if (-key > dist.get(v)!) continue;
          for (const [to, d] of links.get(v)!) {
            const far = -key + d;
            if (far < (dist.get(to) ?? Infinity)) {
              dist.set(to, far);
              queue.push(-far, to);
            }
          }
        }
        for (const [v, d] of dist) {
          const weight = 1 / Math.max(d, 1e-3);
          const [h, w] = sum.get(v) ?? [0, 0];
          sum.set(v, [h + floor[end] * weight, w + weight]);
        }
      }
      for (const v of group) if (!ends.includes(v)) y[v] = sum.get(v)![0] / sum.get(v)![1];
    }
  }

  const cross = crossings(roads);
  // Push decks up and tunnels down where they cross, then let the joined roads climb or descend to meet them.
  // What is added to the profile fades with distance; on a hill the hill's own slope stays.
  const profile = y.slice();
  const climb = (seeds: Set<number>, sign: 1 | -1) => {
    const queue = heap();
    for (const v of seeds) queue.push(sign * y[v], v);
    for (let top = queue.pop(); top; top = queue.pop()) {
      const [key, v] = top;
      if (key < sign * y[v]) continue;
      for (const [to, d, cars] of next[v]) {
        // A footbridge's stairs never lift the street they start from.
        if (!cars && paved[to]) continue;
        const added = y[v] - profile[v] - sign * (cars ? GRADE : WALK_GRADE) * d;
        const h = profile[to] + added;
        if (sign * added > 0 && sign * h > sign * y[to] + 1e-3) {
          y[to] = h;
          queue.push(sign * h, to);
        }
      }
    }
  };
  const require = (sign: 1 | -1) => {
    // Climbing roads can lift the lower side of another crossing, so look again a few times.
    for (let pass = 0; pass < 3; pass++) {
      const seeds = new Set<number>();
      for (const c of cross) {
        const moving = sign > 0 ? c.over : c.under;
        // Upwards only what is above ground level moves, downwards only what is below it.
        if (Math.sign(roads[moving].layer) !== sign) continue;
        const at = sign > 0 ? c.overAt : c.underAt;
        const [still, stillAt, s] = sign > 0 ? [c.under, c.underAt, c.u] : [c.over, c.overAt, c.t];
        const level =
          y[of[still][stillAt]] * (1 - s) + y[of[still][stillAt + 1]] * s + sign * clearance(roads[c.under]);
        for (const v of [of[moving][at], of[moving][at + 1]])
          if (sign * (level - y[v]) > 0.01) {
            y[v] = level;
            seeds.add(v);
          }
      }
      if (!seeds.size) break;
      climb(seeds, sign);
    }
  };
  require(1);
  require(-1);
  roads.forEach((r, i) => {
    r.y = of[i].map((v) => Math.round(y[v] * 100) / 100);
  });
  return { roads, crossings: cross };
}

/** How far the upper road is above the lower one at a crossing, metres. */
export function gap(roads: Road[], c: Crossing): number {
  const at = (id: number, i: number, s: number) => roads[id].y[i] * (1 - s) + roads[id].y[i + 1] * s;
  return at(c.over, c.overAt, c.t) - at(c.under, c.underAt, c.u);
}
