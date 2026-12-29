// The 4 x 4 km prototype city, built in the browser from one JSON file. Stays until pipeline/city delivers real tiles.
import earcut from 'earcut';

export interface Mesh {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  uv?: Float32Array;
  index: Uint32Array;
}
export interface Tile {
  x: number;
  z: number;
  mesh: Mesh;
}
export interface Instances {
  mesh: Mesh;
  matrices: Float32Array;
  colors: Float32Array;
  count: number;
  x: number;
  z: number;
}
export interface World {
  buildings: Tile[];
  ground: Mesh;
  trees: Instances[];
  cars: Instances;
  people: Instances;
  /** Writes the matrices of all moving objects for time t (seconds). */
  animate(t: number): void;
  stats: Record<string, number>;
  /**
   * The ground round (x, z) first: resolves once its full-detail tiles are there. For before the first frame, while the
   * loading screen is up; nothing else of the city is fetched until `ready`. Only the streamed city has it.
   */
  settled?(x: number, z: number): Promise<void>;
  /**
   * The camera will soon be `up` metres over (x, z) and look along (dx, dz): what it sees there is fetched after what it sees now, and
   * kept, until the next call. Returns how many tiles of it are still to come. Only the streamed city has it.
   */
  ahead?(at?: { x: number; z: number; dx: number; dz: number; up: number }): () => number;
  /** Where a drive starts, if the city says: x, z and the way it faces. Only the streamed city has it. */
  start?: { x: number; z: number; yaw: number };
  /** For driving: closed outlines, tree trunks and wide streets, all in metres. */
  outlines: number[][];
  trunks: number[];
  streets: { p: number[]; width: number }[];
}
export type Vec3 = [number, number, number];
export const FACADE = { wall: 3.2, bay: 3.4 };

let seed = 1;
const rnd = () => {
  seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d);
  seed = Math.imul(seed ^ (seed >>> 12), 0x297a2d39);
  return ((seed ^= seed >>> 15) >>> 0) / 4294967296;
};
export const linear = (hex: number): Vec3 =>
  [16, 8, 0].map((s) => {
    const c = ((hex >> s) & 255) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Vec3;

export class Builder {
  p: number[] = [];
  n: number[] = [];
  c: number[] = [];
  t: number[] = [];
  i: number[] = [];
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: Vec3, u = 0, w = 0) {
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.c.push(c[0], c[1], c[2]);
    this.t.push(u, w);
    return this.p.length / 3 - 1;
  }
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, col: Vec3) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n) || 1;
    n = n.map((k) => k / l);
    const k = [a, b, c, d].map((q) => this.v(q[0], q[1], q[2], n[0], n[1], n[2], col));
    this.i.push(k[0], k[1], k[2], k[0], k[2], k[3]);
  }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: Vec3, inset = 0) {
    const a: Vec3[] = [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
        [x0, y0, z1],
      ],
      b: Vec3[] = [
        [x0 + inset / 3, y1, z0 + inset],
        [x1 - inset / 3, y1, z0 + inset],
        [x1 - inset / 3, y1, z1 - inset],
        [x0 + inset / 3, y1, z1 - inset],
      ];
    this.quad(b[3], b[2], b[1], b[0], c);
    for (let k = 0; k < 4; k++) {
      const m = (k + 1) % 4;
      this.quad(a[m], a[k], b[k], b[m], c);
    }
  }
  /** Horizontal polygon with holes at height y. */
  flat(rings: number[][], y: number, c: Vec3, uv = 0) {
    const flat: number[] = [],
      holes: number[] = [];
    for (const r of rings) {
      if (flat.length) holes.push(flat.length / 2);
      flat.push(...r);
    }
    const base = this.p.length / 3;
    for (let k = 0; k < flat.length; k += 2) this.v(flat[k], y, flat[k + 1], 0, 1, 0, c, uv, uv);
    const tri = earcut(flat, holes);
    for (let k = 0; k < tri.length; k += 3) {
      const [a, b, d] = [tri[k], tri[k + 1], tri[k + 2]];
      const s =
        (flat[2 * b] - flat[2 * a]) * (flat[2 * d + 1] - flat[2 * a + 1]) -
        (flat[2 * d] - flat[2 * a]) * (flat[2 * b + 1] - flat[2 * a + 1]);
      this.i.push(base + a, base + (s > 0 ? d : b), base + (s > 0 ? b : d));
    }
  }
  mesh(uv = false): Mesh {
    return {
      position: new Float32Array(this.p),
      normal: new Float32Array(this.n),
      color: new Float32Array(this.c),
      uv: uv ? new Float32Array(this.t) : undefined,
      index: new Uint32Array(this.i),
    };
  }
}

