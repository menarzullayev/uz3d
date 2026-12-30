/** Triangles collected for one tile file, and the shapes of the city made of them. x east, y up, z south. */
import { TILE, type TileId, tileBounds } from '@uz3d/core';
import earcut from 'earcut';
import { type Grid, sample } from './grid.ts';
import type { Building } from './merge.ts';
import { area, centroid, minRect, simplify } from './shapes.ts';
import type { Wall } from './walls.ts';

export type Point = [number, number, number];
type Uv = [number, number];
export type Color = [number, number, number];

export class Mesh {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly uv: number[] = [];
  /**
   * What the client's shader draws at each vertex. A wall: the layer of the facade texture plus 16 times a number of
   * the building's own. A carriageway: lanes forward plus 16 times lanes backward where they are painted.
   */
  readonly code: number[] = [];
  /**
   * Which of the things lying on one another a vertex of the ground belongs to: the client draws a higher one a hair
   * nearer, so that from afar, where their centimetres are lost, it still covers. 0 is the ground itself.
   */
  readonly lifts: number[] = [];
  /** The lift of the vertices added from now on. */
  lift = 0;
  readonly index: number[] = [];
  private readonly textured: boolean;
  constructor(textured = false) {
    this.textured = textured;
  }
  get triangles() {
    return this.index.length / 3;
  }
  vertex(p: Point, n: Point, color?: Color, uv: Uv = [0, 0], layer = 0) {
    this.position.push(...p);
    this.normal.push(...n);
    this.lifts.push(this.lift);
    if (color) this.color.push(...color);
    if (this.textured) {
      this.uv.push(...uv);
      this.code.push(layer);
    }
    return this.position.length / 3 - 1;
  }
  /** A flat convex side, its corners in order, turned to face `out` whichever way they were given. */
  face(points: Point[], out: Point, color: Color, uv?: Uv[], layer = 0) {
    const [a, b, c] = points;
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n: Point = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(...n);
    if (!length) return;
    const flip = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0;
    n = n.map((v) => (flip ? -v : v) / length) as Point;
    const first = this.position.length / 3;
    points.forEach((p, i) => this.vertex(p, n, color, uv?.[i], layer));
    for (let i = 1; i + 1 < points.length; i++)
      this.index.push(first, first + (flip ? i + 1 : i), first + (flip ? i : i + 1));
  }
  /** A level polygon with holes at height y, seen from above (`up` 1) or from below (-1). */
  polygon(rings: number[][], y: number, up: 1 | -1, color: Color) {
    const flat: number[] = [];
    const holes: number[] = [];
    for (const [i, ring] of rings.entries()) {
      if (i) holes.push(flat.length / 2);
      flat.push(...ring);
    }
    const first = this.position.length / 3;
    for (let i = 0; i < flat.length; i += 2) this.vertex([flat[i], y, flat[i + 1]], [0, up, 0], color);
    const t = earcut(flat, holes);
    for (let i = 0; i < t.length; i += 3) {
      const [a, b, c] = [t[i] * 2, t[i + 1] * 2, t[i + 2] * 2];
      // Positive: counterclockwise in (x, z), which with z pointing south is seen from below.
      const turn =
        (flat[b] - flat[a]) * (flat[c + 1] - flat[a + 1]) - (flat[b + 1] - flat[a + 1]) * (flat[c] - flat[a]);
      const swap = turn * up > 0;
      this.index.push(first + t[i], first + t[i + (swap ? 2 : 1)], first + t[i + (swap ? 1 : 2)]);
    }
  }
}

