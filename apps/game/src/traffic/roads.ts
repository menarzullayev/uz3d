// The road graph as traffic drives it: which way one may go at a node, and where each lane runs.
import { type Junction, junctions } from '@uz3d/core/physics/signals';

/** One piece of road between two nodes. The road graph of pipeline/city (roads.json) has this shape. */
export interface Edge {
  id: string;
  a: string;
  b: string;
  /** x, z pairs in world metres, from a to b. */
  line: ArrayLike<number>;
  /** Ground or deck height at every point; flat when absent. */
  y?: ArrayLike<number>;
  /** Lanes from a to b and from b to a. */
  lanes: [number, number];
  width: number;
  /** km/h */
  speed: number;
  kind: string;
  drive?: boolean;
}
export type Turn = [from: string, via: string, to: string, kind: 'no' | 'only'];

/** How busy a kind of road is: traffic starts and turns there in this proportion. */
const BUSY: Record<string, number> = {
  motorway: 6,
  trunk: 6,
  primary: 5,
  secondary: 4,
  tertiary: 3,
  busway: 2,
  unclassified: 1.5,
  residential: 1,
  living_street: 0.2,
  service: 0.1,
};
export const busy = (kind: string) => BUSY[kind.replace(/_link$/, '')] ?? 0.5;

/** The narrowest lane driven, m. */
const NARROWEST = 2.8;
/** Lanes driven each way: more would spread into the opposite carriageway where the map draws them close. */
const MOST_LANES = 3;
/** A lane of another road nearer than this and half a car's own width: the two touch, m. A bus may be the other. */
const BESIDE = 1.6;
/** How far back from its end a lane is looked along for other roads running into it, m. */
const MERGE = 40;

/** A point of a path: x, height, z. */
export type Point = [number, number, number];

/** An edge driven one way. */
export interface Way {
  edge: Edge;
  forward: boolean;
  lanes: number;
  from: string;
  to: string;
  length: number;
}

export class Roads {
  readonly ways: Way[] = [];
  private readonly leaving = new Map<string, Way[]>();
  private readonly arriving = new Map<string, Way[]>();
  /** `short` by width, then way. */
  private readonly shorts = new Map<number, Map<Way, number>>();
  /** Number of drivable edges that meet at a node, and the widest of them. */
  private readonly meet = new Map<string, { count: number; width: number }>();
  private readonly banned = new Set<string>();
  private readonly only = new Map<string, Set<string>>();

  /** The traffic lights by node. */
  readonly lights: Map<string, Junction>;

  constructor(edges: Edge[], turns: Turn[] = [], signals: string[] = []) {
    this.lights = junctions(
      // Closed roads too: the tiles a client builds the same junctions from do not say which are closed.
      edges.filter((e) => e.line.length >= 4).map((e) => ({ ...e, nodes: [e.a, e.b] })),
      signals,
    );
    for (const edge of edges) {
      if (edge.drive === false || edge.lanes[0] + edge.lanes[1] === 0 || edge.line.length < 4) continue;
      let length = 0;
      for (let i = 2; i < edge.line.length; i += 2)
        length += Math.hypot(edge.line[i] - edge.line[i - 2], edge.line[i + 1] - edge.line[i - 1]);
      for (const node of [edge.a, edge.b]) {
        const m = this.meet.get(node) ?? { count: 0, width: 0 };
        this.meet.set(node, { count: m.count + 1, width: Math.max(m.width, edge.width) });
      }
      for (const forward of [true, false]) {
        const lanes = Math.min(MOST_LANES, edge.lanes[forward ? 0 : 1]);
        if (!lanes) continue;
        const way = { edge, forward, lanes, from: forward ? edge.a : edge.b, to: forward ? edge.b : edge.a, length };
        this.ways.push(way);
        const list = this.leaving.get(way.from);
        if (list) list.push(way);
        else this.leaving.set(way.from, [way]);
        const into = this.arriving.get(way.to);
        if (into) into.push(way);
        else this.arriving.set(way.to, [way]);
      }
    }
    for (const [from, via, to, kind] of turns) {
      if (kind === 'no') this.banned.add(`${from}|${via}|${to}`);
      else this.only.set(`${from}|${via}`, (this.only.get(`${from}|${via}`) ?? new Set()).add(to));
    }
  }

  /** Where one may go on from the end of `way`; turning back only when there is nothing else. */
  onward(way: Way): Way[] {
    const at = way.to,
      must = this.only.get(`${way.edge.id}|${at}`),
      all = (this.leaving.get(at) ?? []).filter(
        (w) => !this.banned.has(`${way.edge.id}|${at}|${w.edge.id}`) && (!must || must.has(w.edge.id)),
      ),
      on = all.filter((w) => w.edge !== way.edge);
    return on.length ? on : all;
  }

