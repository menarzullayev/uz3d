// What people stop at, stood where it belongs: playgrounds in the yards between the blocks and where the map has them,
// power poles and transformers along the mahallas' streets, cash machines at banks, tapchans at choyxonas, melon stands
// at bazaars and along the big roads out of town. The client draws team art's models at these places.
import { densify, type Road } from './lift.ts';
import type { Building } from './merge.ts';
import { blankSpots } from './mesh.ts';
import { covered } from './plant.ts';
import { contains, minRect } from './shapes.ts';
import { atGate, lineIndex, type Piece, toPiece, type Wall, ways } from './walls.ts';

/**
 * Team art's codes, in the order the `props` layer names them; with the room each takes around its middle, and half its
 * width and depth on the ground, metres (a pole's arms are high up).
 */
export const STANDS = [
  ['prop-playground', 4.2, 3.72, 1.97],
  ['prop-playground-2', 3.6, 3.07, 1.83],
  ['prop-power', 0.55, 0.75, 0.45],
  ['prop-power-2', 0.4, 0.2, 0.2],
  ['prop-atm', 0.6, 0.45, 0.45],
  ['prop-atm-2', 0.5, 0.33, 0.32],
  ['prop-tapchan', 1.55, 1.1, 1.1],
  ['prop-tapchan-2', 1.8, 1.27, 1.27],
  ['prop-melon', 1.45, 1.34, 0.58],
  ['prop-melon-2', 1.45, 1.31, 0.58],
  ['prop-gate', 2, 1.98, 0.4],
  ['prop-ev', 2.9, 1.25, 2.67],
  ['prop-gate-2', 2, 1.98, 0.4],
  ['prop-gate-3', 2, 1.98, 0.4],
  ['prop-bazaar-row', 3.5, 3, 1.8],
  ['prop-bazaar-row-2', 3.5, 3, 1.8],
  ['prop-bazaar-row-3', 3.5, 3, 1.8],
  ['prop-bazaar-row-4', 3.5, 3, 1.8],
] as const;
const kind = (code: (typeof STANDS)[number][0]) => STANDS.findIndex(([c]) => c === code);

export interface Stand {
  kind: number;
  x: number;
  z: number;
  /** Which way its front looks, a unit vector on the map. */
  nx: number;
  nz: number;
  /** A counter module of a bazaar: the row it is part of. */
  row?: string;
}

export interface Ground {
  roads: Road[];
  buildings: Building[];
  walls: Wall[];
  /** Where nothing stands: water and parking, each a list of rings. */
  areas: number[][][];
  /** Canopies, each a list of rings: only the counters of a bazaar stand under one. */
  roofs: number[][][];
  /** Stops, doors and pavilions: x, z, radius. */
  spots: [number, number, number][];
  /** Of the map: banks and cash machines, choyxonas, playgrounds (x, z pairs); markets as outer rings. */
  atms: number[];
  choyxonas: number[];
  playgrounds: number[];
  markets: number[][];
  /** Of the map: parks and gardens as outer rings. */
  parks: number[][];
  /** Lawns and woods, each a list of rings: no counter spills onto them. */
  green: number[][][];
  /** Bus stops, x, z pairs: a gate beside one is worth a model, like one beside a choyxona. */
  stops: number[];
  /** The buildings whose walls the city draws: a cash machine stands against one. */
  faces: Building[];
  /** Outer rings of the shopping centres and hotels. */
  centres: number[][];
  /** Round each landmark: x, z, and how far from there no playground is put. */
  landmarks: [number, number, number][];
}

/** What is solid of a stand, as circles for the logic tile: their places along its width, and their radius. */
const SOLID: Partial<Record<(typeof STANDS)[number][0], [number[], number]>> = {
  'prop-power': [[0], 0.6],
  'prop-power-2': [[0], 0.2],
  'prop-playground': [[-2.4, 0, 2.4], 1.3],
  'prop-playground-2': [[-1.9, 0, 1.9], 1.2],
};
/** The circles of all that is solid: x, z, radius. */
export function solids(list: Stand[]): [number, number, number][] {
  return list.flatMap(({ kind: k, x, z, nx, nz }) => {
    const [aside, r] = SOLID[STANDS[k][0]] ?? [[], 0];
    return aside.map((a): [number, number, number] => [x - nz * a, z + nx * a, r]);
  });
}