const WALLS = [0xe3d9c6, 0xd8c7ab, 0xcfd2d0, 0xe9e4da, 0xc9b08d, 0xb9c4c9, 0xdcc9b6, 0xf0ebe0].map(linear),
  ROOFS = [0x8d8f90, 0x7a5b4b, 0x9a9689, 0x5f6b73].map(linear);
const CAR = [0xf4f4f2, 0xf4f4f2, 0xf4f4f2, 0xc8ccd0, 0x2b2e33, 0x7d1f22, 0x274a7a, 0xd9b13b].map(linear),
  CLOTH = [0x27364f, 0x7a2f35, 0xe8e2d5, 0x3d5a45, 0xb88746, 0x565b66].map(linear);

function carMesh(): Mesh {
  const b = new Builder(),
    w: Vec3 = [1, 1, 1],
    g = linear(0x1b262e),
    t = linear(0x17181a),
    l = linear(0xfff3cf),
    r = linear(0x9c1515);
  b.box(-0.86, 0.32, -2.15, 0.86, 0.86, 2.15, w);
  b.box(-0.8, 0.86, -1.25, 0.8, 1.42, 1.0, g, 0.42);
  b.box(-0.68, 1.4, -0.82, 0.68, 1.46, 0.55, w);
  for (const x of [-0.8, 0.62]) for (const z of [-1.4, 1.35]) b.box(x, 0, z - 0.32, x + 0.18, 0.64, z + 0.32, t);
  for (const x of [-0.78, 0.44]) {
    b.box(x, 0.56, 2.14, x + 0.34, 0.74, 2.18, l);
    b.box(x, 0.56, -2.18, x + 0.34, 0.74, -2.14, r);
  }
  return b.mesh();
}
function personMesh(): Mesh {
  const b = new Builder(),
    w: Vec3 = [1, 1, 1],
    s = linear(0xc99270),
    d = linear(0x2a2c33),
    h = linear(0x1d1613);
  b.box(-0.17, 0, -0.08, -0.02, 0.82, 0.08, d);
  b.box(0.02, 0, -0.08, 0.17, 0.82, 0.08, d);
  b.box(-0.22, 0.8, -0.12, 0.22, 1.42, 0.12, w);
  b.box(-0.31, 0.78, -0.07, -0.22, 1.38, 0.07, w);
  b.box(0.22, 0.78, -0.07, 0.31, 1.38, 0.07, w);
  b.box(-0.1, 1.46, -0.11, 0.1, 1.7, 0.11, s);
  b.box(-0.11, 1.64, -0.12, 0.11, 1.75, 0.12, h);
  return b.mesh();
}
function treeMesh(): Mesh {
  const b = new Builder(),
    bark = linear(0x5b4636),
    w: Vec3 = [1, 1, 1];
  b.box(-0.14, 0, -0.14, 0.14, 2.4, 0.14, bark);
  for (const [cx, cy, cz, r] of [
    [0, 4.1, 0, 1.9],
    [0.9, 3.4, 0.5, 1.2],
    [-0.8, 3.5, -0.6, 1.25],
  ]) {
    const R = 5,
      S = 7,
      base = b.p.length / 3;
    for (let i = 0; i <= R; i++)
      for (let j = 0; j <= S; j++) {
        const a = (Math.PI * i) / R,
          o = (2 * Math.PI * j) / S,
          x = Math.sin(a) * Math.cos(o),
          y = Math.cos(a),
          z = Math.sin(a) * Math.sin(o);
        b.v(cx + x * r, cy + y * r, cz + z * r, x, y, z, w);
      }
    for (let i = 0; i < R; i++)
      for (let j = 0; j < S; j++) {
        const k = base + i * (S + 1) + j;
        b.i.push(k, k + 1, k + S + 1, k + 1, k + S + 2, k + S + 1);
      }
  }
  return b.mesh();
}
const setMatrix = (m: Float32Array, i: number, x: number, y: number, z: number, yaw: number, s = 1) => {
  const c = Math.cos(yaw) * s,
    d = Math.sin(yaw) * s,
    o = i * 16;
  m[o] = c;
  m[o + 1] = 0;
  m[o + 2] = -d;
  m[o + 3] = 0;
  m[o + 4] = 0;
  m[o + 5] = s;
  m[o + 6] = 0;
  m[o + 7] = 0;
  m[o + 8] = d;
  m[o + 9] = 0;
  m[o + 10] = c;
  m[o + 11] = 0;
  m[o + 12] = x;
  m[o + 13] = y;
  m[o + 14] = z;
  m[o + 15] = 1;
};

