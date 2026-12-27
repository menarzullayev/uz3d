/**
 * The whole city's main streets for the map window, `<assets>/city/overview.json`, small enough to fetch at once.
 * The format is team ui's: `{format: 1, unit: 4, roads: [[class, x, z, dx, dz, ...], ...]}`, whole numbers of `unit`
 * metres, the first point in full and every later one as the step from the one before. Class 0 is motorway, trunk and
 * primary, 1 secondary, 2 tertiary.
 *
 * `node src/overview.ts` writes it out of the roads.json that stands there; the `tiles` step writes it too.
 */
import fs from 'node:fs';
import path from 'node:path';
import { assets } from './env.ts';
import type { Road } from './lift.ts';

const CLASS: Record<string, number> = { motorway: 0, trunk: 0, primary: 0, secondary: 1, tertiary: 2 };
const UNIT = 4;
/** How far a point may be from the line that is drawn without it, metres. */
const CLOSE = 6;
/** What team ui accepts, bytes. */
const LIMIT = 300_000;

type Point = [x: number, z: number];

/** Douglas-Peucker: the fewest of the points that stay within `far` of all of them; both ends stay. */
export function simple(points: Point[], far: number): Point[] {
  if (points.length < 3) return points;
  const [[ax, az], [bx, bz]] = [points[0], points[points.length - 1]];
  const length2 = (bx - ax) ** 2 + (bz - az) ** 2;
  let worst = 0;
  let at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, z] = points[i];
    // Off the segment, not the endless line through it: a street that doubles back keeps its far end.
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (length2 || 1)));
    const off = Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t);
    if (off > worst) [worst, at] = [off, i];
  }
  if (worst <= far) return [points[0], points[points.length - 1]];
  return [...simple(points.slice(0, at + 1), far).slice(0, -1), ...simple(points.slice(at), far)];
}

export function overview(roads: Pick<Road, 'line' | 'kind' | 'drive'>[]) {
  const kept = roads.flatMap(({ line, kind, drive }) => {
    const rank = CLASS[kind.replace(/_link$/, '')];
    if (!drive || rank === undefined) return [];
    const points = Array.from(
      { length: line.length / 2 },
      (_, i): Point => [Math.round(line[2 * i] / UNIT), Math.round(line[2 * i + 1] / UNIT)],
    );
    return [{ rank, points }];
  });
  const key = ([x, z]: Point) => `${x},${z}`;
  const ends = new Map<string, typeof kept>();
  for (const road of kept)
    for (const end of [road.points[0], road.points[road.points.length - 1]]) {
      const here = ends.get(key(end));
      if (here) here.push(road);
      else ends.set(key(end), [road]);
    }
  const used = new Set<(typeof kept)[number]>();
  const lines: number[][] = [];
  for (const road of kept) {
    if (used.has(road)) continue;
    used.add(road);
    let points = road.points;
    // Pieces that only continue each other make one line: first forwards, then from the other end. An end that three
    // pieces share is a junction and stays a point of each.
    for (let side = 0; side < 2; side++) {
      for (;;) {
        const last = key(points[points.length - 1]);
        const here = ends.get(last);
        const next = here?.length === 2 ? here.find((o) => !used.has(o) && o.rank === road.rank) : undefined;
        if (!next) break;
        used.add(next);
        const onward = key(next.points[0]) === last ? next.points : [...next.points].reverse();
        points = [...points, ...onward.slice(1)];
      }
      points = [...points].reverse();
    }
    const out = simple(points, CLOSE / UNIT);
    lines.push([road.rank, ...out[0], ...out.slice(1).flatMap(([x, z], i) => [x - out[i][0], z - out[i][1]])]);
  }
  return { format: 1, unit: UNIT, roads: lines };
}

export function writeOverview(roads: Parameters<typeof overview>[0]) {
  const text = JSON.stringify(overview(roads));
  if (text.length > LIMIT) throw new Error(`overview.json is ${text.length} bytes, team ui accepts ${LIMIT}`);
  fs.mkdirSync(path.join(assets, 'city'), { recursive: true });
  fs.writeFileSync(path.join(assets, 'city', 'overview.json'), text);
  console.log(`overview.json: ${(text.length / 1000).toFixed(0)} kB`);
}

if (import.meta.main)
  writeOverview(JSON.parse(fs.readFileSync(path.join(assets, 'build', 'city', 'roads.json'), 'utf8')).roads);