/** Metres from the middle of a counter module to the customers' side of either of its two counters. */
const FRONT = 1.35;
/**
 * What stops cars and people at the counters: along each run of modules put end to end, a line a metre high in front of
 * either counter. The aisle between the two stays free for the seller, open at the run's ends. Nothing of it is drawn.
 */
export function counterWalls(list: Stand[]): Wall[] {
  const rows = new Map<string, Stand[]>();
  for (const s of list) {
    if (!s.row) continue;
    const row = rows.get(s.row);
    if (row) row.push(s);
    else rows.set(s.row, [s]);
  }
  return [...rows.values()].flatMap((row) => {
    const { nx, nz } = row[0];
    /** How far along the row, towards (-nz, nx). */
    const at = (s: Stand) => s.z * nx - s.x * nz;
    const runs: Stand[][] = [];
    for (const s of row.sort((a, b) => at(a) - at(b))) {
      const run = runs.at(-1);
      if (run && at(s) - at(run[run.length - 1]) < ALONG + 0.1) run.push(s);
      else runs.push([s]);
    }
    return runs.flatMap((run) => {
      const [a, b, end] = [run[0], run[run.length - 1], ALONG / 2];
      return [-FRONT, FRONT].map((side): Wall => {
        const [dx, dz] = [nx * side, nz * side];
        const line = [a.x + nz * end + dx, a.z - nx * end + dz, b.x - nz * end + dx, b.z + nx * end + dz];
        return { line, height: 1, tone: 0 };
      });
    });
  });
}

/** How many of the largest centres and hotels have a charging point. */
const CHARGERS = 8;

/** The middle and eight points round the edge of the ground a stand covers. */
function footing({ kind: k, x, z, nx, nz }: Stand): [number, number][] {
  const [, , wide, deep] = STANDS[k];
  return [-1, 0, 1].flatMap((a) =>
    [-1, 0, 1].map((b): [number, number] => [x + a * -nz * wide + b * nx * deep, z + a * nx * wide + b * nz * deep]),
  );
}

/** How many stands cover a carriageway or a footway on the ground, and how many a building. */
export function misplaced(list: Stand[], roads: Road[], buildings: Building[]) {
  const near = lineIndex(
    ways(
      roads.filter((r) => !r.bridge),
      0,
      0,
    ),
  );
  const inside = covered(
    buildings.filter((b) => !b.from).map((b) => b.rings),
    0,
  );
  return {
    onWay: list.filter((s) => footing(s).some(([x, z]) => near(x, z).some((p) => toPiece(x, z, p) < p[4]))).length,
    inBuilding: list.filter((s) => footing(s).some(([x, z]) => inside(x, z))).length,
  };
}

const hash = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};
const GATES = ['prop-gate', 'prop-gate-2', 'prop-gate-3'] as const;
/** Fruit, spices, bread and cloth: a row of a bazaar sells one of them. */
const COUNTERS = ['prop-bazaar-row', 'prop-bazaar-row-2', 'prop-bazaar-row-3', 'prop-bazaar-row-4'] as const;
/** Metres a counter module takes along its row, and between the middles of two rows. */
const [ALONG, ACROSS] = [6, 6];
/** As many modules as one bazaar has: the city's largest are half a kilometre across. */
const STALLS = 600;
/** How far past a bazaar's outline its counters take land that nothing else uses, metres. */
const SPILL = 30;
const SIDE_STREET = /^(residential|living_street)$/;
const BIG_ROAD = /^(trunk|primary)$/;
/** Metres between the poles of a street, and how many of them go to a transformer. */
const POLES = 35;
const TRANSFORMER = 10;
/** How far from a bank or a bazaar the wall its machine stands against may be, metres. */
const NEAR_WALL = 25;
/** Farther from the middle of the city than this a big road is out of town. */
const TOWN = 9000;
/** Square metres from which a park has a playground. */
const PARK = 3000;