/** Colours are written as seen on screen; the files store them linear. */
export const rgb = (hex: string): Color =>
  [0, 2, 4].map((i) => Math.round(255 * (Number.parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2)) as Color;
const colors = (...hex: string[]) => hex.map(rgb);

const WALLS: Record<Building['kind'], Color[]> = {
  house: colors('e8dcc8', 'd9c3a0', 'c9a98a', 'ede6da'),
  khrushchevka: colors('cfc4b0', 'b9ad9c', 'd8d0c2'),
  panel: colors('d6d3cc', 'c4c9cc', 'cdbfa8'),
  tower: colors('aebfcf', 'c9ced4'),
  office: colors('b8c2c9', 'd2cbbf'),
  shop: colors('d9b98c', 'c7d0d6'),
  industrial: colors('a3a49f', '8f9499'),
  school: colors('e3d3b3'),
  hospital: colors('e6e8ea'),
  worship: colors('d8c9a5'),
  garage: colors('9a938a'),
  greenhouse: colors('cfe8e0'),
  canopy: colors('b0b4b8'),
  other: colors('c8beb0', 'b7aca0'),
};
const PITCHED = colors('8a3b2e', '6e6f72', '4f6d5a', '8d4a35');
const FLAT = colors('7d7a74', '8b857c');
const DOME = rgb('2f7f8f');

/** The layers of the client's facade texture (apps/web/src/world/atlas.ts), in its order. */
export const FACADES = [
  'plain',
  'house',
  'khrushchevka',
  'panel',
  'tower',
  'office',
  'shop',
  'industrial',
  'public',
  'worship',
  'garage',
  'gate',
  'yard',
] as const;
const FACADE: Record<Building['kind'], (typeof FACADES)[number]> = {
  house: 'house',
  khrushchevka: 'khrushchevka',
  panel: 'panel',
  tower: 'tower',
  office: 'office',
  shop: 'shop',
  industrial: 'industrial',
  school: 'public',
  hospital: 'public',
  worship: 'worship',
  garage: 'garage',
  greenhouse: 'plain',
  canopy: 'plain',
  other: 'office',
};

const hash = (id: string) => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** Where the windows of a facade begin, as a share of its bay: a thing within that of a joint covers none. */
const BLANK: Partial<Record<(typeof FACADES)[number], number>> = {
  plain: 0.5,
  industrial: 0.5,
  worship: 0.4,
  house: 0.32,
  khrushchevka: 0.22,
  panel: 0.2,
  public: 0.14,
};

/** Bays of the wall that ends at corner `i`, about 3 m each. */
const bays = (ring: number[], i: number) => {
  const j = (i || ring.length) - 2;
  return Math.round(Math.hypot(ring[i] - ring[j], ring[i + 1] - ring[j + 1]) / 3);
};

/** A mahalla house has its yard gate in one bay: the corner its wall ends at, and the bay. */
function yardGate(b: Building, ring: number[]) {
  // shortcut: on the longest wall, not the one along the street; choose by the road graph if fronts start to matter.
  let front = 0;
  for (let i = 2; i < ring.length; i += 2) if (bays(ring, i) > bays(ring, front)) front = i;
  if (b.kind !== 'house' || b.levels !== 1 || bays(ring, front) < 2) return;
  return { front, bay: hash(b.id) % bays(ring, front) };
}

/**
 * The places at the foot of a building's outer walls where a thing `half` metres to each side of its middle covers no
 * window and no gate: joints between bays. [x, z, nx, nz]: a point of the wall and the way out of it.
 */
export function blankSpots(b: Building, half: number) {
  const out: [number, number, number, number][] = [];
  const blank = BLANK[FACADE[b.kind]];
  if (!blank || b.from || b.kind === 'canopy') return out;
  const ring = area(b.rings[0]) > 0 ? b.rings[0] : reversed(b.rings[0]);
  const gate = yardGate(b, ring);
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i || ring.length) - 2;
    const [ax, az, bx, bz] = [ring[j], ring[j + 1], ring[i], ring[i + 1]];
    const u = bays(ring, i);
    const length = Math.hypot(bx - ax, bz - az);
    for (let k = 1; k < u; k++) {
      if (blank * (length / u) < half - 0.05 || (gate?.front === i && (k === gate.bay || k === gate.bay + 1))) continue;
      out.push([ax + ((bx - ax) * k) / u, az + ((bz - az) * k) / u, (bz - az) / length, (ax - bx) / length]);
    }
  }
  return out;
}

/** Every edge of the ring turns the same way seen from the point: a roof can rise from it. */
const seesAll = (ring: number[], x: number, z: number) => {
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
    if ((ring[i] - ring[j]) * (z - ring[j + 1]) - (ring[i + 1] - ring[j + 1]) * (x - ring[j]) <= 0) return false;
  return true;
};

/** Turns left at every corner: a ridge between two of its sides stays inside. */
const convex = (ring: number[]) => {
  const n = ring.length;
  for (let i = 0; i < n; i += 2) {
    const [ax, az, bx, bz, cx, cz] = [0, 1, 2, 3, 4, 5].map((k) => ring[(i + k) % n]);
    if ((bx - ax) * (cz - bz) - (bz - az) * (cx - bx) < 0) return false;
  }
  return true;
};

