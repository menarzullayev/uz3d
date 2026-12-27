/** Footways are not drawn under what stands on them: the metro entrances. */
import type { Road } from './lift.ts';

/** A convex outline, its corners in order. */
export type Ring = [x: number, z: number][];

/** The plain pavilion is 4.4 x 6.4 m and may face any way: a circle round it, this many corners outside the circle. */
const PAVILION = 3.9;
const CORNERS = 12;

export function hull(points: Ring): Ring {
  const sorted = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Ring) => {
    const out: Ring = [];
    for (const [x, z] of list) {
      while (out.length > 1) {
        const [[ax, az], [bx, bz]] = out.slice(-2);
        if ((bx - ax) * (z - az) - (bz - az) * (x - ax) > 0) break;
        out.pop();
      }
      out.push([x, z]);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.toReversed())];
}

/**
 * The outlines footways keep off. `named` are the entrances that have a model of their own (assets/places): the plain
 * pavilion is not put at theirs. `entrances` is [x, z, ...]: the metro's and the step of every door of a place.
 */
export function entranceRings(entrances: number[], named: Ring[]): Ring[] {
  const middles = named.map((ring) => {
    const [x, z] = [0, 1].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / ring.length);
    return [x, z, Math.max(...ring.map((p) => Math.hypot(p[0] - x, p[1] - z)))];
  });
  const out = [...named];
  const r = PAVILION / Math.cos(Math.PI / CORNERS);
  for (let i = 0; i < entrances.length; i += 2) {
    const [x, z] = [entrances[i], entrances[i + 1]];
    if (middles.some(([nx, nz, nr]) => Math.hypot(x - nx, z - nz) < nr + PAVILION)) continue;
    out.push(
      Array.from({ length: CORNERS }, (_, k) => {
        const a = (k / CORNERS) * 2 * Math.PI;
        return [x + r * Math.cos(a), z + r * Math.sin(a)];
      }),
    );
  }
  return out;
}

/** From where to where, in metres along a line, paving `half` wide on each side of it would lie on a ring. */
function over(ring: Ring, x0: number, z0: number, ux: number, uz: number, half: number) {
  // The ring as the line sees it: how far along, how far beside.
  const seen = ring.map(([x, z]) => [(x - x0) * ux + (z - z0) * uz, (z - z0) * ux - (x - x0) * uz]);
  const along: number[] = [];
  seen.forEach(([a, b], i) => {
    const [c, d] = seen[(i + 1) % seen.length];
    if (Math.abs(b) <= half) along.push(a);
    for (const side of [-half, half]) if ((b - side) * (d - side) < 0) along.push(a + ((c - a) * (side - b)) / (d - b));
  });
  return [Math.min(...along), Math.max(...along)];
}

/**
 * The parts of a way whose paving, `width` wide, stays off the rings; the way itself when none touches it.
 * shortcut: the mitre at a bend may reach into a ring by up to half the width. No entrance of today's city has one there;
 * clip the mitres when one does.
 */
export function clearWay(road: Road, rings: Ring[]): Road[] {
  const { line, y, width } = road;
  const pieces: { line: number[]; y: number[] }[] = [];
  let piece: (typeof pieces)[number] | undefined;
  let cut = false;
  for (let i = 0; i + 1 < y.length; i++) {
    const [x0, z0, x1, z1] = [line[i * 2], line[i * 2 + 1], line[i * 2 + 2], line[i * 2 + 3]];
    const length = Math.hypot(x1 - x0, z1 - z0);
    if (!length) continue;
    const [ux, uz] = [(x1 - x0) / length, (z1 - z0) / length];
    // The stretches of this piece of line that the paving must not have.
    const taken: [number, number][] = [];
    for (const ring of rings) {
      // Most are far away.
      if (Math.abs(ring[0][0] - x0) > length + 50 || Math.abs(ring[0][1] - z0) > length + 50) continue;
      const [start, end] = over(ring, x0, z0, ux, uz, width / 2);
      // Nothing of the ring beside the line gives an empty stretch, from +Infinity to -Infinity.
      if (end > start && end > 0 && start < length) taken.push([start, end]);
    }
    taken.sort((a, b) => a[0] - b[0]);
    cut ||= taken.length > 0;
    let from = 0;
    for (const [start, end] of [...taken, [length, length]]) {
      // A sliver with both ends on one spot would have no direction to widen across.
      if (start > from + 1e-6) {
        const at = (t: number) => [x0 + ux * t, z0 + uz * t];
        const up = (t: number) => y[i] + ((y[i + 1] - y[i]) * t) / length;
        // It goes on from the piece before only if nothing was taken at the joint.
        if (!piece || from > 0) pieces.push((piece = { line: at(from), y: [up(from)] }));
        const to = Math.min(start, length);
        piece.line.push(...at(to));
        piece.y.push(up(to));
        if (to < length) piece = undefined;
      } else if (from < length) piece = undefined;
      from = Math.max(from, end);
    }
  }
  return cut ? pieces.map((p) => ({ ...road, ...p })) : [road];
}
