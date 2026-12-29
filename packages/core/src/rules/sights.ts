/**
 * A delivery or a ride that passes a sight not yet found: the driver is told on which side it is, so that the way has
 * something to look for. Only a sight that is a short turn off the way, and twice a job at the most.
 */
import { PLACES, type Place } from './explore.ts';
import type { Streets } from './roads.ts';

export const SIGHTS = {
  /** Metres beside the way. */
  near: 200,
  /** Going there and back by road takes this many seconds at most, at `pace` m/s. */
  back: 40,
  pace: 9,
  /** It is said this close to where the way passes it, metres. */
  tell: 80,
  most: 2,
} as const;

export interface Sight {
  code: string;
  /** The place itself and the point of the way nearest to it. */
  x: number;
  z: number;
  at: [number, number];
}

/** The point of a line nearest to a place, how far off it is and how far along. */
function passing(line: number[], p: Place) {
  let best = { off: Number.POSITIVE_INFINITY, along: 0, x: 0, z: 0 };
  let along = 0;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az] = [line[i], line[i + 1]];
    const [dx, dz] = [line[i + 2] - ax, line[i + 3] - az];
    const length = Math.hypot(dx, dz);
    const part = length ? Math.min(1, Math.max(0, ((p.x - ax) * dx + (p.z - az) * dz) / (length * length))) : 0;
    const [x, z] = [ax + dx * part, az + dz * part];
    const off = Math.hypot(p.x - x, p.z - z);
    if (off < best.off) best = { off, along: along + length * part, x, z };
    along += length;
  }
  return best;
}

/** The sights to tell of along a way, in the order they are passed. */
export function sightsAlong(line: number[], found: ReadonlySet<string>, streets: Streets): Sight[] {
  const passed = PLACES.filter((p) => p.kind === 'sight' && !found.has(p.code))
    .map((p) => ({ p, ...passing(line, p) }))
    .filter((c) => c.off <= SIGHTS.near)
    .sort((a, b) => a.along - b.along);
  const out: Sight[] = [];
  for (const { p, x, z } of passed) {
    if (out.length === SIGHTS.most) break;
    const short = SIGHTS.back * SIGHTS.pace + 2 * p.reach;
    // Near as the crow flies is not enough: a canal can lie between, and a one-way street makes the way back long.
    const there = streets.way([x, z], [p.x, p.z], short);
    const back = there && streets.way([p.x, p.z], [x, z], short);
    if (!there || !back || there.metres + back.metres > short) continue;
    const [ex, ez] = there.line.slice(-2);
    if (Math.hypot(p.x - ex, p.z - ez) > p.reach) continue;
    out.push({ code: p.code, x: p.x, z: p.z, at: [x, z] });
  }
  return out;
}

/** Which side of a car heading `yaw` a point is on: forward is (sin, cos). */
export const sideOf = (car: { x: number; z: number; yaw: number }, to: { x: number; z: number }) =>
  Math.sin(car.yaw) * (to.z - car.z) - Math.cos(car.yaw) * (to.x - car.x) > 0 ? 'right' : 'left';
