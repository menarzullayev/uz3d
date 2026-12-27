/**
 * Where the trees of the city stand: the ones OpenStreetMap maps, rows along the streets as Tashkent plants them, and a
 * scatter over parks and woods. Nothing stands on a carriageway, in a house or in water.
 */
import type { Area, Areas } from './areas.ts';
import type { Road } from './lift.ts';

/** Codes of team art's plant models (assets/registry). */
export const SPECIES = [
  'plant-chinar',
  'plant-poplar',
  'plant-elm',
  'plant-mulberry',
  'plant-chestnut',
  'plant-spruce',
] as const;
const [CHINAR, POPLAR, ELM, MULBERRY, CHESTNUT, SPRUCE] = SPECIES.keys();

export interface Tree {
  x: number;
  z: number;
  /** Index into SPECIES. */
  species: number;
}

/** A whole street gets one of these, by its kind; a park or a wood mixes them. */
const ROW: Record<string, number[]> = {
  primary: [CHINAR, CHINAR, CHESTNUT],
  secondary: [CHINAR, CHINAR, CHESTNUT, ELM],
  tertiary: [ELM, CHINAR, MULBERRY, POPLAR],
  unclassified: [ELM, MULBERRY, POPLAR],
  residential: [MULBERRY, MULBERRY, POPLAR, ELM],
  living_street: [MULBERRY],
};
const MIX = { grass: [CHINAR, CHESTNUT, ELM, ELM, SPRUCE], wood: [ELM, ELM, POPLAR, CHINAR] };
/** Metres between the trees of a row, of a park and of a wood. */
const APART = { row: 11, grass: 20, wood: 10 };
/** No two trees are closer than this, metres: parallel streets would plant the same ground twice. */
const CROWD = 4;

/** A well mixed number of a place, the same every time. */
export const roll = (x: number, z: number, salt = 0) => {
  let h = Math.imul(Math.round(x * 10) + salt, 0x27d4eb2d) ^ Math.imul(Math.round(z * 10) - salt, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
};
const pick = (from: number[], n: number) => from[n % from.length];

/** The outlines of the flat areas where no tree grows: water, pitches and car parks. Trees stand on paved squares. */
export const treeless = (areas: Area[]) =>
  areas.filter((a) => a.kind === 'water' || a.kind === 'pitch' || a.kind === 'parking').map((a) => a.rings);

/** Whether a place is in one of the outlines (even-odd over its rings) or nearer to its edge than `margin`. */
export function covered(shapes: number[][][], margin: number) {
  const CELL = 64;
  // A shape keeps its edges by bands of z, so that a lake with thousands of corners is asked as quickly as a house.
  const BAND = 16;
  const cells = new Map<string, Map<number, number[]>[]>();
  for (const rings of shapes) {
    const bands = new Map<number, number[]>();
    let [w, n, e, s] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const ring of rings)
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const [ax, az, bx, bz] = [ring[j], ring[j + 1], ring[i], ring[i + 1]];
        [w, e, n, s] = [Math.min(w, bx), Math.max(e, bx), Math.min(n, bz), Math.max(s, bz)];
        const last = Math.floor((Math.max(az, bz) + margin) / BAND);
        for (let band = Math.floor((Math.min(az, bz) - margin) / BAND); band <= last; band++) {
          const edges = bands.get(band);
          if (edges) edges.push(ax, az, bx, bz);
          else bands.set(band, [ax, az, bx, bz]);
        }
      }
    for (let cx = Math.floor((w - margin) / CELL); cx <= Math.floor((e + margin) / CELL); cx++)
      for (let cz = Math.floor((n - margin) / CELL); cz <= Math.floor((s + margin) / CELL); cz++) {
        const key = `${cx},${cz}`;
        const list = cells.get(key);
        if (list) list.push(bands);
        else cells.set(key, [bands]);
      }
  }
  return (x: number, z: number) =>
    (cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []).some((bands) => {
      const edges = bands.get(Math.floor(z / BAND)) ?? [];
      let inside = false;
      for (let i = 0; i < edges.length; i += 4) {
        const [ax, az, bx, bz] = [edges[i], edges[i + 1], edges[i + 2], edges[i + 3]];
        if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) inside = !inside;
        if (margin) {
          const [vx, vz] = [bx - ax, bz - az];
          const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
          if (Math.hypot(x - ax - vx * t, z - az - vz * t) < margin) return true;
        }
      }
      return inside;
    });
}

