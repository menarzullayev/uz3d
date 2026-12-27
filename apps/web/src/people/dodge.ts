// Passers-by give way: they stop before, or step out of, the way of cars and players on foot. Only what this client draws
// changes; where they are by the clock stays the same everywhere, and they come back to it.
import { Flag } from '@uz3d/core';
import type { Ctx } from '../engine/feature.ts';
import type {} from '../net/index.ts';
import type {} from '../vehicles/drive.ts';
import type {} from '../vehicles/index.ts';
import type { Box } from './foot.ts';

export interface Mover extends Box {
  y: number;
  /** m/s the way it faces, negative backwards. */
  speed: number;
}

/** Seconds of a car's travel that passers-by keep out of. */
const AHEAD = 1.5;
/** m/s: out of the way of a coming car one trots; round a standing one, and back to the path, one walks briskly. */
const TROT = 2.6;
const BRISK = 1.8;
/** A passer-by, and the room one likes to keep from a car. */
const BODY = 0.3;
const ROOM = 0.4;
/** Farther from the path than this, nobody walks back: they are simply there again. */
const LOST = 12;
/** Metres from the camera within which the prototype's traffic is heeded. */
const NEAR = 100;

/** The place itself, or, when it is in the box or in the way the box is about to take, the nearest beside that way. */
function beside(x: number, z: number, m: Mover, keep: number, ahead: number): [number, number] {
  const [fx, fz] = [Math.sin(m.yaw), Math.cos(m.yaw)];
  const along = (x - m.x) * fx + (z - m.z) * fz;
  let across = (x - m.x) * fz - (z - m.z) * fx;
  const [l, w] = [m.halfLength + keep, m.halfWidth + keep];
  const reach = m.speed * ahead;
  if (Math.abs(across) >= w || along <= Math.min(0, reach) - l || along >= Math.max(0, reach) + l) return [x, z];
  // Out sideways, never along: that way a car cannot be outrun.
  across = across < 0 ? -w : w;
  return [m.x + along * fx + across * fz, m.z + along * fz - across * fx];
}

/** Whether the place is in the box, or in the way it is about to take: `beside` would move it. */
const blocked = (x: number, z: number, m: Mover, keep: number, ahead: number) => {
  const [bx, bz] = beside(x, z, m, keep, ahead);
  return bx !== x || bz !== z;
};
/** Whether somebody there is inside a car, or too close to somebody on foot. */
export const inCar = (x: number, z: number, movers: Mover[]) => movers.some((m) => blocked(x, z, m, BODY, 0));

type Point = readonly [number, number];
const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Whether the straight line from a to b keeps out of the box |along| < l, |across| < w. */
function sees(a: Point, b: Point, l: number, w: number) {
  let [lo, hi] = [0, 1];
  for (const [p, d, h] of [
    [a[0], b[0] - a[0], l],
    [a[1], b[1] - a[1], w],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(p) >= h) return true;
      continue;
    }
    const [s, t] = [(-h - p) / d, (h - p) / d];
    lo = Math.max(lo, Math.min(s, t));
    hi = Math.min(hi, Math.max(s, t));
  }
  return lo >= hi - 1e-9;
}

/** Where to head for when the straight way goes through a standing car: the corner of it on the shortest way. */
function round(from: Point, to: Point, m: Mover): Point {
  const [fx, fz] = [Math.sin(m.yaw), Math.cos(m.yaw)];
  const local = ([x, z]: Point): Point => [(x - m.x) * fx + (z - m.z) * fz, (x - m.x) * fz - (z - m.z) * fx];
  const [l, w] = [m.halfLength + BODY, m.halfWidth + BODY];
  const [a, b] = [local(from), local(to)];
  if (sees(a, b, l, w)) return to;
  const corners: Point[] = [
    [l + 0.1, w + 0.1],
    [l + 0.1, -w - 0.1],
    [-l - 0.1, -w - 0.1],
    [-l - 0.1, w + 0.1],
  ];
  let best: Point | undefined;
  let cost = Number.POSITIVE_INFINITY;
  for (const c of corners) {
    if (dist(a, c) < 0.05 || !sees(a, c, l, w)) continue;
    const then = sees(c, b, l, w)
      ? dist(c, b)
      : Math.min(...corners.filter((d) => sees(c, d, l, w) && sees(d, b, l, w)).map((d) => dist(c, d) + dist(d, b)));
    if (dist(a, c) + then < cost) [best, cost] = [c, dist(a, c) + then];
  }
  if (!best) return to;
  const [along, across] = best;
  return [m.x + along * fx + across * fz, m.z + along * fz - across * fx];
}

