// One city tile as the physics sees it: the ground as pipeline/city draws it, and the road decks that leave the ground.
import type { TileLogic } from '../tile.ts';
import { TILE } from '../tile.ts';

export type PhysicsTile = Pick<TileLogic, 'heights' | 'buildings' | 'posts' | 'roads' | 'walls'>;
/** Roads are drawn this far above the ground (pipeline/city, roadMeshes), so the ground for the wheels is there too. */
export const LIFT = 0.2;
const CELLS = 16,
  CELL = TILE / CELLS;

export interface Mesh {
  vertices: number[];
  indices: number[];
}
/** Half the thickness a yard wall has for physics, metres. */
const WALL = 0.15;
/** All the yard walls of a tile as one mesh: a thin box without top and bottom for every piece of every line. */
export function yard(x0: number, z0: number, tile: PhysicsTile): Mesh {
  const vertices: number[] = [],
    indices: number[] = [];
  for (const { line, height } of tile.walls ?? [])
    for (let i = 2; i < line.length; i += 2) {
      const [ax, az, bx, bz] = [line[i - 2], line[i - 1], line[i], line[i + 1]],
        length = Math.hypot(bx - ax, bz - az);
      if (!length) continue;
      const nx = (-(bz - az) / length) * WALL,
        nz = ((bx - ax) / length) * WALL,
        first = vertices.length / 3;
      // Round the box: the two corners at one end, then the two at the other.
      for (const [x, z] of [
        [ax - nx, az - nz],
        [ax + nx, az + nz],
        [bx + nx, bz + nz],
        [bx - nx, bz - nz],
      ]) {
        const y = surface(tile.heights, x, z).y;
        vertices.push(x0 + x, y - 0.5, z0 + z, x0 + x, y + height, z0 + z);
      }
      for (let c = 0; c < 4; c++) {
        const [p, q] = [first + 2 * c, first + ((2 * c + 2) % 8)];
        indices.push(p, q, q + 1, p, q + 1, p + 1);
      }
    }
  return { vertices, indices };
}

/** A piece of road that lies below the ground: there the terrain must not hold the car up. */
export interface Sunk {
  x0: number;
  z0: number;
  y0: number;
  x1: number;
  z1: number;
  y1: number;
  half: number;
}

/** The cell of a point of a tile, metres from the north-west corner, and its four heights. Clamped to the tile. */
function cell(heights: number[], x: number, z: number) {
  const fx = Math.min(TILE, Math.max(0, x)) / CELL,
    fz = Math.min(TILE, Math.max(0, z)) / CELL,
    i = Math.min(CELLS - 1, Math.floor(fx)),
    j = Math.min(CELLS - 1, Math.floor(fz)),
    k = j * (CELLS + 1) + i;
  return {
    u: fx - i,
    v: fz - j,
    h00: heights[k],
    h10: heights[k + 1],
    h01: heights[k + CELLS + 1],
    h11: heights[k + CELLS + 2],
  };
}

/** Height and normal of the terrain triangle under a point: the same two triangles a cell is drawn with. */
export function surface(heights: number[], x: number, z: number) {
  const { u, v, h00, h10, h01, h11 } = cell(heights, x, z),
    [du, dv] = v >= u ? [h11 - h01, h01 - h00] : [h10 - h00, h11 - h10],
    n = Math.hypot(du / CELL, 1, dv / CELL);
  return {
    y: h00 + u * du + v * dv,
    normal: [-du / CELL / n, 1 / n, -dv / CELL / n] as [number, number, number],
  };
}
/** The height between the four corners, which is where the pipeline lays a road that stays on the ground. */
export function bilinear(heights: number[], x: number, z: number) {
  const { u, v, h00, h10, h01, h11 } = cell(heights, x, z);
  return (h00 * (1 - u) + h10 * u) * (1 - v) + (h01 * (1 - u) + h11 * u) * v;
}

export function terrain(x0: number, z0: number, heights: number[]): Mesh {
  const vertices: number[] = [],
    indices: number[] = [];
  for (let j = 0; j <= CELLS; j++)
    for (let i = 0; i <= CELLS; i++) vertices.push(x0 + i * CELL, heights[j * (CELLS + 1) + i] + LIFT, z0 + j * CELL);
  const at = (i: number, j: number) => j * (CELLS + 1) + i;
  for (let j = 0; j < CELLS; j++)
    for (let i = 0; i < CELLS; i++) {
      const [a, b, c, d] = [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)];
      indices.push(a, b, c, a, c, d);
    }
  return { vertices, indices };
}

/** How far a deck reaches past an end of its road, where the road may go on in another tile, metres. */
const LEAD = 4;