interface Path {
  p: number[];
  len: number[];
  total: number;
  width: number;
  foot: boolean;
}
function along(path: Path, d: number, side: number, out: number[]) {
  const n = path.len.length;
  let lo = 0,
    hi = n - 1;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (path.len[m] < d) lo = m + 1;
    else hi = m;
  }
  const a = lo * 2,
    start = lo ? path.len[lo - 1] : 0,
    L = path.len[lo] - start,
    k = Math.min((d - start) / L, 1),
    dx = (path.p[a + 2] - path.p[a]) / L,
    dz = (path.p[a + 3] - path.p[a + 1]) / L;
  out[0] = path.p[a] + dx * L * k - dz * side;
  out[1] = path.p[a + 1] + dz * L * k + dx * side;
  out[2] = Math.atan2(dx, dz);
}

export async function loadWorld(url: string): Promise<World> {
  seed = 20261226;
  const raw = await (await fetch(url)).json(),
    m = (r: number[]) => r.map((v) => v / 10),
    TILE = 250;
  const outlines: number[][] = [],
    trunks: number[] = [],
    tiles = new Map<string, Builder>(),
    g = new Builder(),
    size = raw.half + 1500;
  for (const [h10, rings10] of raw.buildings as [number, number[][]][]) {
    const h = h10 / 10,
      rings = rings10.map(m),
      key = `${Math.floor(rings[0][0] / TILE)},${Math.floor(rings[0][1] / TILE)}`;
    let b = tiles.get(key);
    if (!b) tiles.set(key, (b = new Builder()));
    const wall = WALLS[Math.floor(rnd() * WALLS.length)],
      roof = ROOFS[Math.floor(rnd() * ROOFS.length)];
    b.flat(rings, h, roof, 0.1);
    outlines.push(...rings);
    rings.forEach((r, ri) => {
      let area = 0;
      const n = r.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        area += r[2 * i] * r[2 * j + 1] - r[2 * j] * r[2 * i + 1];
      }
      const flip = area > 0 === (ri === 0);
      let u = 0;
      for (let i = 0; i < n; i++) {
        let a = i,
          c = (i + 1) % n;
        if (!flip) [a, c] = [c, a];
        const [x0, z0, x1, z1] = [r[2 * a], r[2 * a + 1], r[2 * c], r[2 * c + 1]],
          L = Math.hypot(x1 - x0, z1 - z0);
        if (L < 0.05) continue;
        const nx = (z1 - z0) / L,
          nz = -(x1 - x0) / L,
          u1 = u + Math.max(1, Math.round(L / FACADE.bay)),
          v1 = Math.max(1, Math.round(h / FACADE.wall));
        const k = [
          b!.v(x0, 0, z0, nx, 0, nz, wall, u, 0),
          b!.v(x1, 0, z1, nx, 0, nz, wall, u1, 0),
          b!.v(x1, h, z1, nx, 0, nz, wall, u1, v1),
          b!.v(x0, h, z0, nx, 0, nz, wall, u, v1),
        ];
        b!.i.push(k[0], k[2], k[1], k[0], k[3], k[2]);
        u = u1;
      }
    });
  }
  g.quad([-size, 0, size], [size, 0, size], [size, 0, -size], [-size, 0, -size], linear(0x8f8a78));
  for (const r of raw.green) g.flat(r.map(m), 0.03, linear(0x5f7d45));
  for (const r of raw.water) g.flat(r.map(m), 0.05, linear(0x3f6f84));
  const paths: Path[] = [],
    asphalt = linear(0x3b3d40),
    pave = linear(0x9b958a);
  for (const [w10, foot, pts10] of raw.roads as [number, boolean, number[]][]) {
    const p = m(pts10),
      w = w10 / 20,
      len: number[] = [];
    let total = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i],
        dz = p[i + 3] - p[i + 1],
        L = Math.hypot(dx, dz),
        nx = (-dz / L) * w,
        nz = (dx / L) * w,
        ex = (dx / L) * w * 0.3,
        ez = (dz / L) * w * 0.3,
        y = foot ? 0.07 : 0.1 + w * 0.004;
      total += L;
      len.push(total);
      g.quad(
        [p[i] + nx - ex, y, p[i + 1] + nz - ez],
        [p[i + 2] + nx + ex, y, p[i + 3] + nz + ez],
        [p[i + 2] - nx + ex, y, p[i + 3] - nz + ez],
        [p[i] - nx - ex, y, p[i + 1] - nz - ez],
        foot ? pave : asphalt,
      );
    }
    paths.push({ p, len, total, width: w * 2, foot });
  }
  // Trees: mapped ones, then a row along both sides of streets.
  const treeCells = new Map<string, number[]>(),
    put = (x: number, z: number) => {
      if (Math.abs(x) > 2050 || Math.abs(z) > 2050) return;
      const k = `${Math.floor(x / 500)},${Math.floor(z / 500)}`;
      if (!treeCells.has(k)) treeCells.set(k, []);
      treeCells.get(k)!.push(x, z);
      trunks.push(x, z);
    };
  for (let i = 0; i < raw.trees.length; i += 2) put(raw.trees[i] / 10, raw.trees[i + 1] / 10);
  const o: number[] = [];
  for (const q of paths)
    if (!q.foot && q.width >= 6 && q.total > 30)
      for (let d = 6; d < q.total - 6; d += 11)
        for (const s of [-1, 1])
          if (rnd() < 0.6) {
            along(q, d, s * (q.width / 2 + 2.6), o);
            put(o[0], o[1]);
          }
  const tree = treeMesh(),
    trees = [...treeCells].map(([k, l]): Instances => {
      const n = l.length / 2,
        matrices = new Float32Array(n * 16),
        colors = new Float32Array(n * 3),
        [cx, cz] = k.split(',').map(Number);
      for (let i = 0; i < n; i++) {
        setMatrix(matrices, i, l[2 * i], 0, l[2 * i + 1], rnd() * 6.28, 0.8 + rnd() * 1.1);
        const v = 0.7 + rnd() * 0.5;
        colors.set([0.11 * v, 0.2 * v, 0.05 * v], i * 3);
      }
      return { mesh: tree, matrices, colors, count: n, x: cx * 500 + 250, z: cz * 500 + 250 };
    });
  const pick = (list: Path[]) => {
    const sum = list.reduce((a, q) => a + q.total, 0);
    return () => {
      let r = rnd() * sum;
      for (const q of list) if ((r -= q.total) <= 0) return q;
      return list[0];
    };
  };
  const central = (q: Path) => Math.hypot(q.p[0], q.p[1]) < 1300,
    drive = pick(paths.filter((q) => !q.foot && q.width >= 9 && q.total > 60 && central(q))),
    walk = pick(paths.filter((q) => q.total > 30 && (q.foot || q.width >= 9) && central(q)));
  const movers = (
    n: number,
    mesh: Mesh,
    choose: () => Path,
    speed: () => number,
    side: (q: Path) => number,
    colors: Vec3[],
  ) => {
    const inst: Instances = {
        mesh,
        matrices: new Float32Array(n * 16),
        colors: new Float32Array(n * 3),
        count: n,
        x: 0,
        z: 0,
      },
      list = Array.from({ length: n }, (_, i) => {
        const q = choose();
        inst.colors.set(colors[Math.floor(rnd() * colors.length)], i * 3);
        return { q, d: rnd() * q.total * 2, v: speed(), s: side(q) };
      });
    return {
      inst,
      move(t: number) {
        list.forEach((e, i) => {
          const T = e.q.total,
            d = (e.d + e.v * t) % (2 * T),
            back = d > T;
          along(e.q, back ? 2 * T - d : d, back ? -e.s : e.s, o);
          setMatrix(inst.matrices, i, o[0], 0.12, o[1], back ? o[2] + Math.PI : o[2]);
        });
      },
    };
  };
  const cars = movers(
      300,
      carMesh(),
      drive,
      () => 7 + rnd() * 9,
      (q) => q.width / 4 + rnd() * 1.2,
      CAR,
    ),
    people = movers(
      500,
      personMesh(),
      walk,
      () => 0.9 + rnd() * 0.8,
      (q) => (q.foot ? rnd() - 0.5 : q.width / 2 + 1.2 + rnd() * 1.5),
      CLOTH,
    );
  const buildings = [...tiles].map(([k, b]): Tile => {
      const [x, z] = k.split(',').map(Number);
      return { x: x * TILE + TILE / 2, z: z * TILE + TILE / 2, mesh: b.mesh(true) };
    }),
    ground = g.mesh(),
    tri = (q: Mesh) => q.index.length / 3;
  cars.move(0);
  people.move(0);
  return {
    outlines,
    trunks,
    streets: paths.filter((q) => !q.foot).map((q) => ({ p: q.p, width: q.width })),
    buildings,
    ground,
    trees,
    cars: cars.inst,
    people: people.inst,
    animate(t) {
      cars.move(t);
      people.move(t);
    },
    stats: {
      buildings: raw.buildings.length,
      tiles: buildings.length,
      trees: trees.reduce((a, q) => a + q.count, 0),
      triangles: Math.round(
        buildings.reduce((a, q) => a + tri(q.mesh), 0) +
          tri(ground) +
          trees.reduce((a, q) => a + q.count, 0) * tri(tree) +
          300 * tri(cars.inst.mesh) +
          500 * tri(people.inst.mesh),
      ),
    },
  };
}

/** One bay of a facade: white wall (tinted by the vertex colour) with a window. The corner texel is plain wall, used by roofs. */
export function facadeCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 128, 128);
  x.fillStyle = '#d5d5d5';
  x.fillRect(0, 0, 128, 5);
  x.fillStyle = '#f7f7f7';
  x.fillRect(30, 30, 68, 76);
  const g = x.createLinearGradient(0, 34, 0, 102);
  g.addColorStop(0, '#5b7687');
  g.addColorStop(1, '#2c3b45');
  x.fillStyle = g;
  x.fillRect(35, 35, 58, 66);
  x.fillStyle = '#e8e8e8';
  x.fillRect(62, 35, 4, 66);
  x.fillStyle = '#bdbdbd';
  x.fillRect(28, 106, 72, 5);
  return c;
}
