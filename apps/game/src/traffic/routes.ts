// The city's real bus routes (transit.json of pipeline/city) matched to the road graph, as loops the traffic drives.
import { type Line, path } from './buses.ts';
import type { Roads, Way } from './roads.ts';

export interface Transit {
  stops: { id: string; x: number; z: number }[];
  /** `path`: x, z, x, z… in world metres, one direction of travel. */
  bus: { ref: string; path: number[]; stops: string[] }[];
}

/** The route's line is read every so many metres, and a road this near under it, m. */
const STEP = 15,
  NEAR = 8,
  CELL = 50,
  /** A route with less of its length on the graph than this is left out. */
  ENOUGH = 0.8,
  /** A stop stands this near its road, m; none is put on a road shorter than this. */
  BESIDE = 25,
  SHORTEST = 25,
  /** A line goes no farther than this without a stop where it can help it, m: many routes list only a few of theirs. */
  LONG = 1500;

/** Any drivable road, by its length: a real route is what it is, quiet streets and all. */
const byLength = (w: Way) => w.length;

export interface Piece {
  way: Way;
  /** The points of the edge's line the piece runs between, in the order of the way. */
  a: number;
  b: number;
  /** Metres along the way where the piece begins. */
  from: number;
  x: number;
  z: number;
  ux: number;
  uz: number;
  length: number;
}

/** The pieces of every way, and those near a point: `near` gives some up to `r` metres off, and farther ones too. */
export function pieces(roads: Roads) {
  const cells = new Map<string, Piece[]>(),
    ways = new Map<Way, Piece[]>();
  for (const way of roads.ways) {
    const { line } = way.edge,
      n = line.length / 2,
      own: Piece[] = [];
    let from = 0;
    for (let i = 1; i < n; i++) {
      const [a, b] = way.forward ? [i - 1, i] : [n - i, n - i - 1],
        x = line[2 * a],
        z = line[2 * a + 1],
        dx = line[2 * b] - x,
        dz = line[2 * b + 1] - z,
        length = Math.hypot(dx, dz);
      if (!length) continue;
      const piece = { way, a, b, from, x, z, ux: dx / length, uz: dz / length, length };
      own.push(piece);
      from += length;
      for (let cx = Math.floor(Math.min(x, x + dx) / CELL); cx <= Math.floor(Math.max(x, x + dx) / CELL); cx++)
        for (let cz = Math.floor(Math.min(z, z + dz) / CELL); cz <= Math.floor(Math.max(z, z + dz) / CELL); cz++) {
          const list = cells.get(`${cx} ${cz}`);
          if (list) list.push(piece);
          else cells.set(`${cx} ${cz}`, [piece]);
        }
    }
    ways.set(way, own);
  }
  function* near(x: number, z: number, r: number) {
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++)
      for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++)
        yield* cells.get(`${cx} ${cz}`) ?? [];
  }
  return { near, ways };
}

/** How far a point is from a piece, and how far along its way the nearest point of the piece is. */
export function off(p: Piece, x: number, z: number) {
  const t = Math.max(0, Math.min(p.length, (x - p.x) * p.ux + (z - p.z) * p.uz));
  return { away: Math.hypot(p.x + p.ux * t - x, p.z + p.uz * t - z), along: p.from + t };
}

/** The ways under a route's line, joined up, and the share of the line that lies on one. */
function match(roads: Roads, near: ReturnType<typeof pieces>['near'], points: number[]) {
  const ways: Way[] = [],
    /** Ways not reached from the last one, and how far along the route to try each again: the search is dear. */
    later = new Map<Way, number>();
  let samples = 0,
    on = 0,
    since = 0;
  for (let i = 2; i < points.length; i += 2) {
    const ax = points[i - 2],
      az = points[i - 1],
      size = Math.hypot(points[i] - ax, points[i + 1] - az);
    // No piece of a city's route is this long: a broken number must not keep the server reading it for ever.
    if (!(size > 0 && size < 100_000)) continue;
    const hx = (points[i] - ax) / size,
      hz = (points[i + 1] - az) / size;
    for (let d = 0; d < size; d += STEP) {
      const x = ax + hx * d,
        z = az + hz * d,
        last = ways.at(-1);
      let best: Way | undefined,
        nearest = NEAR;
      for (const p of near(x, z, NEAR)) {
        if (p.ux * hx + p.uz * hz < 0.8) continue; // across, or the other direction
        // The road already under the bus wins over one that is hardly nearer.
        const away = off(p, x, z).away - (p.way === last ? 2 : 0);
        if (away < nearest) [best, nearest] = [p.way, away];
      }
      samples++;
      since += STEP;
      if (!best) continue;
      if (best !== last) {
        const next = !last || roads.onward(last).includes(best);
        if (!next && since < (later.get(best) ?? 0)) continue;
        const leg = next ? [best] : path(roads, last!, best, since * 1.6 + 150 + best.length, byLength);
        if (!leg) {
          later.set(best, since * 2); // a road beside the route, not on the way
          continue;
        }
        ways.push(...leg);
        later.clear();
      }
      since = 0;
      on++;
    }
  }
  return { ways, share: samples ? on / samples : 0 };
}

