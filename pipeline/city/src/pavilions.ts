/**
 * A pavilion over every metro entrance that has no model of its own: team art's `prop-metro`, open on its +z side,
 * which looks at the street. Written to `metro.json` of a city version; the client draws them, the logic tiles make
 * them solid.
 */
import type { Road } from './lift.ts';
import type { Building } from './merge.ts';
import { contains } from './shapes.ts';

/** Where a pavilion stands and which way its open side looks, on the map. */
export type Pavilion = [x: number, y: number, z: number, nx: number, nz: number];

/** Half the width and half the depth of the roof, metres. */
const [WIDE, DEEP] = [2.8, 3.6];
/** An entrance is moved back from a carriageway by this much at most, metres. */
const BACK = 6;

/** `entrances` are [x, z, ...]; `own` are places that bring their own model, [x, z, radius]. */
export function pavilions(
  entrances: number[],
  own: [number, number, number][],
  roads: Road[],
  buildings: Building[],
  ground: (x: number, z: number) => number,
): Pavilion[] {
  const streets = roads.filter((r) => r.drive && !r.tunnel && !r.bridge);
  /** Every carriageway near a place: how far its middle line is, the way to it, and half its width. */
  const around = (x: number, z: number) => {
    const out: { d: number; nx: number; nz: number; half: number }[] = [];
    for (const { line, width } of streets)
      for (let i = 2; i < line.length; i += 2) {
        const [ax, az, bx, bz] = [line[i - 2], line[i - 1], line[i], line[i + 1]];
        if (Math.min(ax, bx) > x + 60 || Math.max(ax, bx) < x - 60) continue;
        if (Math.min(az, bz) > z + 60 || Math.max(az, bz) < z - 60) continue;
        const [vx, vz] = [bx - ax, bz - az];
        const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
        const [dx, dz] = [ax + vx * t - x, az + vz * t - z];
        const d = Math.hypot(dx, dz);
        out.push({ d, nx: d ? dx / d : 0, nz: d ? dz / d : 1, half: width / 2 });
      }
    return out.sort((a, b) => a.d - a.half - (b.d - b.half));
  };
  // Once for all: the city has a few hundred thousand buildings.
  const boxes = buildings.map((building) => {
    const [ring] = building.rings;
    let [west, east, north, south] = [ring[0], ring[0], ring[1], ring[1]];
    for (let i = 2; i < ring.length; i += 2) {
      [west, east] = [Math.min(west, ring[i]), Math.max(east, ring[i])];
      [north, south] = [Math.min(north, ring[i + 1]), Math.max(south, ring[i + 1])];
    }
    return { building, west, east, north, south };
  });
  const near = (x: number, z: number) =>
    boxes.filter((b) => b.west < x + 8 && b.east > x - 8 && b.north < z + 8 && b.south > z - 8).map((b) => b.building);

  const out: Pavilion[] = [];
  for (let i = 0; i < entrances.length; i += 2) {
    let [x, z] = [entrances[i], entrances[i + 1]];
    if (own.some(([ox, oz, r]) => Math.hypot(x - ox, z - oz) < r + DEEP)) continue;
    const [first] = around(x, z);
    const [nx, nz] = first ? [first.nx, first.nz] : [0, 1];
    if (first) {
      const short = first.half + DEEP + 0.2 - first.d;
      if (short > BACK) continue;
      if (short > 0) [x, z] = [x - nx * short, z - nz * short];
      // Another carriageway behind or beside it: a junction leaves no room.
      if (around(x, z).some((s) => s.d < s.half + WIDE - 0.1)) continue;
    }
    if (out.some((p) => Math.hypot(x - p[0], z - p[2]) < 2 * DEEP)) continue;
    const corners = [-1, 1].flatMap((side) =>
      [-1, 1].map((end) => [x + side * nz * WIDE + end * nx * DEEP, z - side * nx * WIDE + end * nz * DEEP]),
    );
    if (near(x, z).some((b) => [[x, z], ...corners].some(([px, pz]) => contains(b.rings, px, pz)))) continue;
    const round = (v: number) => Math.round(v * 100) / 100 || 0;
    out.push([round(x), round(ground(x, z)), round(z), round(nx), round(nz)]);
  }
  return out;
}