  /** A junction: three or more roads meet, so only one stream of cars may cross at a time. */
  junction(node: string) {
    return (this.meet.get(node)?.count ?? 0) > 2;
  }
  /** How far before a node a lane ends, so that the turn through it is a curve. */
  cut(node: string, length: number) {
    const m = this.meet.get(node);
    const wanted = m && m.count !== 2 ? m.width / 2 + 2 : 2;
    return Math.min(wanted, length * 0.4);
  }

  /**
   * How far before the end of its lanes a car on `way` must stop to keep clear of the other roads at that node. Where two
   * roads join at a shallow angle their lanes run into each other before they end, and two cars side by side there could
   * neither move. 0 mostly.
   */
  short(way: Way, width: number): number {
    let known = this.shorts.get(width);
    if (!known) this.shorts.set(width, (known = new Map()));
    let back = known.get(way);
    if (back !== undefined) return back;
    back = 0;
    const touching = width / 2 + BESIDE;
    const others: Point[][] = [];
    for (const w of [...this.arriving.get(way.to)!, ...(this.leaving.get(way.to) ?? [])])
      if (w.edge !== way.edge) for (let lane = 0; lane < w.lanes; lane++) others.push(this.lane(w, lane));
    for (let lane = 0; others.length && lane < way.lanes; lane++) {
      const points = this.lane(way, lane);
      // Back from the end of the lane, a metre at a time.
      let gone = 0;
      for (let i = points.length - 1; i > 0 && gone < MERGE; i--) {
        const [ax, , az] = points[i],
          [bx, , bz] = points[i - 1],
          size = Math.hypot(bx - ax, bz - az);
        for (let t = 0; t < size && gone + t < MERGE; t++)
          if (gone + t > back) {
            const x = ax + ((bx - ax) * t) / size,
              z = az + ((bz - az) * t) / size;
            if (others.some((o) => near(o, x, z, touching))) back = gone + t;
          }
        gone += size;
      }
    }
    known.set(way, back);
    return back;
  }

  /**
   * The lane of a way, counted from the middle of the road, as points from `start` metres along it to where the turn at
   * its end begins. Traffic keeps to the right.
   */
  lane({ edge, forward, lanes, from, to, length }: Way, lane: number, start = this.cut(from, length)): Point[] {
    const { line } = edge,
      n = line.length / 2,
      both = edge.lanes[0] > 0 && edge.lanes[1] > 0,
      // Narrower than this, two cars meeting on a two-way street could never pass each other.
      wide = Math.max(NARROWEST, edge.width / (edge.lanes[0] + edge.lanes[1])),
      offset = wide * (lane + 0.5 - (both ? 0 : lanes / 2)),
      end = length - this.cut(to, length),
      x = (i: number) => line[2 * (forward ? i : n - 1 - i)],
      z = (i: number) => line[2 * (forward ? i : n - 1 - i) + 1],
      h = (i: number) => edge.y?.[forward ? i : n - 1 - i] ?? 0,
      /** Unit direction of piece i. */
      dir = (i: number) => {
        const dx = x(i + 1) - x(i),
          dz = z(i + 1) - z(i),
          l = Math.hypot(dx, dz) || 1;
        return [dx / l, dz / l];
      };
    const out: Point[] = [];
    let along = 0;
    for (let i = 0; i < n - 1; i++) {
      const size = Math.hypot(x(i + 1) - x(i), z(i + 1) - z(i)),
        [dx, dz] = dir(i);
      /** The point `t` metres into this piece, moved to the right of the direction of travel. */
      const at = (t: number) => {
        const f = size ? t / size : 0;
        let [rx, rz] = [-dz, dx];
        // At a bend inside the road, where the lanes of the two pieces meet, so that neither is skewed.
        const other = t === size && i < n - 2 ? i + 1 : t === 0 && i > 0 ? i - 1 : -1;
        if (other >= 0) {
          const [ox, oz] = dir(other),
            k = 1 / Math.max(0.5, 1 - rx * oz + rz * ox);
          [rx, rz] = [(rx - oz) * k, (rz + ox) * k];
        }
        out.push([x(i) + dx * t + rx * offset, h(i) + (h(i + 1) - h(i)) * f, z(i) + dz * t + rz * offset]);
      };
      const lo = Math.max(0, start - along),
        hi = Math.min(size, end - along);
      if (lo <= hi) {
        if (!out.length) at(lo);
        if (hi > lo) at(hi);
      }
      along += size;
    }
    return out;
  }
}

/** Whether a lane passes within `within` of a place. */
function near(lane: Point[], x: number, z: number, within: number) {
  for (let i = 1; i < lane.length; i++) {
    const [ax, , az] = lane[i - 1],
      dx = lane[i][0] - ax,
      dz = lane[i][2] - az,
      f = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(ax + dx * f - x, az + dz * f - z) < within) return true;
  }
  return false;
}
