// The wedding motorcade: when the city's wedding show begins (core's rules/shows.ts), white cars drive up to the gate of
// the wedding hall in line, honking, stand at the kerb while the guests are there, and drive away. They are cars of the
// traffic (traffic.ts) with a way of their own; here is the way.
import { path } from './buses.ts';
import type { Roads, Way } from './roads.ts';

/** The gate of the wedding hall: TOYXONA of apps/web/src/people/festive.ts, which draws the guests. */
export const GATE = { x: 72, z: -184 };
export const CARS = 5;
/** Seconds into the show within which the motorcade sets off, and after which it drives away. */
export const SETS_OFF = 90,
  LEAVES = 300;
/** The sedans weddings are driven in: those art has ribbons for (assets/registry/prop-wedding-car*). */
export const SEDANS = /^car-(malibu|gentra|cobalt)$/;
/** A lane that holds the whole line between its junctions, m. */
const LINE = 42;

export interface Approach {
  ways: Way[];
  /** Where the first car stops, m along the kerb lane of the last way. */
  stop: number;
}
/** The motorcade comes from this far off, m: seen arriving, and its setting off not seen from the gate. */
const [NEAREST, FARTHEST] = [200, 400];
/** The kerb lane passes the gate no farther off than this, m. */
const BESIDE = 40;

const near = ({ edge: { line } }: Way, x: number, z: number, radius: number) => {
  for (let i = 0; i + 1 < line.length; i += 2) if (Math.hypot(line[i] - x, line[i + 1] - z) < radius) return true;
  return false;
};

/**
 * The way to the gate: from a few hundred metres off to the kerb lane that has the gate on its right. The leader stops
 * half the line past the gate, so that the line stands about it.
 */
export function approach(roads: Roads, gate = GATE): Approach | undefined {
  const open = (w: Way) => w.edge.kind !== 'busway';
  let best: { way: Way; off: number; at: number } | undefined;
  for (const way of roads.ways) {
    // a road may pass the gate far from both its ends
    if (!open(way) || !near(way, gate.x, gate.z, way.length + BESIDE)) continue;
    const lane = roads.lane(way, way.lanes - 1),
      whole = lane.slice(1).reduce((sum, [x, , z], i) => sum + Math.hypot(x - lane[i][0], z - lane[i][2]), 0);
    // the line must not stand in a junction, at either end
    if (whole < LINE + 3) continue;
    let run = 0;
    for (let i = 0; i + 1 < lane.length; i++) {
      const [ax, , az] = lane[i],
        [bx, , bz] = lane[i + 1],
        l = Math.hypot(bx - ax, bz - az);
      if (!l) continue;
      const [ux, uz] = [(bx - ax) / l, (bz - az) / l],
        t = Math.max(0, Math.min(l, (gate.x - ax) * ux + (gate.z - az) * uz)),
        off = Math.hypot(ax + ux * t - gate.x, az + uz * t - gate.z),
        // x east, z south: the right of one who heads (ux, uz) is (-uz, ux)
        right = (gate.x - ax) * -uz + (gate.z - az) * ux > 0;
      if (right && off < (best?.off ?? BESIDE))
        best = { way, off, at: Math.min(whole - 3, Math.max(LINE, run + t + 15)) };
      run += l;
    }
  }
  if (!best) return;
  let ways: Way[] | undefined,
    shortest = 2 * FARTHEST;
  for (const from of roads.ways) {
    if (!open(from) || from === best.way || !near(from, gate.x, gate.z, FARTHEST)) continue;
    if (near(from, gate.x, gate.z, NEAREST)) continue;
    const round = path(roads, from, best.way, shortest, (w) => (open(w) ? w.length : Number.POSITIVE_INFINITY));
    if (!round) continue;
    const length = round.reduce((sum, w) => sum + w.length, from.length);
    if (length >= shortest) continue;
    shortest = length;
    ways = [from, ...round];
  }
  return ways && { ways, stop: best.at };
}
