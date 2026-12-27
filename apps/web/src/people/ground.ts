// The streamed city under one's feet: ground, bridge decks, walls, trunks and streets of the logic tiles around a place.
// The heights are those the wheels stand on (team car's physics/terrain.ts), so people and cars share one ground.
import { type TileLogic, tileAt, tileKey } from '@uz3d/core';
import { type Junction, junctions, walk as signal } from '@uz3d/core/physics/signals';
import { bilinear, decks, inside, LIFT, type PhysicsTile, type Sunk, surface } from '@uz3d/core/physics/terrain';
import { type Block, blocks, type Street } from '../../../game/src/life/walkers.ts';
import { type Box, city, FOOT, type Solids, within } from './foot.ts';

const CELL = 16;
/** What a wall of a tile is when it is a gate: people pass it. */
const GATE = 2;
/** A water course no wider than this, metres, is waded: a ditch or a drain is drawn 1.5 m wide. */
const ARIQ = 2.5;
/** Metres a road's points may be above or below the ground for people to walk beside it. */
const BRIDGE = 0.5;

type Boxes = (near: (b: Box) => void, x: number, z: number) => void;
interface Held {
  x: number;
  z: number;
  t: PhysicsTile & Partial<Pick<TileLogic, 'signals' | 'zebras' | 'water'>>;
  /** The roads of the tile where they are in the city. */
  world: PhysicsTile['roads'];
  /** Read when first asked for, and again when `lit`, what its lights are like, changes. */
  walk?: Block[];
  lit?: string;
  sunk: Sunk[];
  /** Road pieces (x0, z0, x1, z1, half width) and deck triangles (nine numbers), by cell of the city. */
  roads: Map<string, number[][]>;
  decks: Map<string, number[][]>;
  /** The pieces of road and footway that lead over water at the height of the ground; and the outlines of water. */
  over: Map<string, number[][]>;
  water: Map<string, number[][]>;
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

/** Whether a place is on a road piece. */
function on([x0, z0, x1, z1, half]: number[], x: number, z: number) {
  const [dx, dz] = [x1 - x0, z1 - z0];
  const t = Math.min(1, Math.max(0, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - x0 - dx * t, z - z0 - dz * t) <= half;
}

/** Whether a road of a held tile, where it is in the city, stays on the ground, not on a bridge or in a cutting. */
const grounded = ({ x, z, t }: Held, r: PhysicsTile['roads'][number]) =>
  r.y.every((y, i) => Math.abs(y - bilinear(t.heights, r.line[2 * i] - x, r.line[2 * i + 1] - z)) < BRIDGE);

/** The same number for a road in every client, so that its passers-by stay who they are when tiles come and go. */
function numberOf(id: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

type Road = PhysicsTile['roads'][number];
/** An end of a road: which road, and whether its first (0) or last (1) point. */
type End = [number, 0 | 1];

/** The way a road leaves one of its ends, radians. */
function leaving({ line }: Road, end: 0 | 1) {
  const n = line.length;
  return end
    ? Math.atan2(line[n - 4] - line[n - 2], line[n - 3] - line[n - 1])
    : Math.atan2(line[2] - line[0], line[3] - line[1]);
}

/**
 * The roads of one tile joined into through streets: at every node the two that go straightest on into each other.
 * Within a tile only, so that a street, and its passers-by, do not change when other tiles come or go.
 */
function through(roads: Road[]) {
  const at = new Map<string, End[]>();
  roads.forEach((r, i) => {
    for (const end of [0, 1] as const) at.set(r.nodes[end], [...(at.get(r.nodes[end]) ?? []), [i, end]]);
  });
  const next = new Map<string, End>();
  for (const ends of at.values()) {
    const pairs: [number, End, End][] = [];
    for (const [k, a] of ends.entries())
      for (const b of ends.slice(k + 1)) {
        const [p, q] = [roads[a[0]], roads[b[0]]];
        const turn = Math.abs(Math.PI - Math.abs(leaving(p, a[1]) - leaving(q, b[1])));
        const bend = Math.min(turn, 2 * Math.PI - turn);
        if (a[0] !== b[0] && bend < 0.6 && Math.abs(p.width - q.width) <= 4) pairs.push([bend, a, b]);
      }
    for (const [, a, b] of pairs.sort((x, y) => x[0] - y[0]))
      if (!next.has(`${a}`) && !next.has(`${b}`)) next.set(`${a}`, b).set(`${b}`, a);
  }
  const used = new Set<number>();
  return roads.flatMap((_, first) => {
    if (used.has(first)) return [];
    // Back to where the street begins (or once round a ring), then along it.
    let start: End = [first, 0];
    for (let back = next.get(`${start}`), n = 0; back && back[0] !== first && n < roads.length; n++) {
      start = [back[0], back[1] ? 0 : 1];
      back = next.get(`${start}`);
    }
    const street: End[] = [];
    for (
      let here: End | undefined = start;
      here && !used.has(here[0]);
      here = next.get(`${here[0]},${here[1] ? 0 : 1}`)
    ) {
      used.add(here[0]);
      street.push(here);
    }
    return [street];
  });
}

/** Metres along a street of the crossings painted on it; the tile says where, from its corner, and which way it runs. */
function painted(p: number[], { x, z, t }: Held) {
  return t.zebras?.flatMap(([px, pz, ux, uz]) => {
    let run = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [ax, az, bx, bz] = p.slice(i, i + 4);
      const [dx, dz] = [bx - ax, bz - az];
      const l = Math.hypot(dx, dz);
      const f = Math.min(1, Math.max(0, ((x + px - ax) * dx + (z + pz - az) * dz) / (l * l || 1)));
      // On this street, and not on one that crosses it here.
      if (Math.hypot(x + px - ax - dx * f, z + pz - az - dz * f) < 1 && Math.abs(dx * ux + dz * uz) > 0.9 * l)
        return [run + l * f];
      run += l;
    }
    return [];
  });
}

/** The pavements of one tile: beside its roads with traffic, and its footways; on the ground only. */
function streetsOf(held: Held, lights: Map<string, Junction>): Street[] {
  const { world } = held;
  const driven = world.filter((r) => drivable(r) && grounded(held, r));
  const out: Street[] = through(driven).map((street) => {
    const p: number[] = [];
    const lit: { node: string; j: Junction; at: number }[] = [];
    let length = 0;
    const node = (id: string) => {
      const j = lights.get(id);
      if (j && lit.at(-1)?.node !== id) lit.push({ node: id, j, at: length });
    };
    let [width, id] = [0, ''];
    for (const [i, end] of street) {
      const r = driven[i];
      const points: number[] = [];
      for (let k = 0; k < r.line.length; k += 2) points.push(r.line[k], r.line[k + 1]);
      if (end) for (let k = 0; k < points.length / 2; k += 2) swap(points, k, points.length - 2 - k);
      node(r.nodes[end]);
      for (let k = p.length ? 2 : 0; k < points.length; k += 2) {
        if (p.length) length += Math.hypot(points[k] - p[p.length - 2], points[k + 1] - p[p.length - 1]);
        p.push(points[k], points[k + 1]);
      }
      node(r.nodes[end ? 0 : 1]);
      width = Math.max(width, r.width);
      if (!id || r.id < id) id = r.id;
    }
    return {
      id: numberOf(id),
      every: true,
      width,
      p,
      zebras: painted(p, held),
      lights: lit.map(({ j, at }) => {
        const [ax, az] = point(p, at - 4);
        const [bx, bz] = point(p, at + 4);
        // Who crosses walks square to the street.
        const yaw = Math.atan2(bx - ax, bz - az) + Math.PI / 2;
        return { at, may: (time: number) => signal(j, yaw, time) === 'walk' };
      }),
    };
  });
  for (const r of world)
    if (!drivable(r) && r.kind !== 'cycleway' && grounded(held, r))
      out.push({ id: numberOf(r.id), every: true, width: r.width, p: r.line, path: true });
  return out;
}

/** Swaps the point at index a with the point at index b of x, z pairs. */
function swap(p: number[], a: number, b: number) {
  [p[a], p[a + 1], p[b], p[b + 1]] = [p[b], p[b + 1], p[a], p[a + 1]];
}

/** Where a line of x, z pairs is after d metres. */
function point(p: number[], d: number): [number, number] {
  let left = Math.max(0, d);
  for (let i = 0; ; i += 2) {
    const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    if (left <= l || i + 4 >= p.length) {
      const f = Math.min(1, left / (l || 1));
      return [p[i] + (p[i + 2] - p[i]) * f, p[i + 1] + (p[i + 3] - p[i + 1]) * f];
    }
    left -= l;
  }
}

/** Height of a triangle under a point, or nothing when the point is beside it. */
export function under([ax, ay, az, bx, by, bz, cx, cy, cz]: number[], x: number, z: number) {
  const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (!d) return undefined;
  const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
  const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
  return u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6 ? undefined : u * ay + v * by + (1 - u - v) * cy;
}

/** Filled by team car's `followTiles`, which asks for `add` and `remove`. */
export function createGround(shut?: (x: number, z: number) => boolean) {
  const tiles = new Map<string, Held>();
  let version = 0;

  /** The height of the highest deck under a place that one at height `y` can stand on. */
  function deckAt(x: number, z: number, y: number) {
    let deck: number | undefined;
    for (const h of tiles.values())
      for (const triangle of h.decks.get(cellOf(x, z)) ?? []) {
        const top = under(triangle, x, z);
        if (top !== undefined && top <= y + FOOT.step && (deck === undefined || top > deck)) deck = top;
      }
    return deck;
  }

  /** The height one stands at; `y` is where the feet are now: a deck above the head is walked under. Without it,
   * the ground itself. */
  function floor(x: number, z: number, y = Number.NEGATIVE_INFINITY) {
    const held = tiles.get(tileKey(tileAt(x, z)));
    if (!held) return Number.isFinite(y) ? y : 0;
    const cell = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    const top = surface(held.t.heights, x - held.x, z - held.z).y;
    // A road or a deck of the next tile may reach across the border: every tile held is asked.
    const all = [...tiles.values()];
    const onRoad = all.flatMap((h) => h.roads.get(cell) ?? []).some((piece) => on(piece, x, z));
    const deck = deckAt(x, z, y);
    // In a cutting or a tunnel the ground above is not what one stands on.
    if (deck !== undefined && all.some((h) => inside(h.sunk, x, y, z, top))) return deck;
    return Math.max(top + (onRoad ? LIFT : 0), deck ?? Number.NEGATIVE_INFINITY);
  }

  const cellOf = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  /** Asked many times over for one answer about water: nothing is made anew for it. */
  function wet(x: number, z: number) {
    const cell = cellOf(x, z);
    for (const h of tiles.values()) for (const ring of h.water.get(cell) ?? []) if (within(x, z, ring)) return true;
    return false;
  }

  /** What water one at this height would stand in: none on a road, a footpath or a deck that leads over it. */
  function water(x: number, z: number, y = Number.NEGATIVE_INFINITY) {
    if (!wet(x, z)) return undefined;
    const cell = cellOf(x, z);
    const over = [...tiles.values()].some((h) => h.over.get(cell)?.some((piece) => on(piece, x, z)));
    // A deck above the water, not a tunnel's far under it.
    const deck = deckAt(x, z, y);
    if (over || (deck !== undefined && deck > floor(x, z) - 0.2)) return undefined;
    // Narrow across one of four ways: an ariq.
    for (let a = 0; a < 4; a++) {
      const [dx, dz] = [Math.cos((a * Math.PI) / 4), Math.sin((a * Math.PI) / 4)];
      const bank = (way: number) => {
        for (let d = 0.25; d <= ARIQ; d += 0.25) if (!wet(x + way * dx * d, z + way * dz * d)) return d;
        return Number.POSITIVE_INFINITY;
      };
      const one = bank(1);
      if (one <= ARIQ && one + bank(-1) <= ARIQ + 0.25) return 'shallow' as const;
    }
    return 'deep' as const;
  }

  /** The banks near a place beyond which the water is deep. */
  function banks(rings: number[][], x: number, z: number) {
    const out: number[][] = [];
    for (const ring of rings)
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const [ax, az, bx, bz] = [ring[j], ring[j + 1], ring[i], ring[i + 1]];
        if (Math.min(ax, bx) > x + 100 || Math.max(ax, bx) < x - 100) continue;
        if (Math.min(az, bz) > z + 100 || Math.max(az, bz) < z - 100) continue;
        const l = Math.hypot(bx - ax, bz - az) || 1;
        const [nx, nz] = [(-(bz - az) / l) * 0.3, ((bx - ax) / l) * 0.3];
        // A side of a water course is long, and a bridge may cross it anywhere: piece by piece, each asked just off its
        // middle, on either side of it.
        const pieces = Math.ceil(l / 2);
        for (let k = 0; k < pieces; k++) {
          const [px, pz] = [ax + ((bx - ax) * k) / pieces, az + ((bz - az) * k) / pieces];
          const [qx, qz] = [px + (bx - ax) / pieces, pz + (bz - az) / pieces];
          const [mx, mz] = [(px + qx) / 2, (pz + qz) / 2];
          if (water(mx + nx, mz + nz) === 'deep' || water(mx - nx, mz - nz) === 'deep') out.push([px, pz, qx, qz]);
        }
      }
    return out;
  }

  /** The walls, waters and tree trunks of the tiles held, where they are in the city. */
  function standing() {
    const outlines = new Map<string, number[]>();
    const trunks: number[] = [];
    /** Yard walls with their gates, and those that stop a walker: all but the gates. */
    const [walls, yards, water]: number[][][] = [[], [], []];
    for (const { x, z, t } of tiles.values()) {
      const placed = (line: number[]) => line.map((v, i) => v + (i % 2 ? z : x));
      for (const wall of t.walls ?? []) {
        const line = placed(wall.line);
        walls.push(line);
        if (wall.kind !== GATE) yards.push(line);
      }
      for (const ring of t.water ?? []) water.push(placed(ring));
      for (const b of t.buildings)
        outlines.set(
          b.id,
          b.outline.map((v, i) => v + (i % 2 ? z : x)),
        );
      for (let i = 0; i < t.posts.length; i += 3) trunks.push(t.posts[i] + x, t.posts[i + 1] + z);
    }
    return { outlines: [...outlines.values()], trunks, walls, yards, water };
  }

  return {
    floor,
    /** Grows whenever a tile comes or goes. */
    get version() {
      return version;
    },
    add(key: string, x: number, z: number, t: Held['t']) {
      const { deck, sunk } = decks(x, z, t);
      const world = t.roads.map((r) => ({ ...r, line: r.line.map((v, i) => v + (i % 2 ? z : x)) }));
      const held: Held = {
        x,
        z,
        t,
        world,
        sunk,
        roads: new Map(),
        decks: new Map(),
        over: new Map(),
        water: new Map(),
      };
      for (const ring of t.water ?? []) {
        const at = ring.map((v, i) => v + (i % 2 ? z : x));
        file(
          held.water,
          at,
          at.filter((_, i) => i % 2 === 0),
          at.filter((_, i) => i % 2 === 1),
          0,
        );
      }
      // Two numbers a point.
      for (const road of t.roads)
        for (let i = 0; i + 3 < road.line.length; i += 2) {
          const [ax, az, bx, bz] = road.line.slice(i, i + 4);
          const piece = [x + ax, z + az, x + bx, z + bz, road.width / 2];
          const [xs, zs] = [
            [x + ax, x + bx],
            [z + az, z + bz],
          ];
          if (drivable(road)) file(held.roads, piece, xs, zs, road.width / 2);
          // Not a tunnel under the water; not a high bridge either, whose deck says for itself who is on it. A raised
          // footway has no deck.
          const above = [road.y[i / 2] - bilinear(t.heights, ax, az), road.y[i / 2 + 1] - bilinear(t.heights, bx, bz)];
          if (Math.min(...above) > -BRIDGE && (!drivable(road) || Math.max(...above) < BRIDGE))
            file(held.over, piece, xs, zs, road.width / 2);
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
    /** Walls, yard walls, trunks and whatever else `boxes` names. */
    solids(boxes: Boxes): Solids {
      let built = -1;
      let walls: Solids;
      let rings: number[][] = [];
      const now = () => {
        if (built !== version) {
          built = version;
          const { outlines, trunks, yards, water } = standing();
          walls = city(outlines, trunks, boxes, undefined, yards);
          rings = water;
        }
        return walls;
      };
      return {
        floor,
        push: (x, z, radius, through) => now().push(x, z, radius, through),
        atWall: (x, z, radius) => now().atWall!(x, z, radius),
        shutIn: (x, z) => {
          const solid = now();
          return solid.shutIn!(x, z, banks(rings, x, z));
        },
        water,
        sight: (x, z, tx, tz) => now().sight!(x, z, tx, tz),
      };
    },
    /** What the tiles held have, for mahalla life: residential streets, and what may be in the way beside them. */
    around() {
      const all = [...tiles.values()];
      return {
        ...standing(),
        roads: all.flatMap((held) => held.world),
        homes: all.flatMap((held) =>
          held.world.filter((r) => (r.kind === 'residential' || r.kind === 'living_street') && grounded(held, r)),
        ),
      };
    },
    /** The blocks of pavement and footway of the tiles held, for the passers-by. */
    blocks(): Block[] {
      const all = [...tiles.values()];
      // Lights are made of the roads of every tile held, as the cars see them: a junction on a border has arms in both.
      const lights = junctions(
        all.flatMap((held) => held.world),
        all.flatMap((held) => held.t.signals ?? []),
      );
      return all.flatMap((held) => {
        let lit = '';
        for (const r of held.world)
          for (const id of r.nodes) {
            const j = lights.get(id);
            if (j) lit += `${id} ${j.x.toFixed(1)} ${j.z.toFixed(1)} ${j.axis.toFixed(1)};`;
          }
        if (lit !== held.lit) [held.lit, held.walk] = [lit, undefined];
        return (held.walk ??= blocks(streetsOf(held, lights), shut));
      });
    },
  };
}
export type Ground = ReturnType<typeof createGround>;