/**
 * `built` says that a house, water, a pitch or a car park is there, `free` that no carriageway is. Mapped trees stand where they were seen;
 * the others only where both allow.
 */
export function plant(
  roads: Road[],
  areas: Areas,
  built: (x: number, z: number) => boolean,
  free: (x: number, z: number) => boolean,
): Tree[] {
  const trees: Tree[] = [];
  // An entrance holds its place as a tree would: none is planted, mapped or not, within CROWD (4 m) of it.
  const taken = new Map<string, { x: number; z: number }[]>();
  for (let i = 0; i < (areas.entrances?.length ?? 0); i += 2) {
    const [x, z] = [areas.entrances![i], areas.entrances![i + 1]];
    const key = `${Math.floor(x / CROWD)},${Math.floor(z / CROWD)}`;
    taken.set(key, [...(taken.get(key) ?? []), { x, z }]);
  }
  const add = (x: number, z: number, species: number) => {
    const [cx, cz] = [Math.floor(x / CROWD), Math.floor(z / CROWD)];
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++)
        if (taken.get(`${cx + dx},${cz + dz}`)?.some((t) => Math.hypot(t.x - x, t.z - z) < CROWD)) return;
    const tree = { x, z, species };
    const key = `${cx},${cz}`;
    const here = taken.get(key);
    if (here) here.push(tree);
    else taken.set(key, [tree]);
    trees.push(tree);
  };
  const open = (x: number, z: number, species: number) => {
    if (free(x, z) && !built(x, z)) add(x, z, species);
  };

  for (let i = 0; i < areas.trees.length; i += 2) {
    const [x, z] = [areas.trees[i], areas.trees[i + 1]];
    add(x, z, pick(MIX.grass, roll(x, z)));
  }

  for (const road of roads) {
    const choice = ROW[road.kind];
    if (!choice || !road.drive || road.bridge || road.tunnel) continue;
    const way = Number(road.id.split(':')[0]) || 0;
    const species = pick(choice, roll(way, 0));
    const off = road.width / 2 + (choice === ROW.primary || choice === ROW.secondary ? 3 : 2);
    const { line } = road;
    let length = 0;
    for (let i = 2; i < line.length; i += 2) length += Math.hypot(line[i] - line[i - 2], line[i + 1] - line[i - 1]);
    // Clear of the junctions at both ends.
    let next = 8;
    let run = 0;
    for (let i = 2; i < line.length; i += 2) {
      const [ax, az] = [line[i - 2], line[i - 1]];
      const [dx, dz] = [line[i] - ax, line[i + 1] - az];
      const part = Math.hypot(dx, dz);
      if (!part) continue;
      for (; next <= run + part && next <= length - 8; next += APART.row) {
        const t = (next - run) / part;
        const [x, z] = [ax + dx * t, az + dz * t];
        for (const side of [-off, off]) open(x - (dz / part) * side, z + (dx / part) * side, species);
      }
      run += part;
    }
  }

  const green = areas.areas.filter(
    (a): a is Area & { kind: 'grass' | 'wood' } => a.kind === 'grass' || a.kind === 'wood',
  );
  for (const { kind, rings } of green) {
    const step = APART[kind];
    const within = covered([rings], 0);
    let [w, n, e, s] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < rings[0].length; i += 2) {
      [w, e] = [Math.min(w, rings[0][i]), Math.max(e, rings[0][i])];
      [n, s] = [Math.min(n, rings[0][i + 1]), Math.max(s, rings[0][i + 1])];
    }
    // A grid fixed to the world, so that two pieces of one park do not crowd at their seam.
    for (let gx = Math.floor(w / step); gx * step <= e; gx++)
      for (let gz = Math.floor(n / step); gz * step <= s; gz++) {
        const n1 = roll(gx, gz, 1);
        const x = gx * step + ((n1 % 1000) / 1000) * step * 0.7;
        const z = gz * step + (((n1 >>> 10) % 1000) / 1000) * step * 0.7;
        if (within(x, z)) open(x, z, pick(MIX[kind], n1 >>> 20));
      }
  }
  return trees;
}