export function stands(g: Ground): Stand[] {
  const roadsNear = lineIndex(ways(g.roads, 0.8, 0.2));
  const wallsNear = lineIndex(
    (function* (): Generator<Piece> {
      for (const { line } of g.walls)
        for (let i = 2; i < line.length; i += 2) yield [line[i - 2], line[i - 1], line[i], line[i + 1], 5];
    })(),
  );
  const gated = atGate(g.walls);
  const inside = covered([...g.buildings.map((b) => b.rings), ...g.areas], 0.2);
  const roofed = covered(g.roofs, 0.2);
  const green = covered([...g.parks.map((ring) => [ring]), ...g.green], 0.2);
  const spotted = lineIndex(g.spots.map(([x, z, r]): Piece => [x, z, x, z, r + 5]));

  const out: Stand[] = [];
  const taken = new Map<string, Stand[]>();
  const cell = (x: number, z: number) => `${Math.floor(x / 64)},${Math.floor(z / 64)}`;
  /** Whether nothing is within `r` metres of the place: no way, wall, house, water, door or stand. */
  const free = (x: number, z: number, r: number) => {
    if (gated(x, z)) return false;
    if (roadsNear(x, z).some((p) => toPiece(x, z, p) < p[4] + r)) return false;
    if (wallsNear(x, z).some((p) => toPiece(x, z, p) < r + 0.2)) return false;
    if (spotted(x, z).some((p) => toPiece(x, z, p) < p[4] - 5 + r)) return false;
    for (let i = 0; i < 9; i++) {
      const a = (i * Math.PI) / 4;
      const [px, pz] = [x + (i < 8 ? r * Math.cos(a) : 0), z + (i < 8 ? r * Math.sin(a) : 0)];
      if (inside(px, pz) || roofed(px, pz)) return false;
    }
    for (let dx = -64; dx <= 64; dx += 64)
      for (let dz = -64; dz <= 64; dz += 64)
        for (const s of taken.get(cell(x + dx, z + dz)) ?? [])
          if (Math.hypot(s.x - x, s.z - z) < r + STANDS[s.kind][1]) return false;
    return true;
  };
  const add = (stand: Stand) => {
    out.push(stand);
    const key = cell(stand.x, stand.z);
    const list = taken.get(key);
    if (list) list.push(stand);
    else taken.set(key, [stand]);
  };
  const ways0 = lineIndex(
    ways(
      g.roads.filter((r) => !r.bridge),
      0,
      0,
    ),
  );
  const built = covered(
    g.buildings.filter((b) => !b.from).map((b) => b.rings),
    0,
  );
  /** Whether the ground it covers is off every way and out of every building. */
  const fits = (stand: Stand) =>
    footing(stand).every(([x, z]) => !built(x, z) && !ways0(x, z).some((p) => toPiece(x, z, p) < p[4]));
  const put = (code: (typeof STANDS)[number][0], x: number, z: number, nx: number, nz: number) => {
    const k = kind(code);
    const length = Math.hypot(nx, nz) || 1;
    const stand = { kind: k, x, z, nx: nx / length, nz: nz / length };
    if (!free(x, z, STANDS[k][1]) || !fits(stand)) return false;
    add(stand);
    return true;
  };

  const fronts = new Map<string, Building[]>();
  for (const b of g.faces) {
    const key = cell(b.rings[0][0], b.rings[0][1]);
    const list = fronts.get(key);
    if (list) list.push(b);
    else fronts.set(key, [b]);
  }
  /**
   * A cash machine or a terminal with its back to a wall near a place, on the street side of it, before no window and no
   * door. Says whether there was such a wall.
   */
  const atWall = (x: number, z: number, code: 'prop-atm' | 'prop-atm-2') => {
    const k = kind(code);
    const [, , wide, deep] = STANDS[k];
    const spots: { stand: Stand; d: number }[] = [];
    for (let dx = -64; dx <= 64; dx += 64)
      for (let dz = -64; dz <= 64; dz += 64)
        for (const b of fronts.get(cell(x + dx, z + dz)) ?? [])
          for (const [wx, wz, nx, nz] of blankSpots(b, wide)) {
            const d = Math.hypot(wx - x, wz - z);
            if (d > NEAR_WALL) continue;
            const stand = { kind: k, x: wx + nx * (deep + 0.05), z: wz + nz * (deep + 0.05), nx, nz };
            spots.push({ stand, d });
          }
    spots.sort((a, b) => a.d - b.d);
    for (const { stand } of spots) {
      const street = toStreet(stand.x, stand.z);
      if (!street || stand.nx * street[0] + stand.nz * street[1] < 0.5) continue;
      // Its back is at the wall, so the room around it is looked at in front only.
      if (!fits(stand)) continue;
      if (wallsNear(stand.x, stand.z).some((p) => toPiece(stand.x, stand.z, p) < wide + 0.2)) continue;
      if (spotted(stand.x, stand.z).some((p) => toPiece(stand.x, stand.z, p) < p[4] - 5 + wide + 0.2)) continue;
      const close = (s: Stand) => Math.hypot(s.x - stand.x, s.z - stand.z) < wide + STANDS[s.kind][1];
      if ((taken.get(cell(stand.x, stand.z)) ?? []).some(close)) continue;
      add(stand);
      return true;
    }
    return false;
  };

  const drives = lineIndex(
    ways(
      g.roads.filter((r) => r.drive),
      60,
      60,
    ),
  );
  /** The way from a place to the nearest street within 60 m, if any: what stands there looks that way. */
  const toStreet = (x: number, z: number): [number, number] | undefined => {
    let best: [number, number] | undefined;
    let near = Number.POSITIVE_INFINITY;
    for (const [ax, az, bx, bz] of drives(x, z)) {
      const [vx, vz] = [bx - ax, bz - az];
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
      const [dx, dz] = [ax + vx * t - x, az + vz * t - z];
      const d = Math.hypot(dx, dz);
      if (d < near) {
        near = d;
        best = [dx / (d || 1), dz / (d || 1)];
      }
    }
    return best;
  };
  /**
   * A row of them by a place of the map, facing the street: at the first spot where the whole row finds room, going
   * from the place to the street and then away from it. Says whether there was one.
   */
  const byPlace = (x: number, z: number, codes: (typeof STANDS)[number][0][], apart: number) => {
    const [nx, nz] = toStreet(x, z) ?? [0, 1];
    for (let step = 0; step <= 40; step++) {
      const out = step % 2 ? -(step + 1) / 2 : step / 2;
      const row = codes.map((code, i): [(typeof STANDS)[number][0], number, number] => {
        const along = (i - (codes.length - 1) / 2) * apart;
        return [code, x + nx * out - nz * along, z + nz * out + nx * along];
      });
      if (row.every(([code, px, pz]) => free(px, pz, STANDS[kind(code)][1]))) {
        for (const [code, px, pz] of row) put(code, px, pz, nx, nz);
        return true;
      }
    }
    return false;
  };
  const pairs = (flat: number[]) => Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]]);

  // A gate where people stop: the painted one of the nearest wall gets team art's model over it.
  const gates = lineIndex(
    g.walls.flatMap((w): Piece[] => (w.gate ? [[w.line[0], w.line[1], w.line.at(-2)!, w.line.at(-1)!, 40]] : [])),
  );
  for (const [x, z] of [...pairs(g.stops), ...pairs(g.choyxonas)]) {
    const [best] = gates(x, z)
      .map((p) => ({ p, d: toPiece(x, z, p) }))
      .filter(({ d }) => d < 40)
      .sort((a, b) => a.d - b.d);
    if (!best) continue;
    const [ax, az, bx, bz] = best.p;
    const [mx, mz] = [(ax + bx) / 2, (az + bz) / 2];
    if ((taken.get(cell(mx, mz)) ?? []).some((s) => Math.hypot(s.x - mx, s.z - mz) < 1)) continue;
    const length = Math.hypot(bx - ax, bz - az) || 1;
    let [nx, nz] = [-(bz - az) / length, (bx - ax) / length];
    const street = toStreet(mx, mz);
    if (street && nx * street[0] + nz * street[1] < 0) [nx, nz] = [-nx, -nz];
    add({ kind: kind(GATES[hash(`${Math.round(mx)},${Math.round(mz)}`) % GATES.length]), x: mx, z: mz, nx, nz });
  }

  /** Room for a counter module: unlike what stands alone, it may touch its neighbours in the row. */
  const room = (stand: Stand) => {
    const { x, z } = stand;
    if (gated(x, z) || spotted(x, z).some((p) => toPiece(x, z, p) < p[4] - 5 + 3.5)) return false;
    for (let dx = -64; dx <= 64; dx += 64)
      for (let dz = -64; dz <= 64; dz += 64)
        for (const s of taken.get(cell(x + dx, z + dz)) ?? []) {
          const apart = COUNTERS.includes(STANDS[s.kind][0] as (typeof COUNTERS)[number])
            ? 5.9
            : 3.5 + STANDS[s.kind][1];
          if (Math.hypot(s.x - x, s.z - z) < apart) return false;
        }
    return footing(stand).every(
      ([px, pz]) =>
        !inside(px, pz) &&
        !ways0(px, pz).some((p) => toPiece(px, pz, p) < p[4] + 0.5) &&
        !wallsNear(px, pz).some((p) => toPiece(px, pz, p) < 0.5),
    );
  };
  /** Whether one can walk straight from a place to another: no way, wall, house or water between. */
  const passable = (x1: number, z1: number, x2: number, z2: number) => {
    const n = Math.ceil(Math.hypot(x2 - x1, z2 - z1));
    for (let k = 1; k < n; k++) {
      const [x, z] = [x1 + ((x2 - x1) * k) / n, z1 + ((z2 - z1) * k) / n];
      if (inside(x, z) || ways0(x, z).some((p) => toPiece(x, z, p) < p[4])) return false;
      if (wallsNear(x, z).some((p) => toPiece(x, z, p) < 0.5)) return false;
    }
    return true;
  };
  /**
   * Rows of covered counters over the square of a bazaar, along its longer side, from the middle out, with a way across
   * after every four modules; then on over the unused land beside it, as far as the rows go unbroken from its outline.
   */
  const counters = (ring: number[]) => {
    const box = minRect(ring);
    let [ux, uz, vx, vz] = [box[2] - box[0], box[3] - box[1], box[4] - box[2], box[5] - box[3]];
    if (Math.hypot(vx, vz) > Math.hypot(ux, uz)) [ux, uz, vx, vz] = [vx, vz, ux, uz];
    const [long, short] = [Math.hypot(ux, uz), Math.hypot(vx, vz)];
    if (!short) return;
    [ux, uz, vx, vz] = [ux / long, uz / long, vx / short, vz / short];
    const [cx, cz] = [(box[0] + box[4]) / 2, (box[1] + box[5]) / 2];
    const [m, n] = [Math.floor(long / ALONG), Math.floor(short / ACROSS)];
    const [more, wider] = [Math.floor(SPILL / ALONG), Math.floor(SPILL / ACROSS)];
    const aisle = (i: number) => ((i % 5) + 5) % 5 === 4;
    /** The nearest point of the outline, and how far it is. */
    const edge = (x: number, z: number) => {
      let best = [0, 0, Number.POSITIVE_INFINITY];
      for (let a = 0, b = ring.length - 2; a < ring.length; b = a, a += 2) {
        const [ax, az, dx, dz] = [ring[b], ring[b + 1], ring[a] - ring[b], ring[a + 1] - ring[b + 1]];
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const far = Math.hypot(x - ax - t * dx, z - az - t * dz);
        if (far < best[2]) best = [ax + t * dx, az + t * dz, far];
      }
      return best;
    };
    // Another bazaar's land is its own.
    const others = g.markets.filter((other) => other !== ring);
    const cells: { i: number; j: number; stand: Omit<Stand, 'row'>; own: boolean; order: number }[] = [];
    for (let i = -more; i < m + more; i++)
      if (!aisle(i))
        for (let j = -wider; j < n + wider; j++) {
          const [s, t] = [(i - (m - 1) / 2) * ALONG, (j - (n - 1) / 2) * ACROSS];
          const code = COUNTERS[((j % COUNTERS.length) + COUNTERS.length) % COUNTERS.length];
          const stand = { kind: kind(code), x: cx + ux * s + vx * t, z: cz + uz * s + vz * t, nx: vx, nz: vz };
          const own = footing(stand).every(([x, z]) => contains([ring], x, z));
          const away = own ? 0 : edge(stand.x, stand.z)[2];
          if (away <= SPILL) cells.push({ i, j, stand, own, order: own ? Math.hypot(s, t) : away });
        }
    cells.sort((a, b) => Number(b.own) - Number(a.own) || a.order - b.order);
    const stood = new Map<string, Omit<Stand, 'row'>>();
    for (const { i, j, stand, own, order } of cells) {
      if (stood.size === STALLS) break;
      // Outside: on unused land only, at the outline or next to a counter already there (across a way through, too).
      if (!own) {
        const beside = [
          [i - 1, j],
          [i + 1, j],
          [i, j - 1],
          [i, j + 1],
        ];
        if (aisle(i - 1)) beside.push([i - 2, j]);
        if (aisle(i + 1)) beside.push([i + 2, j]);
        if (footing(stand).some(([x, z]) => green(x, z) || others.some((o) => contains([o], x, z)))) continue;
        // Never from across a street or a wall.
        const [ex, ez] = edge(stand.x, stand.z);
        const joined =
          (order <= ACROSS && passable(stand.x, stand.z, ex, ez)) ||
          beside.some(([a, b]) => {
            const next = stood.get(`${a},${b}`);
            return next !== undefined && passable(stand.x, stand.z, next.x, next.z);
          });
        if (!joined) continue;
      }
      if (!room(stand)) continue;
      add({ ...stand, row: `${box[0]},${box[1]},${j}` });
      stood.set(`${i},${j}`, stand);
    }
  };

  // The places of the map first: what is added of our own keeps clear of them.
  for (const [x, z] of pairs(g.playgrounds)) byPlace(x, z, [(x + z) & 1 ? 'prop-playground-2' : 'prop-playground'], 0);
  for (const [x, z] of pairs(g.atms)) atWall(x, z, (x + z) & 1 ? 'prop-atm-2' : 'prop-atm');
  for (const [x, z] of pairs(g.choyxonas)) byPlace(x, z, ['prop-tapchan', 'prop-tapchan-2'], 3.6);
  for (const ring of g.markets) {
    // At the corners of the market, the ones nearest a street first, until there is room.
    const off = ([x, z]: number[]) => Math.min(...drives(x, z).map((p) => toPiece(x, z, p)), 1000);
    const corners = pairs(ring).sort((a, b) => off(a) - off(b));
    corners.some(([x, z]) => byPlace(x, z, ['prop-melon', 'prop-melon-2', 'prop-melon'], 3));
    corners.some(([x, z]) => atWall(x, z, 'prop-atm-2'));
    counters(ring);
  }

  // A charging point at the street side of the largest centres and hotels, its bay towards the street.
  const size = (ring: number[]) => {
    let sum = 0;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      sum += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
    }
    return sum / 2;
  };
  let chargers = 0;
  for (const ring of [...g.centres].sort((a, b) => Math.abs(size(b)) - Math.abs(size(a)))) {
    const turn = Math.sign(size(ring));
    const stood = pairs(ring).some(([ax, az], i, all) => {
      const [bx, bz] = all[(i + 1) % all.length];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 6) return false;
      const [nx, nz] = [(turn * (bz - az)) / length, (turn * (ax - bx)) / length];
      const [x, z] = [(ax + bx) / 2 + nx * 3.2, (az + bz) / 2 + nz * 3.2];
      const street = toStreet(x, z);
      return !!street && nx * street[0] + nz * street[1] > 0.5 && put('prop-ev', x, z, nx, nz);
    });
    if (stood && ++chargers === CHARGERS) break;
  }

  // A playground in every park of some size that the map gives none.
  for (const ring of g.parks) {
    if (Math.abs(size(ring)) < PARK) continue;
    const within = covered([[ring]], 0);
    if (pairs(g.playgrounds).some(([x, z]) => within(x, z))) continue;
    const corners = pairs(ring);
    const [mx, mz] = [0, 1].map((k) => corners.reduce((sum, c) => sum + c[k], 0) / corners.length);
    for (let i = 0; i < 40; i++) {
      // Outward from the middle in a spiral.
      const [r, a] = [3 * Math.sqrt(i), 2.4 * i];
      const [x, z] = [mx + r * Math.cos(a), mz + r * Math.sin(a)];
      const [nx, nz] = toStreet(x, z) ?? [0, 1];
      if (within(x, z) && put(hash(`${mx}`) % 2 ? 'prop-playground' : 'prop-playground-2', x, z, nx, nz)) break;
    }
  }

  // Playgrounds in the yards: beside one in five blocks of flats, ten metres off a long wall.
  for (const b of g.buildings) {
    if (b.kind !== 'khrushchevka' && b.kind !== 'panel') continue;
    const seed = hash(b.id);
    if (seed % 5) continue;
    const c = minRect(b.rings[0]);
    const [mx, mz] = [(c[0] + c[4]) / 2, (c[1] + c[5]) / 2];
    const first = Math.hypot(c[2] - c[0], c[3] - c[1]);
    const second = Math.hypot(c[4] - c[2], c[5] - c[3]);
    // Across the shorter side lies a long wall.
    const [ux, uz, deep] =
      first < second
        ? [(c[2] - c[0]) / first, (c[3] - c[1]) / first, first]
        : [(c[4] - c[2]) / second, (c[5] - c[3]) / second, second];
    for (const side of seed % 2 ? [1, -1] : [-1, 1]) {
      const off = deep / 2 + 10;
      const [x, z] = [mx + ux * side * off, mz + uz * side * off];
      // Not two next to each other.
      let lonely = true;
      for (let dx = -64; dx <= 64; dx += 64)
        for (let dz = -64; dz <= 64; dz += 64)
          for (const s of taken.get(cell(x + dx, z + dz)) ?? [])
            if (s.kind <= 1 && Math.hypot(s.x - x, s.z - z) < 60) lonely = false;
      if (lonely && put(seed % 3 ? 'prop-playground' : 'prop-playground-2', x, z, -ux * side, -uz * side)) break;
    }
  }

  // Poles along the side streets that have houses, and a transformer by every tenth.
  const houses = lineIndex(
    g.buildings.flatMap((b) =>
      b.kind === 'house' ? [[b.rings[0][0], b.rings[0][1], b.rings[0][0], b.rings[0][1], 20] as Piece] : [],
    ),
  );
  for (const road of g.roads) {
    if (!SIDE_STREET.test(road.kind) || road.bridge || road.tunnel) continue;
    const line = densify(road.line, 1);
    const seed = hash(`${road.line[0]},${road.line[1]}`);
    const side = seed % 2 ? 1 : -1;
    let next = 8;
    let along = 0;
    let count = seed % TRANSFORMER;
    for (let i = 2; i < line.length; i += 2) {
      const [dx, dz] = [line[i] - line[i - 2], line[i + 1] - line[i - 1]];
      const length = Math.hypot(dx, dz);
      along += length;
      if (along < next || !length) continue;
      const [ux, uz] = [dx / length, dz / length];
      const [nx, nz] = [-uz * side, ux * side];
      const [x, z] = [line[i] + nx * (road.width / 2 + 1.6), line[i + 1] + nz * (road.width / 2 + 1.6)];
      if (!houses(x, z).some((p) => toPiece(x, z, p) < 20)) continue;
      // The pole's arms reach across the street's way, so the wires run along it.
      if (!put('prop-power-2', x, z, ux, uz)) continue;
      next = along + POLES;
      // Deeper than a pole: a little farther from the carriageway.
      if (++count % TRANSFORMER === 0) put('prop-power', x + ux * 2.5 + nx * 0.1, z + uz * 2.5 + nz * 0.1, -nx, -nz);
    }
  }

  // Melon stands along the big roads out of town: a row in every square of 1.5 km that such a road passes.
  const squares = new Set<string>();
  for (const road of g.roads) {
    if (!BIG_ROAD.test(road.kind) || road.bridge || road.tunnel) continue;
    const line = densify(road.line, 5);
    for (let i = 2; i < line.length; i += 2) {
      const [x, z] = [line[i], line[i + 1]];
      const square = `${Math.floor(x / 1500)},${Math.floor(z / 1500)}`;
      if (squares.has(square) || Math.hypot(x, z) < TOWN) continue;
      const [dx, dz] = [x - line[i - 2], z - line[i - 1]];
      const length = Math.hypot(dx, dz) || 1;
      // To the right of the way the line runs, clear of the carriageway.
      const [nx, nz] = [-dz / length, dx / length];
      const off = road.width / 2 + 3.5;
      const row = [-3, 0, 3].map((s) => [x + nx * off + (dx / length) * s, z + nz * off + (dz / length) * s]);
      if (!row.every(([px, pz]) => free(px, pz, 1.4))) continue;
      squares.add(square);
      row.forEach(([px, pz], k) => put(k === 1 ? 'prop-melon-2' : 'prop-melon', px, pz, -nx, -nz));
    }
  }
  // A monument stands alone: no swings beside its plinth, whether the map has them or not.
  const byLandmark = (s: Stand) =>
    STANDS[s.kind][0].startsWith('prop-playground') &&
    g.landmarks.some(([x, z, r]) => Math.hypot(s.x - x, s.z - z) < r);
  return out.filter((s) => !byLandmark(s));
}
