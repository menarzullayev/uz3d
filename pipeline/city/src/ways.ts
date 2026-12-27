/** Footways are not drawn under what stands on them: the metro entrances. */
import type { Road } from './lift.ts';

export type Circle = [x: number, z: number, r: number];

/**
 * Entrances that have a model of their own (team art), as the middle and half diagonal of its outline. The plain pavilion
 * is not put there.
 * shortcut: kept by hand while one station has such a model; read them from assets/registry when there are more.
 */
export const NAMED: Circle[] = [[-1309.2, 678.45, 4.5]]; // Kosmonavtlar
/** Half the diagonal of the plain pavilion, 4.4 x 6.4 m, which may face any way. */
const PAVILION = 3.9;

/** Where there is nothing but an entrance: one circle for each. `entrances` is [x, z, ...]. */
export function entranceCircles(entrances: number[]): Circle[] {
  const out = [...NAMED];
  for (let i = 0; i < entrances.length; i += 2) {
    const [x, z] = [entrances[i], entrances[i + 1]];
    if (!NAMED.some(([nx, nz, r]) => Math.hypot(x - nx, z - nz) < r + PAVILION)) out.push([x, z, PAVILION]);
  }
  return out;
}

/** The parts of a way whose paving, `width` wide, stays off the circles; the way itself when none touches it. */
export function clearWay(road: Road, circles: Circle[]): Road[] {
  const { line, y, width } = road;
  const pieces: { line: number[]; y: number[] }[] = [];
  let piece: (typeof pieces)[number] | undefined;
  let cut = false;
  for (let i = 0; i + 1 < y.length; i++) {
    const [x0, z0, x1, z1] = [line[i * 2], line[i * 2 + 1], line[i * 2 + 2], line[i * 2 + 3]];
    const length = Math.hypot(x1 - x0, z1 - z0);
    if (!length) continue;
    const [ux, uz] = [(x1 - x0) / length, (z1 - z0) / length];
    // The stretches of this piece of line, in metres from its start, that the paving must not have.
    const taken: [number, number][] = [];
    for (const [x, z, r] of circles) {
      const along = (x - x0) * ux + (z - z0) * uz;
      const beside = Math.max(0, Math.abs((x - x0) * uz - (z - z0) * ux) - width / 2);
      if (beside >= r) continue;
      const half = Math.sqrt(r * r - beside * beside);
      if (along + half > 0 && along - half < length) taken.push([along - half, along + half]);
    }
    taken.sort((a, b) => a[0] - b[0]);
    cut ||= taken.length > 0;
    let from = 0;
    for (const [start, end] of [...taken, [length, length]]) {
      if (start > from) {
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
