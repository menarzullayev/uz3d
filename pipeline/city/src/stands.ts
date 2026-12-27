// What people stop at, stood where it belongs: playgrounds in the yards between the blocks and where the map has them,
// power poles and transformers along the mahallas' streets, cash machines at banks, tapchans at choyxonas, melon stands
// at bazaars and along the big roads out of town. The client draws team art's models at these places.
import { densify, type Road } from './lift.ts';
import type { Building } from './merge.ts';
import { covered } from './plant.ts';
import { minRect } from './shapes.ts';
import { lineIndex, type Piece, toPiece, type Wall, ways } from './walls.ts';

/** Team art's codes, in the order stands.json names them; with the room each takes around its middle, metres. */
export const STANDS = [
  ['prop-playground', 4.2],
  ['prop-playground-2', 3.6],
  ['prop-power', 0.55],
  ['prop-power-2', 0.4],
  ['prop-atm', 0.6],
  ['prop-atm-2', 0.5],
  ['prop-tapchan', 1.5],
  ['prop-tapchan-2', 1.7],
  ['prop-melon', 1.4],
  ['prop-melon-2', 1.4],
  ['prop-gate', 2],
] as const;
const kind = (code: (typeof STANDS)[number][0]) => STANDS.findIndex(([c]) => c === code);

export interface Stand {
  kind: number;
  x: number;
  z: number;
  /** Which way its front looks, a unit vector on the map. */
  nx: number;
  nz: number;
}

export interface Ground {
  roads: Road[];
  buildings: Building[];
  walls: Wall[];
  /** Where nothing stands: water and parking, each a list of rings. */
  areas: number[][][];
  /** Stops, doors and pavilions: x, z, radius. */
  spots: [number, number, number][];
  /** Of the map: banks and cash machines, choyxonas, playgrounds (x, z pairs); markets as outer rings. */
  atms: number[];
  choyxonas: number[];
  playgrounds: number[];
  markets: number[][];
  /** Of the map: parks and gardens as outer rings. */
  parks: number[][];
  /** Bus stops, x, z pairs: a gate beside one is worth a model, like one beside a choyxona. */
  stops: number[];
}

const hash = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};
const SIDE_STREET = /^(residential|living_street)$/;
const BIG_ROAD = /^(trunk|primary)$/;
/** Metres between the poles of a street, and how many of them go to a transformer. */
const POLES = 35;
const TRANSFORMER = 10;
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
  const inside = covered([...g.buildings.map((b) => b.rings), ...g.areas], 0.2);
  const spotted = lineIndex(g.spots.map(([x, z, r]): Piece => [x, z, x, z, r + 5]));

  const out: Stand[] = [];
  const taken = new Map<string, Stand[]>();
  const cell = (x: number, z: number) => `${Math.floor(x / 64)},${Math.floor(z / 64)}`;
  /** Whether nothing is within `r` metres of the place: no way, wall, house, water, door or stand. */
  const free = (x: number, z: number, r: number) => {
    if (roadsNear(x, z).some((p) => toPiece(x, z, p) < p[4] + r)) return false;
    if (wallsNear(x, z).some((p) => toPiece(x, z, p) < r + 0.2)) return false;
    if (spotted(x, z).some((p) => toPiece(x, z, p) < p[4] - 5 + r)) return false;
    for (let i = 0; i < 9; i++) {
      const a = (i * Math.PI) / 4;
      if (inside(x + (i < 8 ? r * Math.cos(a) : 0), z + (i < 8 ? r * Math.sin(a) : 0))) return false;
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
  const put = (code: (typeof STANDS)[number][0], x: number, z: number, nx: number, nz: number) => {
    const k = kind(code);
    if (!free(x, z, STANDS[k][1])) return false;
    const length = Math.hypot(nx, nz) || 1;
    add({ kind: k, x, z, nx: nx / length, nz: nz / length });
    return true;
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
    add({ kind: kind('prop-gate'), x: mx, z: mz, nx, nz });
  }

  // The places of the map first: what is added of our own keeps clear of them.
  for (const [x, z] of pairs(g.playgrounds)) byPlace(x, z, [(x + z) & 1 ? 'prop-playground-2' : 'prop-playground'], 0);
  for (const [x, z] of pairs(g.atms)) byPlace(x, z, [(x + z) & 1 ? 'prop-atm-2' : 'prop-atm'], 0);
  for (const [x, z] of pairs(g.choyxonas)) byPlace(x, z, ['prop-tapchan', 'prop-tapchan-2'], 3.6);
  for (const ring of g.markets) {
    // At the corners of the market, the ones nearest a street first, until there is room.
    const off = ([x, z]: number[]) => Math.min(...drives(x, z).map((p) => toPiece(x, z, p)), 1000);
    const corners = pairs(ring).sort((a, b) => off(a) - off(b));
    corners.some(([x, z]) => byPlace(x, z, ['prop-melon', 'prop-melon-2', 'prop-melon'], 3));
    corners.some(([x, z]) => byPlace(x, z, ['prop-atm-2'], 0));
  }

  // A playground in every park of some size that the map gives none.
  for (const ring of g.parks) {
    let area = 0;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
    }
    if (Math.abs(area) < 2 * PARK) continue;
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
  return out;
}