/** A canopy is open: its roof rests on posts at the corners of its outline, never more than this far apart. */
const SPAN = 6;
/** The depth of the roof and of the painted band round its edge. */
const DEEP = 0.45;
const BAND = colors('2f6b4f', '2b5c8a', '8a3b2f', 'b0802a');
const STEEL = rgb('6d7378');

/** Where the posts of a canopy stand: x, z of each. */
export function columns(b: Building) {
  const ring = b.rings[0];
  const out: [number, number][] = [];
  for (let i = 0; i < ring.length; i += 2) {
    const [ax, az, bx, bz] = [ring[i], ring[i + 1], ring[(i + 2) % ring.length], ring[(i + 3) % ring.length]];
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / SPAN) || 1;
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

/** The roof of a canopy with its band, painted in turns by the metre or so of a signboard, on posts near by. */
function canopy(mesh: Mesh, b: Building, rings: number[][], level: number, top: number) {
  const roof = WALLS.canopy[0];
  const paint = BAND[hash(b.id) % BAND.length];
  mesh.polygon(rings, top, 1, roof);
  mesh.polygon(rings, top - DEEP, -1, roof.map((v) => Math.round(v * 0.5)) as Color);
  for (const ring of rings)
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i || ring.length) - 2;
      const [ax, az, bx, bz] = [ring[j], ring[j + 1], ring[i], ring[i + 1]];
      const parts = level < 2 ? Math.ceil(Math.hypot(bx - ax, bz - az) / 4) || 1 : 1;
      const at = (k: number, y: number): Point => [ax + ((bx - ax) * k) / parts, y, az + ((bz - az) * k) / parts];
      for (let k = 0; k < parts; k++)
        mesh.face(
          [at(k, top - DEEP), at(k + 1, top - DEEP), at(k + 1, top), at(k, top)],
          [bz - az, 0, ax - bx],
          k % 2 ? roof : paint,
        );
    }
}

/** A square post of a canopy, a quarter of a metre thick. */
function post(mesh: Mesh, x: number, z: number, bottom: number, top: number) {
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a, b]) => [x + a * 0.12, z + b * 0.12]);
  corners.forEach(([ax, az], i) => {
    const [bx, bz] = corners[(i + 1) % 4];
    mesh.face(
      [
        [ax, bottom, az],
        [bx, bottom, bz],
        [bx, top, bz],
        [ax, top, az],
      ],
      [(ax + bx) / 2 - x, 0, (az + bz) / 2 - z],
      STEEL,
    );
  });
}

/**
 * One building into the mesh of the tile whose corner is (ox, oz). Far levels get less: 0 has pitched roofs, 1 a
 * simpler outline, 2 and up a box. `shift` moves it to the ground of the level's coarser terrain. `feet` are the posts
 * a canopy stands on.
 */
