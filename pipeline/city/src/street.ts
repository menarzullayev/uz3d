/** Geometry of what lies on and beside a carriageway: kerbs, ditches, zebra bars and bridge decks, in city metres. */
import { type Color, type Point, rgb, sides } from './mesh.ts';

export interface Face {
  points: Point[];
  /** The side that is seen. */
  out: Point;
  color: Color;
  /** Given where the client draws by it; faces without have none. */
  uv?: [number, number][];
}
/** Height of the ground at a place. */
type Ground = (x: number, z: number) => number;

const KERB = rgb('aba9a1');
const DITCH = rgb('35473c');
const PAINT = rgb('d6d6d0');
const CONCRETE = rgb('8f8b83');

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

/** The point that lies `t` of the way from one to the other. */
export const along = (a: Point, b: Point, t: number): Point => [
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

const up: Point = [0, 1, 0];
const raised = ([x, y, z]: Point, by: number): Point => [x, y + by, z];
/** An edge point at the height of its own ground, as the carriageway lies. */
const laid = (edge: Point, middle: Point, ground: Ground): Point => [
  edge[0],
  middle[1] + ground(edge[0], edge[2]) - ground(middle[0], middle[2]),
  edge[2],
];

/**
 * Kerbs of both sides of a carriageway whose middle line is `line`, and the irrigation ditch of an old street. A piece
 * from one point to another that `bare` holds for is left out. `before` and `after` are where the street goes on beyond
 * its ends: its kerbs bend towards there.
 */
export function kerbs(
  line: Point[],
  width: number,
  ground: Ground,
  ditch: boolean,
  bare: (from: Point, to: Point) => boolean = () => false,
  before?: Point,
  after?: Point,
): Face[] {
  if (line.length < 2) return [];
  const faces: Face[] = [];
  const at = (extra: number, side: 0 | 1) =>
    sides(line, width + extra * 2, before, after).map((e, i) => laid(e[side], line[i], ground));
  for (const side of [0, 1] as const) {
    const [inner, outer] = [at(0, side), at(0.25, side)];
    const [from, to] = ditch ? [at(0.7, side), at(1.15, side)] : [[], []];
    for (let k = 0; k + 1 < line.length; k++) {
      if (!bare(outer[k], outer[k + 1])) {
        const face = [inner[k], inner[k + 1], raised(inner[k + 1], 0.15), raised(inner[k], 0.15)];
        faces.push({ points: face, out: [line[k][0] - inner[k][0], 0, line[k][2] - inner[k][2]], color: KERB });
        const top = [inner[k], inner[k + 1], outer[k + 1], outer[k]].map((p) => raised(p, 0.15));
        faces.push({ points: top, out: up, color: KERB });
      }
      // uv.x from -1 to -2 is the way across the ditch: the client draws its lips by it, at no extra triangle.
      const across: Face['uv'] = [
        [-1, 0],
        [-1, 0],
        [-2, 0],
        [-2, 0],
      ];
      if (ditch && !bare(to[k], to[k + 1]))
        faces.push({ points: [from[k], from[k + 1], to[k + 1], to[k]], out: up, color: DITCH, uv: across });
    }
  }
  return faces;
}

/** The painted bars of a crossing, just above the road, which runs straight from one edge to the other. */
export function zebra(crossing: Zebra, ground: Ground): Face[] {
  const [x, z, ux, uz, width] = crossing;
  const half = width / 2;
  const [left, right] = [ground(x + uz * half, z - ux * half), ground(x - uz * half, z + ux * half)];
  const height = (px: number, pz: number) => {
    const across = (-(px - x) * uz + (pz - z) * ux + half) / width;
    return left + (right - left) * across + 0.22;
  };
  return stripes(crossing).map((bar) => ({
    points: bar.map(([px, , pz]): Point => [px, height(px, pz), pz]),
    out: up,
    color: PAINT,
  }));
}

/** Whether a pillar that reaches up to `head` may stand at a place. */
export type Free = (x: number, z: number, head: number) => boolean;

/** Thickness of a bridge deck. */
const DECK = 0.9;

/**
 * Where a bridge along `line` needs a pillar: every 24 m where it is high enough and `free` says that nothing runs under
 * it there. `foot` and `head` are the heights it spans.
 */
export function pillars(line: Point[], ground: Ground, free: Free) {
  const out: { x: number; z: number; foot: number; head: number }[] = [];
  let run = 12;
  for (let k = 0; k + 1 < line.length; k++) {
    const [a, b] = [line[k], line[k + 1]];
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    for (; run < length; run += 24) {
      const [x, y, z] = along(a, b, run / length);
      const [foot, head] = [ground(x, z) - 0.5, y - DECK];
      if (head - foot >= 3 && free(x, z, head)) out.push({ x, z, foot, head });
    }
    run -= length;
  }
  return out;
}

/** The sides and underside of a deck along `line`, and its pillars. */
export function deck(line: Point[], width: number, ground: Ground, free: Free): Face[] {
  const faces: Face[] = [];
  const edge = sides(line, width);
  for (let k = 0; k + 1 < line.length; k++) {
    for (const side of [0, 1] as const) {
      const [a, b] = [edge[k][side], edge[k + 1][side]];
      const out: Point = [a[0] - line[k][0], 0, a[2] - line[k][2]];
      faces.push({ points: [a, b, raised(b, -DECK), raised(a, -DECK)], out, color: CONCRETE });
    }
    const under = [edge[k][0], edge[k + 1][0], edge[k + 1][1], edge[k][1]].map((p) => raised(p, -DECK));
    faces.push({ points: under, out: [0, -1, 0], color: CONCRETE });
  }
  const corners = [
    [-0.6, -0.6],
    [0.6, -0.6],
    [0.6, 0.6],
    [-0.6, 0.6],
  ];
  for (const { x, z, foot, head } of pillars(line, ground, free))
    for (let i = 0; i < 4; i++) {
      const [[px, pz], [qx, qz]] = [corners[i], corners[(i + 1) % 4]];
      const points: Point[] = [
        [x + px, foot, z + pz],
        [x + qx, foot, z + qz],
        [x + qx, head, z + qz],
        [x + px, head, z + pz],
      ];
      faces.push({ points, out: [px + qx, 0, pz + qz], color: CONCRETE });
    }
  return faces;
}
