// The streamed city under one's feet: ground, bridge decks, walls, trunks and streets of the logic tiles around a place.
// The heights are those the wheels stand on (team car's physics/terrain.ts), so people and cars share one ground.
import { tileAt, tileKey } from '@uz3d/core';
import { bilinear, decks, inside, LIFT, type PhysicsTile, type Sunk, surface } from '@uz3d/core/physics/terrain';
import type { Street } from '../../../game/src/life/walkers.ts';
import { type Box, city, FOOT, type Solids } from './foot.ts';

const CELL = 16;
/** Metres a road's points may be above or below the ground for people to walk beside it. */
const BRIDGE = 0.5;

type Boxes = (near: (b: Box) => void, x: number, z: number) => void;
interface Held {
  x: number;
  z: number;
  t: PhysicsTile;
  sunk: Sunk[];
  /** Road pieces (x0, z0, x1, z1, half width) and deck triangles (nine numbers), by cell of the city. */
  roads: Map<string, number[][]>;
  decks: Map<string, number[][]>;
}

/** Files a shape under every cell its bounding box touches. */
function file(grid: Map<string, number[][]>, shape: number[], xs: number[], zs: number[], pad: number) {
  for (let i = Math.floor((Math.min(...xs) - pad) / CELL); i <= Math.floor((Math.max(...xs) + pad) / CELL); i++)
    for (let j = Math.floor((Math.min(...zs) - pad) / CELL); j <= Math.floor((Math.max(...zs) + pad) / CELL); j++) {
      const list = grid.get(`${i},${j}`);
      if (list) list.push(shape);
      else grid.set(`${i},${j}`, [shape]);
    }
}

const drivable = (road: PhysicsTile['roads'][number]) => road.lanes[0] > 0 || road.lanes[1] > 0;

/** Whether a road stays on the ground, not on a bridge or in a cutting. */
const grounded = (t: PhysicsTile, r: PhysicsTile['roads'][number]) =>
  r.y.every((y, i) => Math.abs(y - bilinear(t.heights, r.line[2 * i], r.line[2 * i + 1])) < BRIDGE);

/** The same number for a road in every client, so that its passers-by stay who they are when tiles come and go. */
function numberOf(id: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Height of a triangle under a point, or nothing when the point is beside it. */
function under([ax, ay, az, bx, by, bz, cx, cy, cz]: number[], x: number, z: number) {
  const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (!d) return undefined;
  const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
  const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
  return u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6 ? undefined : u * ay + v * by + (1 - u - v) * cy;
}

/** Filled by team car's `followTiles`, which asks for `add` and `remove`. */
export function createGround() {
  const tiles = new Map<string, Held>();
  let version = 0;

  /** The height one stands at; `y` is where the feet are now: a deck above the head is walked under. Without it,
   * the ground itself. */
  function floor(x: number, z: number, y = Number.NEGATIVE_INFINITY) {
    const held = tiles.get(tileKey(tileAt(x, z)));
    if (!held) return Number.isFinite(y) ? y : 0;
    const cell = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    const top = surface(held.t.heights, x - held.x, z - held.z).y;
    // A road or a deck of the next tile may reach across the border: every tile held is asked.
    const all = [...tiles.values()];
    const onRoad = all
      .flatMap((h) => h.roads.get(cell) ?? [])
      .some(([x0, z0, x1, z1, half]) => {
        const [dx, dz] = [x1 - x0, z1 - z0];
        const t = Math.min(1, Math.max(0, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)));
        return Math.hypot(x - x0 - dx * t, z - z0 - dz * t) <= half;
      });
    let deck: number | undefined;
    for (const triangle of all.flatMap((h) => h.decks.get(cell) ?? [])) {
      const h = under(triangle, x, z);
      if (h !== undefined && h <= y + FOOT.step && (deck === undefined || h > deck)) deck = h;
    }
    // In a cutting or a tunnel the ground above is not what one stands on.
    if (deck !== undefined && all.some((h) => inside(h.sunk, x, y, z, top))) return deck;
    return Math.max(top + (onRoad ? LIFT : 0), deck ?? Number.NEGATIVE_INFINITY);
  }

  /** The walls and tree trunks of the tiles held, where they are in the city. */
  function standing() {
    const outlines = new Map<string, number[]>();
    const trunks: number[] = [];
    for (const { x, z, t } of tiles.values()) {
      for (const b of t.buildings)
        outlines.set(
          b.id,
          b.outline.map((v, i) => v + (i % 2 ? z : x)),
        );
      for (let i = 0; i < t.posts.length; i += 3) trunks.push(t.posts[i] + x, t.posts[i + 1] + z);
    }
    return { outlines: [...outlines.values()], trunks };
  }

  return {
    floor,
    /** Grows whenever a tile comes or goes. */
    get version() {
      return version;
    },
    add(key: string, x: number, z: number, t: PhysicsTile) {
      const { deck, sunk } = decks(x, z, t);
      const held: Held = { x, z, t, sunk, roads: new Map(), decks: new Map() };
      for (const road of t.roads.filter(drivable))
        for (let i = 0; i + 3 < road.line.length; i += 2) {
          const [ax, az, bx, bz] = road.line.slice(i, i + 4);
          const piece = [x + ax, z + az, x + bx, z + bz, road.width / 2];
          file(held.roads, piece, [x + ax, x + bx], [z + az, z + bz], road.width / 2);
        }
      for (let i = 0; i < deck.indices.length; i += 3) {
        const triangle = deck.indices.slice(i, i + 3).flatMap((v) => deck.vertices.slice(3 * v, 3 * v + 3));
        file(held.decks, triangle, [triangle[0], triangle[3], triangle[6]], [triangle[2], triangle[5], triangle[8]], 0);
      }
      tiles.set(key, held);
      version++;
    },
    remove(key: string) {
      if (tiles.delete(key)) version++;
    },
    /** Walls, trunks and whatever else `boxes` names. */
    solids(boxes: Boxes): Solids {
      let built = -1;
      let walls: Solids;
      return {
        floor,
        push(x, z, radius) {
          if (built !== version) {
            built = version;
            const { outlines, trunks } = standing();
            walls = city(outlines, trunks, boxes);
          }
          return walls.push(x, z, radius);
        },
      };
    },
    /** What the tiles held have, for mahalla life: residential streets, and what may be in the way beside them. */
    around() {
      const roads: { id: string; width: number; line: number[] }[] = [];
      const homes: typeof roads = [];
      for (const { x, z, t } of tiles.values())
        for (const r of t.roads) {
          const road = { id: r.id, width: r.width, line: r.line.map((v, i) => v + (i % 2 ? z : x)) };
          roads.push(road);
          if ((r.kind === 'residential' || r.kind === 'living_street') && grounded(t, r)) homes.push(road);
        }
      return { ...standing(), roads, homes };
    },
    /** Roads with traffic that stay on the ground: beside them are the pavements. */
    streets(): Street[] {
      return [...tiles.values()].flatMap(({ x, z, t }) =>
        t.roads
          .filter((r) => drivable(r) && grounded(t, r))
          .map((r) => ({ id: numberOf(r.id), width: r.width, p: r.line.map((v, i) => v + (i % 2 ? z : x)) })),
      );
    },
  };
}
export type Ground = ReturnType<typeof createGround>;
