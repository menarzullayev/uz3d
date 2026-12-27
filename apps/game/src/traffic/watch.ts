// The rules of the road for who drives by hand: red light, speeding and the wrong side, told from where their cars are.
import { colour, type Junction } from '@uz3d/core/physics/signals';
import type { Roads, Way } from './roads.ts';
import { off, pieces } from './routes.ts';

export type Driver = [id: number, x: number, z: number, yaw: number];
export interface Offence {
  id: number;
  kind: 'red-light' | 'speed' | 'wrong-way';
  /** km/h, for speeding. */
  speed?: number;
  limit?: number;
  x: number;
  z: number;
}

/** Nobody is judged for so long after they appear, s; farther than a car gets between two looks, they appear anew. */
const SETTLE = 5,
  JUMP = 40,
  GAP = 2,
  /** Speed is measured over so long, s; this much over the limit, twice running, is speeding, km/h. */
  WINDOW = 1,
  OVER = 20,
  /** Slower than this nothing is judged, m/s. */
  MOVING = 3,
  /** So long on the wrong side or against a one-way street, s; this far past the middle line, m. */
  WRONG_FOR = 3,
  DEEP = 1.5,
  /** A light is watched from this near its stop line, m; it must have been red for so long, s. */
  APPROACH = 40,
  /** So far over the stop line, by the middle of the car: a nose over the line is not running the light. */
  PAST = 2,
  /** A junction has one line to stop at, the first one met: its others do not count for so far, m, as for the traffic. */
  AGAIN = 60,
  RED = 1;

interface Track {
  x: number;
  z: number;
  t: number;
  since: number;
  /** Where the window of the speed began, and the speed over the last one, m/s. */
  from: [x: number, z: number, t: number];
  pace: number;
  fast: number;
  speeding: boolean;
  forward: boolean;
  against: number;
  wrong: boolean;
  passed?: { j: Junction; x: number; z: number };
  light?: {
    j: Junction;
    yaw: number;
    x: number;
    z: number;
    dx: number;
    dz: number;
    cut: number;
    wide: number;
    s: number;
  };
}

