/** Geometry of what lies on and beside a carriageway: where kerbs stop, and zebra stripes. */

export type Point = [x: number, y: number, z: number];

/** A zebra crossing: its middle, the direction of the road under it and the width of that road. */
export type Zebra = [x: number, z: number, ux: number, uz: number, width: number];

/**
 * How far from each junction a kerb has to stop, metres: half the widest carriageway that meets there and a little
 * more. A node with only two road ends is the road going on.
 */
export function junctions(roads: { a: string; b: string; width: number; drive: boolean }[]) {
  const at = new Map<string, number[]>();
  for (const { a, b, width, drive } of roads)
    if (drive)
      for (const node of [a, b]) {
        const widths = at.get(node);
        if (widths) widths.push(width);
        else at.set(node, [width]);
      }
  const out = new Map<string, number>();
  for (const [node, widths] of at) if (widths.length > 2) out.set(node, Math.max(...widths) / 2 + 1);
  return out;
}

const along = (a: Point, b: Point, t: number): Point => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** The polyline without its first `start` and last `end` metres; nothing when that is all of it. */
export function trim(points: Point[], start: number, end: number): Point[] {
  const run = [0];
  for (let i = 1; i < points.length; i++)
    run.push(run[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][2] - points[i - 1][2]));
  const to = run[run.length - 1] - end;
  if (to - start < 0.5) return [];
  const at = (d: number) => {
    const i = Math.max(
      1,
      run.findIndex((r) => r >= d),
    );
    return along(points[i - 1], points[i], (d - run[i - 1]) / (run[i] - run[i - 1] || 1));
  };
  return [at(start), ...points.filter((_, i) => run[i] > start && run[i] < to), at(to)];
}

/** The white bars of a crossing as flat quads at height 0: 3 m long, half a metre wide and apart. */
export function stripes([x, z, ux, uz, width]: Zebra): Point[][] {
  const count = Math.floor((width - 0.5) / 1);
  const first = -(count - 1) / 2;
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const side = first + i;
    const corner = (l: number, s: number): Point => [x + ux * l - uz * (side + s), 0, z + uz * l + ux * (side + s)];
    return [corner(-1.5, -0.25), corner(1.5, -0.25), corner(1.5, 0.25), corner(-1.5, 0.25)];
  });
}