export function addBuilding(
  mesh: Mesh,
  b: Building,
  level: number,
  ox: number,
  oz: number,
  shift: number,
  feet = columns(b),
) {
  const local = (ring: number[]) => ring.map((v, i) => v - (i % 2 ? oz : ox));
  let rings = b.rings.map(local);
  if (level >= 2) rings = [minRect(rings[0])];
  else if (level === 1) rings = rings.map((r) => simplify(r, 1.5));
  // The outline counterclockwise in (x, z), holes clockwise: then (dz, -dx) of an edge points out of the walls.
  rings = rings.map((r, i) => (area(r) > 0 === (i === 0) ? r : reversed(r)));

  if (b.kind === 'canopy') {
    const top = b.base + shift + b.height;
    canopy(mesh, b, rings, level, top);
    // Posts are too thin to be seen from far off.
    if (level < 2) for (const [x, z] of feet) post(mesh, x - ox, z - oz, b.base + shift - 1, top - DEEP);
    return;
  }

  const h = hash(b.id);
  const wall = WALLS[b.kind][h % WALLS[b.kind].length];
  const pitched = b.roof !== 'flat';
  const roofColor =
    b.roof === 'dome' ? DOME : pitched ? PITCHED[(h >>> 8) % PITCHED.length] : FLAT[(h >>> 8) % FLAT.length];

  const ground = b.base + shift;
  // A metre into the ground, so that no gap opens on a slope.
  const bottom = b.from ? ground + b.from : ground - 1;
  const box = minRect(rings[0]);
  const short = Math.min(Math.hypot(box[2] - box[0], box[3] - box[1]), Math.hypot(box[4] - box[2], box[5] - box[3]));
  const rise = pitched ? Math.min(b.roof === 'dome' ? 8 : 3, short * 0.35, b.height / 2) : 0;
  // A measured height includes the roof; a guessed one is that of the walls.
  const eave = ground + b.height - (b.source === 'height' ? rise : 0);
  // Without the pitched roof the walls go up half of it, so that the size hardly changes between levels.
  const top = level ? eave + rise / 2 : eave;

  // Floor lines meet the ground, and a wall holds a whole number of bays, about 3 m each.
  const floor = (top - ground) / b.levels;
  // Two buildings of a kind do not light the same windows.
  const own = ((hash(b.id) >>> 8) % 16) * 16;
  const layer = own + FACADES.indexOf(FACADE[b.kind]);
  const v = (bottom - ground) / floor;
  const gate = yardGate(b, rings[0]);
  for (const ring of rings)
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i || ring.length) - 2;
      const [ax, az, bx, bz] = [ring[j], ring[j + 1], ring[i], ring[i + 1]];
      const u = bays(ring, i);
      /** The part of the wall from bay `from` to bay `to`. */
      const part = (from: number, to: number, shown: number) => {
        const [s, t] = u ? [from / u, to / u] : [0, 1];
        mesh.face(
          [
            [ax + (bx - ax) * s, bottom, az + (bz - az) * s],
            [ax + (bx - ax) * t, bottom, az + (bz - az) * t],
            [ax + (bx - ax) * t, top, az + (bz - az) * t],
            [ax + (bx - ax) * s, top, az + (bz - az) * s],
          ],
          [bz - az, 0, ax - bx],
          wall,
          [
            [from, v],
            [to, v],
            [to, b.levels],
            [from, b.levels],
          ],
          shown,
        );
      };
      if (gate && ring === rings[0] && i === gate.front) {
        if (gate.bay) part(0, gate.bay, layer);
        part(gate.bay, gate.bay + 1, own + FACADES.indexOf('gate'));
        if (gate.bay + 1 < u) part(gate.bay + 1, u, layer);
      } else part(0, u, u ? layer : FACADES.indexOf('plain'));
    }
  if (b.from && !level) mesh.polygon(rings, bottom, -1, wall);

  const [outline] = rings;
  const ridge = eave + rise;
  const n = outline.length / 2;
  if (!level && rise && rings.length === 1) {
    if (n === 4 && convex(outline) && (b.roof === 'gabled' || b.roof === 'round')) {
      const p = [0, 1, 2, 3].map((i) => [outline[i * 2], eave, outline[i * 2 + 1]] as Point);
      const length = (i: number) => Math.hypot(p[(i + 1) % 4][0] - p[i][0], p[(i + 1) % 4][2] - p[i][2]);
      // The ridge joins the middles of the two shorter sides.
      const s = length(0) + length(2) <= length(1) + length(3) ? 0 : 1;
      const [a, c, d, e] = [0, 1, 2, 3].map((i) => p[(i + s) % 4]);
      const mid = (q: Point, r: Point): Point => [(q[0] + r[0]) / 2, ridge, (q[2] + r[2]) / 2];
      const [m1, m2] = [mid(a, c), mid(d, e)];
      mesh.face([c, d, m2, m1], [0, 1, 0], roofColor);
      mesh.face([e, a, m1, m2], [0, 1, 0], roofColor);
      mesh.face([a, c, m1], [c[2] - a[2], 0, a[0] - c[0]], wall);
      mesh.face([d, e, m2], [e[2] - d[2], 0, d[0] - e[0]], wall);
      return;
    }
    const [cx, cz] = centroid(outline);
    if (seesAll(outline, cx, cz)) {
      for (let i = 0, j = outline.length - 2; i < outline.length; j = i, i += 2)
        mesh.face(
          [
            [outline[j], eave, outline[j + 1]],
            [outline[i], eave, outline[i + 1]],
            [cx, ridge, cz],
          ],
          [0, 1, 0],
          roofColor,
        );
      return;
    }
  }
  mesh.polygon(rings, top, 1, roofColor);
}

const reversed = (ring: number[]) => {
  const out: number[] = [];
  for (let i = ring.length - 2; i >= 0; i -= 2) out.push(ring[i], ring[i + 1]);
  return out;
};

/** Cells along a tile side, the same at every level. */
const CELLS = 16;

