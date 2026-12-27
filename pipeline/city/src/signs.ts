/**
 * Where the name of every shop and service hangs: on the wall of a building next to it that looks at a way, at the
 * height of a ground floor lintel. Written to `signs.json` of a city version; the client letters and draws them.
 */
import type { Building } from './merge.ts';
import { area, contains } from './shapes.ts';

/** The middle of the sign, the way it looks (on the map), its width in metres, the name, and 1 if lit all night. */
export type Sign = [
  x: number,
  y: number,
  z: number,
  nx: number,
  nz: number,
  width: number,
  name: string,
  night: number,
];

/** A shop stands this far from the wall its sign is on, at most. */
const REACH = 25;
/** What lies this far in front of a wall decides whether it looks at a way. */
const STREET = 40;
const CELL = 32;

interface Wall {
  building: Building;
  ax: number;
  az: number;
  /** Unit vector along the wall, and outward from the building. */
  ux: number;
  uz: number;
  nx: number;
  nz: number;
  length: number;
  /** [from, to] along the wall of the signs already there. */
  taken: [number, number][];
}

/** Things by the cells of a grid that the segment from a to b runs through. */
function cells<T>() {
  const map = new Map<string, T[]>();
  const key = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  return {
    add(thing: T, ax: number, az: number, bx: number, bz: number) {
      const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL / 2)) || 1;
      const keys = new Set<string>();
      for (let i = 0; i <= steps; i++) keys.add(key(ax + ((bx - ax) * i) / steps, az + ((bz - az) * i) / steps));
      for (const k of keys) {
        const list = map.get(k);
        if (list) list.push(thing);
        else map.set(k, [thing]);
      }
    },
    near(x: number, z: number, radius: number) {
      const out = new Set<T>();
      for (let ix = Math.floor((x - radius) / CELL); ix <= Math.floor((x + radius) / CELL); ix++)
        for (let iz = Math.floor((z - radius) / CELL); iz <= Math.floor((z + radius) / CELL); iz++)
          for (const thing of map.get(`${ix},${iz}`) ?? []) out.add(thing);
      return out;
    },
  };
}

/** The place on a wall nearest `want` where a sign `width` wide overlaps no other, measured to its middle. */
function room(wall: Wall, want: number, width: number) {
  const half = width / 2;
  const fits = (t: number) =>
    t >= half + 0.2 &&
    t <= wall.length - half - 0.2 &&
    wall.taken.every(([from, to]) => t + half + 0.2 <= from || t - half - 0.2 >= to);
  const tries = [Math.max(half + 0.2, Math.min(wall.length - half - 0.2, want))];
  for (const [from, to] of wall.taken) tries.push(from - half - 0.2, to + half + 0.2);
  return tries.filter(fits).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
}

// Never -0.
const round = (v: number) => Math.round(v * 100) / 100 || 0;

/** `shops` are [x, z, name, night]; `ways` are the lines people walk or drive along, [x, z, ...]. */
export function hang(
  shops: [number, number, string, number][],
  buildings: Building[],
  ways: number[][],
  ground: (x: number, z: number) => number,
): Sign[] {
  const walls = cells<Wall>();
  const houses = cells<Building>();
  for (const building of buildings) {
    const ring = building.rings[0];
    const turn = Math.sign(area(ring));
    let [ax, az] = [ring[ring.length - 2], ring[ring.length - 1]];
    for (let i = 0; i < ring.length; i += 2) {
      const [bx, bz] = [ring[i], ring[i + 1]];
      // The outline as a whole, for the question whether a place is indoors.
      houses.add(building, ax, az, bx, bz);
      const length = Math.hypot(bx - ax, bz - az);
      // A part that starts above the ground has no shop front.
      if (length >= 2 && !building.from && building.height >= 2.8) {
        const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
        const wall = { building, ax, az, ux, uz, nx: uz * turn, nz: -ux * turn, length, taken: [] };
        walls.add(wall, ax, az, bx, bz);
      }
      [ax, az] = [bx, bz];
    }
  }
  const streets = cells<[number, number, number, number]>();
  for (const line of ways)
    for (let i = 2; i < line.length; i += 2)
      streets.add([line[i - 2], line[i - 1], line[i], line[i + 1]], line[i - 2], line[i - 1], line[i], line[i + 1]);

  /** How far the nearest way is that lies on the outer side of a place on a wall. */
  const front = (x: number, z: number, nx: number, nz: number) => {
    let best = STREET;
    for (const [ax, az, bx, bz] of streets.near(x, z, STREET)) {
      const [vx, vz] = [bx - ax, bz - az];
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
      const [dx, dz] = [ax + vx * t - x, az + vz * t - z];
      const d = Math.hypot(dx, dz);
      if (d < best && dx * nx + dz * nz > d / 2) best = d;
    }
    return best;
  };

  const signs: Sign[] = [];
  for (const [x, z, name, night] of shops) {
    const near: [score: number, wall: Wall, along: number][] = [];
    for (const wall of walls.near(x, z, REACH)) {
      const { ax, az, ux, uz, nx, nz, length } = wall;
      const along = Math.max(0, Math.min(length, (x - ax) * ux + (z - az) * uz));
      const [px, pz] = [ax + ux * along, az + uz * along];
      const d = Math.hypot(x - px, z - pz);
      if (d > REACH) continue;
      // A wall that looks at no way counts as 40 m farther.
      const way = front(px, pz, nx, nz);
      near.push([d + (way < STREET ? way / 5 : STREET), wall, along]);
    }
    near.sort((a, b) => a[0] - b[0]);
    for (const [, wall, along] of near) {
      const { building, ax, az, ux, uz, nx, nz, length } = wall;
      const width = Math.min(length - 0.4, Math.max(1.6, Math.min(5.6, 0.35 * name.length + 0.8)));
      if (width < 1.2) continue;
      const t = room(wall, along, width);
      if (t === undefined) continue;
      const [px, pz] = [ax + ux * t, az + uz * t];
      // Not on a wall that another house stands against.
      const [ox, oz] = [px + nx, pz + nz];
      if ([...houses.near(ox, oz, 2)].some((b) => b !== building && !b.from && contains(b.rings, ox, oz))) continue;
      wall.taken.push([t - width / 2, t + width / 2]);
      const above = Math.min(Math.max(building.base, ground(px, pz)) + 3, building.base + building.height - 0.45);
      signs.push([round(px), round(above), round(pz), round(nx), round(nz), round(width), name, night]);
      break;
    }
  }
  return signs;
}