/** The line with one more point at each end, straight on, at the same height above the ground. */
function longer(line: number[], y: number[], ground: (x: number, z: number) => number) {
  const n = y.length,
    points = [...line],
    heights = [...y];
  for (const [end, inner, first] of [
    [0, 1, true],
    [n - 1, n - 2, false],
  ] as const) {
    const [x, z] = [line[2 * end], line[2 * end + 1]],
      [dx, dz] = [x - line[2 * inner], z - line[2 * inner + 1]],
      l = Math.hypot(dx, dz) || 1,
      [px, pz] = [x + (dx / l) * LEAD, z + (dz / l) * LEAD],
      h = y[end] - ground(x, z) + ground(px, pz);
    if (first) {
      points.unshift(px, pz);
      heights.unshift(h);
    } else {
      points.push(px, pz);
      heights.push(h);
    }
  }
  return { line: points, y: heights };
}

/**
 * Bridges, ramps and tunnels: the pieces of drivable road that leave the ground. Only segments whose middle lies in the
 * tile are built here, whether a road stands whole in several tiles or is cut at their borders.
 */
export function decks(x0: number, z0: number, tile: PhysicsTile) {
  const deck: Mesh = { vertices: [], indices: [] },
    sunk: Sunk[] = [],
    ground = (x: number, z: number) => bilinear(tile.heights, x, z);
  for (const road of tile.roads) {
    const { width, lanes } = road;
    if (!lanes[0] && !lanes[1]) continue;
    const { line, y } = longer(road.line, road.y, ground),
      n = y.length,
      half = width / 2;
    /** Half the width, square to the road; shared by both pieces at a point, so that a bend leaves no gap. */
    const side = (i: number) => {
      const a = Math.max(0, i - 1) * 2,
        b = Math.min(n - 1, i + 1) * 2,
        dx = line[b] - line[a],
        dz = line[b + 1] - line[a + 1],
        l = Math.hypot(dx, dz) || 1;
      return [(-dz / l) * half, (dx / l) * half];
    };
    for (let k = 0; k + 1 < n; k++) {
      const [ax, az, bx, bz] = line.slice(2 * k, 2 * k + 4),
        mx = (ax + bx) / 2,
        mz = (az + bz) / 2;
      if (mx < 0 || mx >= TILE || mz < 0 || mz >= TILE) continue;
      // One flat piece either side as well: at a portal the rear wheels still stand there when the terrain lets go.
      let leaves = false;
      for (let i = Math.max(0, k - 1); i <= Math.min(n - 1, k + 2); i++)
        leaves ||= Math.abs(y[i] - ground(line[2 * i], line[2 * i + 1])) >= 0.05;
      if (!leaves) continue;
      const d0 = y[k] - ground(ax, az),
        d1 = y[k + 1] - ground(bx, bz);
      // As the road is drawn: as far above the drawn ground as it is above the ground between the corners.
      const h0 = surface(tile.heights, ax, az).y + d0 + LIFT,
        h1 = surface(tile.heights, bx, bz).y + d1 + LIFT,
        [s0x, s0z] = side(k),
        [s1x, s1z] = side(k + 1),
        first = deck.vertices.length / 3;
      deck.vertices.push(x0 + ax + s0x, h0, z0 + az + s0z, x0 + ax - s0x, h0, z0 + az - s0z);
      deck.vertices.push(x0 + bx + s1x, h1, z0 + bz + s1z, x0 + bx - s1x, h1, z0 + bz - s1z);
      deck.indices.push(first, first + 2, first + 1, first + 1, first + 2, first + 3);
      if (Math.min(d0, d1) < -0.2)
        sunk.push({ x0: x0 + ax, z0: z0 + az, y0: h0, x1: x0 + bx, z1: z0 + bz, y1: h1, half });
    }
  }
  return { deck, sunk };
}

/**
 * Whether a car, whose road is at height `y` where the ground is at `top`, drives in one of these cuttings and not on the
 * ground above it: near the sunk road, or in the air between it and the ground.
 */
export function inside(list: Sunk[], x: number, y: number, z: number, top: number) {
  return list.some((s) => {
    const dx = s.x1 - s.x0,
      dz = s.z1 - s.z0,
      t = ((x - s.x0) * dx + (z - s.z0) * dz) / (dx * dx + dz * dz || 1);
    // Beside the piece, not beyond its ends: before a portal there is no road below to stand on.
    return (
      t >= -0.05 &&
      t <= 1.05 &&
      Math.hypot(x - s.x0 - dx * t, z - s.z0 - dz * t) < s.half + 0.5 &&
      (y < s.y0 + (s.y1 - s.y0) * t + 1.5 || y < top - 0.5)
    );
  });
}