/** The height of the terrain mesh of a level, which is coarser than the grid the farther it is seen from. */
export function meshHeight(grid: Grid, level: number, x: number, z: number): number {
  const step = (TILE * 2 ** level) / CELLS;
  const i = Math.floor(x / step);
  const j = Math.floor(z / step);
  const u = x / step - i;
  const v = z / step - j;
  const h = (di: number, dj: number) => sample(grid, (i + di) * step, (j + dj) * step);
  return v >= u
    ? h(0, 0) + v * (h(0, 1) - h(0, 0)) + u * (h(1, 1) - h(0, 1))
    : h(0, 0) + u * (h(1, 0) - h(0, 0)) + v * (h(1, 1) - h(1, 0));
}

/** What shows of the ground where nothing lies on it. */
const EARTH = rgb('8f8a74');
/** One of the two triangles of a cell of the ground, by the cell's place in the grid of its level. */
export const halfKey = (i: number, j: number, half: 0 | 1) => `${i} ${j} ${half}`;

/** Several meshes of one tile as one, which the client draws in one call. */
export function joined(meshes: (Mesh | undefined)[]): Mesh {
  const all = meshes.filter((m) => m !== undefined);
  const textured = all.some((m) => m.uv.length > 0);
  const out = new Mesh(textured);
  for (const m of all) {
    const first = out.position.length / 3;
    const vertices = m.position.length / 3;
    for (const v of m.position) out.position.push(v);
    for (const v of m.normal) out.normal.push(v);
    for (const v of m.color) out.color.push(v);
    for (const v of m.lifts) out.lifts.push(v);
    for (const i of m.index) out.index.push(first + i);
    if (!textured) continue;
    for (let i = 0; i < 2 * vertices; i++) out.uv.push(m.uv[i] ?? 0);
    for (let i = 0; i < vertices; i++) out.code.push(m.code[i] ?? 0);
  }
  return out;
}

/**
 * The ground of a tile, with a skirt that hides the seam to a neighbour of another level. `floor` gives the colour of the
 * triangles a flat area covers whole: they are that area, so that nothing is drawn twice.
 */
export function terrainMesh(grid: Grid, t: TileId, floor: ReadonlyMap<string, Color> = new Map()): Mesh {
  const mesh = new Mesh();
  const { x, z, size } = tileBounds(t);
  const step = size / CELLS;
  for (let j = 0; j <= CELLS; j++)
    for (let i = 0; i <= CELLS; i++) {
      const [wx, wz] = [x + i * step, z + j * step];
      const dx = (sample(grid, wx - step, wz) - sample(grid, wx + step, wz)) / (2 * step);
      const dz = (sample(grid, wx, wz - step) - sample(grid, wx, wz + step)) / (2 * step);
      const length = Math.hypot(dx, 1, dz);
      mesh.vertex([i * step, sample(grid, wx, wz), j * step], [dx / length, 1 / length, dz / length], EARTH);
    }
  const at = (i: number, j: number) => j * (CELLS + 1) + i;
  const point = (k: number) => mesh.position.slice(k * 3, k * 3 + 3) as Point;
  /** A corner of the grid once more for each colour it has. */
  const painted = new Map<string, number>();
  const paint = (k: number, color: Color) => {
    const key = `${k} ${color}`;
    let v = painted.get(key);
    if (v === undefined)
      painted.set(key, (v = mesh.vertex(point(k), mesh.normal.slice(k * 3, k * 3 + 3) as Point, color)));
    return v;
  };
  for (let j = 0; j < CELLS; j++)
    for (let i = 0; i < CELLS; i++) {
      const [a, b, c, d] = [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)];
      for (const [half, three] of [
        [0, [a, b, c]],
        [1, [a, c, d]],
      ] as const) {
        const color = floor.get(halfKey(x / step + i, z / step + j, half));
        mesh.index.push(...(color ? three.map((k) => paint(k, color)) : three));
      }
    }
  const depth = 4 * 2 ** t.level;
  const sides: [(k: number) => number, Point][] = [
    [(k) => at(k, 0), [0, 0, -1]],
    [(k) => at(k, CELLS), [0, 0, 1]],
    [(k) => at(0, k), [-1, 0, 0]],
    [(k) => at(CELLS, k), [1, 0, 0]],
  ];
  for (const [vertex, out] of sides)
    for (let k = 0; k < CELLS; k++) {
      const [a, b] = [point(vertex(k)), point(vertex(k + 1))];
      // The skirt keeps the ground's normal, so that it is lit like the ground it stands in for.
      const n = mesh.normal.slice(vertex(k) * 3, vertex(k) * 3 + 3) as Point;
      const first = mesh.position.length / 3;
      for (const p of [a, b, [b[0], b[1] - depth, b[2]], [a[0], a[1] - depth, a[2]]] as Point[])
        mesh.vertex(p, n, EARTH);
      // Which way round the corners go depends on the direction the side runs in.
      const flip = (b[0] - a[0]) * out[2] - (b[2] - a[2]) * out[0] > 0;
      mesh.index.push(first, first + (flip ? 2 : 1), first + (flip ? 1 : 2));
      mesh.index.push(first, first + (flip ? 3 : 2), first + (flip ? 2 : 3));
    }
  return mesh;
}

