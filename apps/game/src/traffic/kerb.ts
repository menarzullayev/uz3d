// Where the pavement is beside a place: a rider of a bus is not let down on a carriageway.
import type { Edge, Roads } from './roads.ts';

/** Side of a cell of the index, m; so far off the edge of a road counts as off it; no farther out is looked. */
const CELL = 50,
  CLEAR = 0.3,
  FARTHEST = 40;

export function createKerbs(roads: Roads) {
  /** The pieces of every road, by the cells they reach: ax, az, bx, bz, half the width. */
  const cells = new Map<string, [number, number, number, number, number][]>();
  for (const { line, width } of new Set<Edge>(roads.ways.map((w) => w.edge))) {
    const half = width / 2;
    for (let i = 2; i < line.length; i += 2) {
      const piece: [number, number, number, number, number] = [line[i - 2], line[i - 1], line[i], line[i + 1], half],
        [ax, az, bx, bz] = piece,
        r = half + CLEAR;
      for (let cx = Math.floor((Math.min(ax, bx) - r) / CELL); cx <= Math.floor((Math.max(ax, bx) + r) / CELL); cx++)
        for (
          let cz = Math.floor((Math.min(az, bz) - r) / CELL);
          cz <= Math.floor((Math.max(az, bz) + r) / CELL);
          cz++
        ) {
          const list = cells.get(`${cx} ${cz}`);
          if (list) list.push(piece);
          else cells.set(`${cx} ${cz}`, [piece]);
        }
    }
  }

  const onRoad = (x: number, z: number) =>
    !!cells.get(`${Math.floor(x / CELL)} ${Math.floor(z / CELL)}`)?.some(([ax, az, bx, bz, half]) => {
      const dx = bx - ax,
        dz = bz - az,
        t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(ax + dx * t - x, az + dz * t - z) < half + CLEAR;
    });

  /**
   * The first place off every road, going out to the right of a heading `yaw` from `x`, `z`, at least `from` metres;
   * nothing when a wide junction leaves none near.
   */
  return (x: number, z: number, yaw: number, from: number): [x: number, z: number] | undefined => {
    for (let out = from; out <= FARTHEST; out += 0.5) {
      const px = x - Math.cos(yaw) * out,
        pz = z + Math.sin(yaw) * out;
      if (!onRoad(px, pz)) return [px, pz];
    }
    return undefined;
  };
}