export function createWatch(roads: Roads) {
  const { near } = pieces(roads),
    tracks = new Map<number, Track>();

  /** The road under a car, and whether its way runs as the car looks. */
  function under(x: number, z: number, hx: number, hz: number) {
    let best: { way: Way; along: number; dot: number; side: number } | undefined,
      nearest = Number.POSITIVE_INFINITY;
    for (const p of near(x, z, 30)) {
      const dot = p.ux * hx + p.uz * hz;
      if (Math.abs(dot) < 0.8) continue;
      const { away, along } = off(p, x, z);
      // Of the two ways of one road, the one that runs as the car looks.
      if (away > p.way.edge.width / 2 + 1 || away - (dot > 0 ? 0.01 : 0) >= nearest) continue;
      nearest = away - (dot > 0 ? 0.01 : 0);
      // How far to the right of the middle line, as the car looks: traffic keeps to the right.
      best = { way: p.way, along, dot, side: Math.sign(dot) * ((x - p.x) * -p.uz + (z - p.z) * p.ux) };
    }
    return best;
  }

  /** The light at the end of a way, as one driving on it comes to it; nothing inside a junction. */
  function ahead(way: Way, x: number, z: number) {
    const j = roads.lights.get(way.to);
    if (!j || roads.lights.get(way.from) === j) return;
    const { line } = way.edge,
      n = line.length / 2,
      [a, b] = way.forward ? [n - 2, n - 1] : [1, 0],
      [ax, az, bx, bz] = [line[2 * a], line[2 * a + 1], line[2 * b], line[2 * b + 1]],
      length = Math.hypot(bx - ax, bz - az) || 1,
      dx = (bx - ax) / length,
      dz = (bz - az) / length,
      cut = roads.cut(way.to, way.length),
      s = (x - bx) * dx + (z - bz) * dz + cut;
    if (s >= 0 || s < -APPROACH) return;
    // A junction far behind the line: the light at its far side, which is for who comes the other way.
    const [ox, oz] = [j.x - bx + dx * cut, j.z - bz + dz * cut];
    if (Math.hypot(ox, oz) > 12 && ox * dx + oz * dz < 0) return;
    return { j, yaw: Math.atan2(dx, dz), x: bx, z: bz, dx, dz, cut, wide: way.edge.width / 2 + 2, s };
  }

  function judge([id, x, z, yaw]: Driver, time: number, out: Offence[]) {
    let k = tracks.get(id);
    if (!k || time - k.t > GAP || Math.hypot(x - k.x, z - k.z) > JUMP) {
      const still = { pace: 0, fast: 0, speeding: false, forward: false, against: 0, wrong: false };
      k = { x, z, t: time, since: time, from: [x, z, time], ...still };
      tracks.set(id, k);
      return;
    }
    const dt = time - k.t,
      hx = Math.sin(yaw),
      hz = Math.cos(yaw),
      step = (x - k.x) * hx + (z - k.z) * hz,
      judged = time - k.since > SETTLE;
    // A car's place arrives less often than it is looked at: standing still between two says nothing.
    if (step) k.forward = step > 0;
    const forward = k.forward;
    Object.assign(k, { x, z, t: time });
    const road = under(x, z, hx, hz);

    if (time - k.from[2] >= WINDOW) {
      k.pace = Math.hypot(x - k.from[0], z - k.from[1]) / (time - k.from[2]);
      k.from = [x, z, time];
      const limit = road?.way.edge.speed,
        speed = k.pace * 3.6;
      if (limit !== undefined && speed > limit + OVER) k.fast++;
      else k.fast = 0;
      if (limit !== undefined && speed <= limit) k.speeding = false;
      if (judged && !k.speeding && k.fast >= 2) {
        k.speeding = true;
        out.push({ id, kind: 'speed', speed: Math.round(speed), limit, x, z });
      }
    }

    const moving = forward && k.pace > MOVING;
    // In a junction one turns across the other lanes.
    const open =
      road &&
      road.along > roads.cut(road.way.from, road.way.length) + 3 &&
      road.along < road.way.length - roads.cut(road.way.to, road.way.length) - 3;
    // Two ways: the wrong side of the middle. One way: against it.
    const both = !!road?.way.edge.lanes[0] && !!road.way.edge.lanes[1],
      wrong = !!open && (both ? road.dot > 0 && road.side < -DEEP : road.dot < 0);
    k.against = wrong && moving ? k.against + dt : 0;
    if (open && !wrong) k.wrong = false;
    if (judged && !k.wrong && k.against >= WRONG_FOR) {
      k.wrong = true;
      out.push({ id, kind: 'wrong-way', x, z });
    }

    const light = k.light;
    if (light) {
      const s = (x - light.x) * light.dx + (z - light.z) * light.dz + light.cut,
        aside = Math.abs((x - light.x) * light.dz - (z - light.z) * light.dx);
      if (s >= PAST) {
        k.light = undefined;
        k.passed = { j: light.j, x, z };
        const red = [time, time - RED].every((t) => colour(light.j, light.yaw, t) === 'red');
        if (judged && red && forward && aside < light.wide) out.push({ id, kind: 'red-light', x, z });
      } else if (s < -APPROACH || aside > light.wide) k.light = undefined;
    }
    if (k.light || !road || road.dot < 0) return;
    const next = ahead(road.way, x, z);
    if (next && !(k.passed?.j === next.j && Math.hypot(x - k.passed.x, z - k.passed.z) < AGAIN)) k.light = next;
  }

  return (drivers: Driver[], time: number) => {
    const out: Offence[] = [];
    for (const driver of drivers) judge(driver, time, out);
    if (tracks.size > drivers.length) {
      const here = new Set(drivers.map((d) => d[0]));
      for (const id of tracks.keys()) if (!here.has(id)) tracks.delete(id);
    }
    return out;
  };
}