export const ROAD = rgb('3a3b3d');
export const PATH = rgb('a59c8f');

/**
 * The left and right edge of a road at each of its points, as wide at a bend as on the straight. `first` and `last` are
 * the points before and after them, where another piece of the street goes on.
 */
export function sides(points: Point[], width: number, first?: Point, last?: Point): [Point, Point][] {
  const at = (i: number) => (i < 0 ? first : i < points.length ? points[i] : last);
  /** The unit vector across the road for the segment that starts at point i. */
  const across = (i: number): [number, number] | undefined => {
    const [a, b] = [at(i), at(i + 1)];
    if (!a || !b) return;
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    return length ? [-(b[2] - a[2]) / length, (b[0] - a[0]) / length] : undefined;
  };
  return points.map((p, i) => {
    const before = across(i - 1) ?? across(i) ?? [0, 0];
    const after = across(i) ?? before;
    const [mx, mz] = [before[0] + after[0], before[1] + after[1]];
    const length = Math.hypot(mx, mz);
    const [ux, uz] = length > 1e-6 ? [mx / length, mz / length] : before;
    // The mitre: longer the sharper the bend, at most twice, so that a hairpin grows no spike.
    const half = width / 2 / Math.max(0.5, ux * before[0] + uz * before[1]);
    return [
      [p[0] - ux * half, p[1], p[2] - uz * half],
      [p[0] + ux * half, p[1], p[2] + uz * half],
    ];
  });
}

/**
 * White, ochre and adobe plaster, buff and red brick (team art's tones); the paint of the gates; the iron of a
 * fence.
 */
const YARD = colors('d8cdbb', 'c9a87e', 'b59a76', 'b9946a', 'a06a52');
const GATES = colors('4f6f86', '7a4a32', '56704f');
const FENCE = rgb('5c6266');

/** Half of what stands between a wall's two faces: with no top to see, hardly anything. */
const HALF = 0.02;
/** To a step of 1/n: a short binary fraction packs to far less than any number. */
const rounded = (v: number, n: number) => Math.round(v * n) / n;
/**
 * A wall of a yard on the ground of a tile with its north-west corner at x, z: both faces. The city has 700,000 of these
 * pieces, so there is no top: the picture has the cap painted on it.
 */
export function addWall(mesh: Mesh, wall: Wall, x: number, z: number, ground: (x: number, z: number) => number) {
  const { line, height, kind, gate, tone } = wall;
  const color = kind ? FENCE : gate ? GATES[tone % GATES.length] : YARD[tone];
  // The picture of a yard wall has its darker foot and its cap.
  const layer = FACADES.indexOf(gate ? 'gate' : kind ? 'plain' : 'yard');
  for (let i = 2; i < line.length; i += 2) {
    const [ax, az, bx, bz] = [line[i - 2], line[i - 1], line[i], line[i + 1]];
    const length = Math.hypot(bx - ax, bz - az);
    const [nx, nz] = [(-(bz - az) / length) * HALF, ((bx - ax) / length) * HALF];
    const [ga, gb] = [ground(ax, az), ground(bx, bz)];
    const at = (px: number, y: number, pz: number, side: number): Point => [px - x + side * nx, y, pz - z + side * nz];
    const u = gate ? 1 : Math.max(0.25, rounded(length / 3, 4));
    // The picture starts at the ground; what is under it shows nothing.
    const foot = rounded(-0.3 / height, 32);
    const uv: Uv[] = [
      [0, foot],
      [u, foot],
      [u, 1],
      [0, 1],
    ];
    for (const side of [-1, 1])
      mesh.face(
        [
          at(ax, ga - 0.3, az, side),
          at(bx, gb - 0.3, bz, side),
          at(bx, gb + height, bz, side),
          at(ax, ga + height, az, side),
        ],
        [side * nx, 0, side * nz],
        color,
        uv,
        layer,
      );
  }
}
