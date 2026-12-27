// Bus lines: loops over the bigger streets with stops on them. The traffic drives them like any car (traffic.ts).
import { busy, type Roads, type Way } from './roads.ts';

export interface Line {
  /** A closed loop: the last way leads to the first. */
  ways: Way[];
  /** `at`: metres along `ways[way]`, in the order they are reached. */
  stops: { way: number; at: number }[];
  /** Which of the stops the timetable starts from; the first when not said. */
  start?: number;
}

/** Streets a bus runs on. */
export const forBuses = (w: Way) => busy(w.edge.kind) >= 2;
/** Between two stops, at least, and the shortest lane with a stop on it, m: longer than any bus. */
const SPACING = 450,
  SHORTEST = 25;
/** Ways this close in cost share a place in the search queue, m. */
const BUCKET = 20;

/** What a way costs a made-up line: bus streets only, the quiet ones counted longer. */
const onStreets = (w: Way) => (forBuses(w) ? w.length * (busy(w.edge.kind) >= 4 ? 1 : 1.6) : Number.POSITIVE_INFINITY);

/** The cheapest way round from `from` to another way `to`, `from` left out; none that costs more than `limit`. */
export function path(roads: Roads, from: Way, to: Way, limit = Number.MAX_VALUE, price = onStreets): Way[] | undefined {
  const came = new Map<Way, Way>(),
    cost = new Map<Way, number>([[from, 0]]),
    queue: Way[][] = [[from]];
  for (let i = 0; i < queue.length; i++) {
    for (let k = 0; queue[i] && k < queue[i].length; k++) {
      const way = queue[i][k];
      if (way === to) {
        const out = [to];
        for (let w = came.get(to)!; w !== from; w = came.get(w)!) out.unshift(w);
        return out;
      }
      for (const next of roads.onward(way)) {
        const c = cost.get(way)! + price(next);
        if (c > limit || c >= (cost.get(next) ?? Number.POSITIVE_INFINITY)) continue;
        cost.set(next, c);
        came.set(next, way);
        (queue[Math.floor(c / BUCKET)] ??= []).push(next);
      }
    }
  }
  return undefined;
}

/** The loop through these places [x, z] in turn and back to the first; undefined when the streets do not join up. */
export function lineThrough(roads: Roads, places: [number, number][]): Line | undefined {
  const streets = roads.ways.filter(forBuses);
  const off = ({ edge: { line } }: Way, [x, z]: [number, number]) => {
    const middle = (line.length >> 2) * 2;
    return Math.hypot(line[middle] - x, line[middle + 1] - z);
  };
  const through = places.map((p) => {
    let best: Way | undefined;
    for (const w of streets) if (!best || off(w, p) < off(best, p)) best = w;
    return best;
  });
  const ways: Way[] = [];
  for (const [i, from] of through.entries()) {
    const to = through[(i + 1) % through.length];
    if (!from || !to) return;
    if (from === to) continue;
    const leg = path(roads, from, to);
    if (!leg) return;
    ways.push(...leg);
  }
  const stops: Line['stops'] = [];
  let since = SPACING;
  for (const [way, w] of ways.entries()) {
    since += w.length;
    const end = w.length - roads.cut(w.to, w.length); // where the lane ends, along the way
    if (since < SPACING || end - roads.cut(w.from, w.length) < SHORTEST) continue;
    // Short of the next junction, so that a bus standing there has not asked for it and has left the one behind.
    stops.push({ way, at: end - 3 });
    since = 0;
  }
  return stops.length ? { ways, stops } : undefined;
}

/** Until the map tells the real lines: four across the middle of the city, there and back on the bigger streets. */
export function mainLines(roads: Roads, radius = 3500): Line[] {
  return [0, 1, 2, 3].flatMap((k) => {
    const x = Math.sin((k * Math.PI) / 4) * radius,
      z = Math.cos((k * Math.PI) / 4) * radius;
    return (
      lineThrough(roads, [
        [x, z],
        [-x, -z],
      ]) ?? []
    );
  });
}