/** Where a passer-by who is drawn at `from` and would by the clock be at `to` is drawn next. */
export function giveWay(from: { x: number; z: number }, to: { x: number; z: number }, movers: Mover[], dt: number) {
  let { x, z } = to;
  const coming = (at: { x: number; z: number }) =>
    movers.some((m) => Math.abs(m.speed) > 0.5 && blocked(at.x, at.z, m, BODY + ROOM, AHEAD));
  // Somebody is coming there: wait here until it has passed.
  if (coming(to)) ({ x, z } = from);
  const hurry = coming(from) ? TROT : BRISK;
  for (const m of movers) [x, z] = beside(x, z, m, BODY + ROOM, AHEAD);
  const lost = Math.hypot(x - from.x, z - from.z) >= LOST;
  if (!lost) for (const m of movers) if (Math.abs(m.speed) <= 0.5) [x, z] = round([from.x, from.z], [x, z], m);
  const d = Math.hypot(x - from.x, z - from.z);
  if (d > hurry * dt && !lost) {
    x = from.x + ((x - from.x) / d) * hurry * dt;
    z = from.z + ((z - from.z) / d) * hurry * dt;
  }
  // Whatever else, nobody is inside a car. Twice, for cars side by side.
  for (let pass = 0; pass < 2; pass++) for (const m of movers) [x, z] = beside(x, z, m, BODY, 0);
  return [x, z] as const;
}

/** The cars and the players on foot as they are now. `parked` is the player's own car while they walk. */
export function movers(ctx: Ctx, parked: () => (Box & { y: number }) | undefined) {
  /** Where the prototype's traffic was a frame ago, x and z pairs. */
  let was = new Float32Array(0);
  return (dt: number): Mover[] => {
    const out: Mover[] = [];
    const person = (x: number, y: number, z: number) =>
      out.push({ x, y, z, yaw: 0, halfWidth: 0.2, halfLength: 0.2, speed: 0 });
    const player = ctx.find('player');
    const fleet = ctx.find('fleet');
    if (player?.onFoot) person(player.position.x, player.position.y, player.position.z);
    else if (player && fleet) {
      const { width, length } = fleet.info[player.car];
      const { x, y, z } = player.position;
      out.push({ x, y, z, yaw: player.yaw, halfWidth: width / 2, halfLength: length / 2, speed: player.speed });
    }
    const own = parked();
    if (own) out.push({ ...own, speed: 0 });
    for (const r of ctx.find('link')?.others() ?? []) {
      if (r.flags & Flag.OnFoot) person(r.x, r.y, r.z);
      else if (r.look.kind !== 'walker') {
        // As vehicles/others.ts names the model; one that is not known is taken for a sedan.
        const size = fleet?.info[r.look.model.replace(/^(car|bus)-/, '')];
        out.push({ ...r, halfWidth: (size?.width ?? 1.9) / 2, halfLength: (size?.length ?? 4.6) / 2 });
      }
    }
    // Connected, the painted cars are not there, and the server's are in the list already.
    const cars = ctx.find('solidCars')?.live ? undefined : ctx.find('world')?.cars;
    if (cars && fleet) {
      const { matrices, count } = cars;
      const known = was.length === count * 2;
      if (!known) was = new Float32Array(count * 2);
      for (let i = 0; i < count; i++) {
        const [x, y, z] = [matrices[i * 16 + 12], matrices[i * 16 + 13], matrices[i * 16 + 14]];
        const yaw = Math.atan2(matrices[i * 16 + 8], matrices[i * 16 + 10]);
        const went = (x - was[i * 2]) * Math.sin(yaw) + (z - was[i * 2 + 1]) * Math.cos(yaw);
        // A car that starts its round again jumps: that is not speed.
        const speed = known && Math.abs(went) < 30 * dt ? went / dt : 0;
        was.set([x, z], i * 2);
        // Farther off nobody can tell who walks through whom.
        const eye = ctx.stage.camera.position;
        if (Math.abs(x - eye.x) > NEAR || Math.abs(z - eye.z) > NEAR) continue;
        out.push({ x, y, z, yaw, halfWidth: fleet.size[i * 3], halfLength: fleet.size[i * 3 + 2], speed });
      }
    }
    return out;
  };
}