/** Where on these ways the stops are, in the order of travel. */
function place(roads: Roads, own: Map<Way, Piece[]>, ways: Way[], stops: { x: number; z: number }[]) {
  const out: Line['stops'] = [];
  let cursor = 0;
  for (const { x, z } of stops) {
    let found: { way: number; at: number; away: number } | undefined;
    for (let i = cursor; i < ways.length; i++) {
      const way = ways[i],
        first = roads.cut(way.from, way.length),
        end = way.length - roads.cut(way.to, way.length);
      if (end - first >= SHORTEST)
        for (const p of own.get(way)!) {
          const { away, along } = off(p, x, z);
          // Short of the junction ahead; how far past the one behind is the bus's own length (traffic.ts).
          if (away < (found?.away ?? BESIDE)) found = { way: i, at: Math.max(first, Math.min(along, end - 3)), away };
        }
      // The nearest of the first stretch that passes it, not of a later time round the same street.
      if (found && i > found.way + 2) break;
    }
    if (!found) continue;
    const before = out.at(-1);
    if (before && before.way === found.way && found.at - before.at < 30) continue;
    out.push({ way: found.way, at: found.at });
    cursor = found.way;
  }
  return out;
}

/**
 * Stops for the stretches a route's own list leaves empty: where the map has a stop of any route beside the line,
 * then, where there is still none, at the end of a way.
 */
function fill(roads: Roads, { ways, stops }: Line, beside: Map<Way, number>) {
  const before = [0];
  for (const w of ways) before.push(before.at(-1)! + w.length);
  const loop = before.at(-1)!,
    taken = stops.map((s) => before[s.way] + s.at);
  const apart = (a: number, b: number) => Math.min(Math.abs(a - b), loop - Math.abs(a - b));
  for (const mapped of [true, false])
    for (const [way, w] of ways.entries()) {
      const first = roads.cut(w.from, w.length),
        end = w.length - roads.cut(w.to, w.length),
        near = mapped ? beside.get(w) : end - 3;
      if (near === undefined || end - first < SHORTEST) continue;
      const at = Math.max(first, Math.min(near, end - 3));
      if (taken.some((t) => apart(before[way] + at, t) < LONG / 2)) continue;
      taken.push(before[way] + at);
      stops.push({ way, at });
    }
}

/**
 * The routes as loops: there, and back by the route of the same number where there is one, else by the shortest way.
 * `left` counts what did not fit the graph.
 */
export function realLines(roads: Roads, transit: Transit) {
  const { near, ways: own } = pieces(roads),
    stops = new Map(transit.stops.map((s) => [s.id, s])),
    numbers = new Map<string, { ways: Way[]; route: Transit['bus'][number] }[]>(),
    left = { routes: 0, stops: 0, numbers: 0 },
    lines: Line[] = [];
  /** How far along each way the map has a stop on its own side of the road, of whatever route. */
  const beside = new Map<Way, number>();
  for (const { x, z } of transit.stops)
    for (const p of near(x, z, BESIDE)) {
      const { away, along } = off(p, x, z);
      // To the right of the way of travel, or on its line: not the other direction's stop across the road.
      if (away < BESIDE && (z - p.z) * p.ux - (x - p.x) * p.uz > -1) beside.set(p.way, along);
    }
  for (const route of transit.bus) {
    const { ways, share } = match(roads, near, route.path);
    if (share < ENOUGH || ways.length < 2) {
      left.routes++;
      continue;
    }
    const list = numbers.get(route.ref);
    if (list) list.push({ ways, route });
    else numbers.set(route.ref, [{ ways, route }]);
  }
  for (const [there, ...others] of numbers.values()) {
    const [ex, ez] = there.route.path.slice(-2),
      gap = (o: (typeof others)[number]) => Math.hypot(o.route.path[0] - ex, o.route.path[1] - ez),
      back = others.sort((a, b) => gap(a) - gap(b))[0];
    left.routes += others.length - (back ? 1 : 0);
    const line: Line = { ways: [], stops: [] };
    let joined = true;
    for (const half of back ? [there, back] : [there]) {
      const last = line.ways.at(-1),
        first = half.ways[0];
      if (last && last !== first) {
        const leg = path(roads, last, first, Number.MAX_VALUE, byLength);
        if (leg) line.ways.push(...leg.slice(0, -1));
        else joined = false;
      }
      // The way back may begin on the road the way there ends on.
      if (line.ways.at(-1) === half.ways[0]) line.ways.pop();
      const offset = line.ways.length,
        wanted = half.route.stops.flatMap((id) => stops.get(id) ?? []),
        placed = place(roads, own, half.ways, wanted);
      left.stops += wanted.length - placed.length;
      line.stops.push(...placed.map((s) => ({ way: offset + s.way, at: s.at })));
      line.ways.push(...half.ways);
    }
    // Round again: from the last way to the first.
    const [first] = line.ways,
      last = line.ways.at(-1)!;
    if (last === first) line.ways.pop();
    else {
      const leg = path(roads, last, first, Number.MAX_VALUE, byLength);
      if (leg) line.ways.push(...leg.slice(0, -1));
      else joined = false;
    }
    line.stops = line.stops.filter((s) => s.way < line.ways.length);
    if (joined && line.stops.length >= 2) {
      // In the order of travel, also where both ways put stops on one road.
      const order = (a: Line['stops'][number], b: Line['stops'][number]) => a.way - b.way || a.at - b.at;
      // The timetable stays with the route's own first stop, whatever is added before it.
      const [start] = line.stops.sort(order);
      fill(roads, line, beside);
      line.start = line.stops.sort(order).indexOf(start);
      lines.push(line);
    } else left.numbers++;
  }
  return { lines, left };
}
