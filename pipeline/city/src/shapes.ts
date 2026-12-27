/** Flat polygons in world metres. A ring is x, z pairs without the closing point. */

export function area(ring: number[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
    sum += ring[j] * ring[i + 1] - ring[i] * ring[j + 1];
  return sum / 2;
}

export function centroid(ring: number[]): [number, number] {
  let x = 0;
  let z = 0;
  let sum = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    // Relative to the first point: large coordinates would lose the small differences.
    const [ax, az, bx, bz] = [ring[j] - ring[0], ring[j + 1] - ring[1], ring[i] - ring[0], ring[i + 1] - ring[1]];
    const cross = ax * bz - bx * az;
    sum += cross;
    x += (ax + bx) * cross;
    z += (az + bz) * cross;
  }
  return sum ? [ring[0] + x / (3 * sum), ring[1] + z / (3 * sum)] : [ring[0], ring[1]];
}

/** Inside the outer ring and not inside a hole. */
export function contains(rings: number[][], x: number, z: number): boolean {
  let inside = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
      if (
        ring[i + 1] > z !== ring[j + 1] > z &&
        x < ((ring[j] - ring[i]) * (z - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]
      )
        inside = !inside;
  return inside;
}

/** The smallest rectangle that lies along one of the ring's sides and encloses it: four corners. */
export function minRect(ring: number[]): number[] {
  let best = Number.POSITIVE_INFINITY;
  let out = [ring[0], ring[1], ring[0], ring[1], ring[0], ring[1], ring[0], ring[1]];
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const length = Math.hypot(ring[i] - ring[j], ring[i + 1] - ring[j + 1]);
    if (!length) continue;
    const ux = (ring[i] - ring[j]) / length;
    const uz = (ring[i + 1] - ring[j + 1]) / length;
    let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let k = 0; k < ring.length; k += 2) {
      const a = ring[k] * ux + ring[k + 1] * uz;
      const b = ring[k + 1] * ux - ring[k] * uz;
      [a0, a1, b0, b1] = [Math.min(a0, a), Math.max(a1, a), Math.min(b0, b), Math.max(b1, b)];
    }
    if ((a1 - a0) * (b1 - b0) >= best) continue;
    best = (a1 - a0) * (b1 - b0);
    const corner = (a: number, b: number) => [a * ux - b * uz, a * uz + b * ux];
    out = [...corner(a0, b0), ...corner(a1, b0), ...corner(a1, b1), ...corner(a0, b1)];
  }
  return out;
}

/** How much of its smallest rectangle the ring fills, 0..1. */
export function boxiness(ring: number[]): number {
  const box = Math.abs(area(minRect(ring)));
  return box ? Math.min(1, Math.abs(area(ring)) / box) : 0;
}

/** The ring without the points that stick out of it by less than `tolerance` (Douglas-Peucker). */
export function simplify(ring: number[], tolerance: number): number[] {
  const n = ring.length / 2;
  if (n <= 4) return ring;
  const point = (i: number) => [ring[(i % n) * 2], ring[(i % n) * 2 + 1]];
  const keep = new Set([0]);
  // Split the closed ring at the point farthest from the first.
  let far = 0;
  let distance = 0;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(ring[i * 2] - ring[0], ring[i * 2 + 1] - ring[1]);
    if (d > distance) [far, distance] = [i, d];
  }
  keep.add(far);
  const cut = (from: number, to: number) => {
    const [ax, az] = point(from);
    const [bx, bz] = point(to);
    const length = Math.hypot(bx - ax, bz - az) || 1;
    let worst = -1;
    let off = tolerance;
    for (let i = from + 1; i < to; i++) {
      const [x, z] = point(i);
      const d = Math.abs((bx - ax) * (z - az) - (bz - az) * (x - ax)) / length;
      if (d > off) [worst, off] = [i, d];
    }
    if (worst < 0) return;
    keep.add(worst);
    cut(from, worst);
    cut(worst, to);
  };
  cut(0, far);
  cut(far, n);
  return keep.size < 3 ? ring : [...keep].sort((a, b) => a - b).flatMap(point);
}

/** Points spread over the inside of a polygon, x, z pairs: for measuring how much of it something else covers. */
export function fill(rings: number[][], n = 6): number[] {
  const [x0, z0, x1, z1] = bounds(rings[0]);
  const out: number[] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const x = x0 + ((x1 - x0) * (i + 0.5)) / n;
      const z = z0 + ((z1 - z0) * (j + 0.5)) / n;
      if (contains(rings, x, z)) out.push(x, z);
    }
  // A shape thinner than the steps: finer ones, down to its first corner.
  if (out.length) return out;
  return n < 48 ? fill(rings, n * 2) : [rings[0][0], rings[0][1]];
}

/** Which part of the points lies inside any of the polygons, 0..1. */
export function covered(points: number[], polygons: Iterable<number[][]>): number {
  const left = new Set(Array.from({ length: points.length / 2 }, (_, i) => i * 2));
  for (const rings of polygons) {
    for (const i of left) if (contains(rings, points[i], points[i + 1])) left.delete(i);
    if (!left.size) break;
  }
  return 1 - (left.size * 2) / points.length;
}

/** Items by the grid cells their bounding box touches. */
export class Buckets<T> {
  private readonly cells = new Map<string, T[]>();
  private readonly size: number;
  constructor(size: number) {
    this.size = size;
  }
  private keys(x0: number, z0: number, x1: number, z1: number) {
    const out: string[] = [];
    for (let x = Math.floor(x0 / this.size); x <= Math.floor(x1 / this.size); x++)
      for (let z = Math.floor(z0 / this.size); z <= Math.floor(z1 / this.size); z++) out.push(`${x},${z}`);
    return out;
  }
  add(ring: number[], item: T) {
    for (const key of this.keys(...bounds(ring))) {
      const list = this.cells.get(key);
      if (list) list.push(item);
      else this.cells.set(key, [item]);
    }
  }
  /** Everything whose cells the box touches; an item may come more than once. */
  *near(x0: number, z0: number, x1: number, z1: number) {
    for (const key of this.keys(x0, z0, x1, z1)) yield* this.cells.get(key) ?? [];
  }
}

export function bounds(ring: number[]): [number, number, number, number] {
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ring.length; i += 2) {
    x0 = Math.min(x0, ring[i]);
    x1 = Math.max(x1, ring[i]);
    z0 = Math.min(z0, ring[i + 1]);
    z1 = Math.max(z1, ring[i + 1]);
  }
  return [x0, z0, x1, z1];
}
