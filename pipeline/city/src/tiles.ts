/**
 * Cuts the city into the tiles of packages/core/src/tile.ts.
 *   pnpm --filter @uz3d/pipeline-city tiles
 * Reads terrain.*, buildings.ndjson, roads.json and areas.json of <assets>/build/city, writes <assets>/city/<version>/ (drawn GLB
 * files of five levels, logic JSON of level 0, signs.json, metro.json), <assets>/city/manifest.json, <assets>/city/<version>/index.bin
 * and <assets>/build/city/tiles.stats.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  cityManifest,
  drawPath,
  indexPath,
  type Layer,
  LEVELS,
  logicPath,
  packIndex,
  parseTileKey,
  TILE,
  type TileId,
  type TileLogic,
  tileAt,
  tileBounds,
  tileKey,
  tileLogic,
  toWorld,
} from '@uz3d/core';
import type { Areas } from './areas.ts';
import { areaMeshes, ROAD_LIFT } from './drape.ts';
import { assets, project } from './env.ts';
import { glb, pointsGlb } from './glb.ts';
import type { Graph } from './graph.ts';
import { type Grid, loadGrid, sample, tileHeights } from './grid.ts';
import { LAMPS, type Lamp, lamps, segments, way } from './lamps.ts';
import type { Road } from './lift.ts';
import type { Building } from './merge.ts';
import {
  addBuilding,
  addWall,
  type Color,
  columns,
  joined,
  Mesh,
  meshHeight,
  PATH,
  type Point,
  ROAD,
  sides,
  terrainMesh,
} from './mesh.ts';
import { written } from './names.ts';
import { writeOverview } from './overview.ts';
import { type Pavilion, pavilions } from './pavilions.ts';
import { covered, plant, SPECIES, type Tree, treeless } from './plant.ts';
import { area, centroid, contains } from './shapes.ts';
import { hang } from './signs.ts';
import type { Source } from './sources.ts';
import { counterWalls, misplaced, STANDS, solids, stands } from './stands.ts';
import { along, deck, type Face, type Free, junctions, kerbs, pillars, trim, type Zebra, zebra } from './street.ts';
import { streetName } from './streets.ts';
import { atGate, posts, trespass, type Wall, yardWalls } from './walls.ts';
import { waterOutlines } from './water.ts';
import { clearWay, entranceRings, hull, type Ring } from './ways.ts';

/** Which buildings a level still shows: footprint in square metres, height in metres. */
export const shown = (level: number, size: number, height: number) =>
  level === 0 || size >= [0, 30, 80, 300, 2000][level] || height >= [0, 6, 12, 15, 25][level];

const MAIN = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'];
/** Which roads a level still shows. */
export const showsRoad = (level: number, kind: string, drive: boolean) =>
  level === 0 || (drive && (level === 1 || MAIN.slice(0, [0, 0, 5, 4, 3][level]).includes(kind.replace('_link', ''))));

const round = (v: number) => Math.round(v * 100) / 100;

const cut = (edge: string, point: number) => `c${edge.replace(':', '.')}.${point}`;

/**
 * A road as pieces that each lie in one level 0 tile, by the middle of each segment; where one is cut, both sides get
 * the same new node id.
 */
export function pieces(road: Road) {
  const n = road.line.length / 2;
  const key = (k: number) =>
    tileKey(tileAt((road.line[k * 2] + road.line[k * 2 + 2]) / 2, (road.line[k * 2 + 1] + road.line[k * 2 + 3]) / 2));
  const out: { tile: string; nodes: [string, string]; from: number; to: number }[] = [];
  for (let from = 0, k = 1; k < n; k++) {
    if (k < n - 1 && key(k) === key(from)) continue;
    out.push({
      tile: key(from),
      // Made-up nodes hold no colon: it separates the parts of a road's id.
      nodes: [from ? cut(road.id, from) : road.a, k === n - 1 ? road.b : cut(road.id, k)],
      from,
      to: k,
    });
    from = k;
  }
  return out;
}

/** Classes whose lanes are painted, and those that have kerbs. */
const PAINTED = /^(motorway|trunk|primary|secondary|tertiary)(_link)?$/;
const KERBED = /^((motorway|trunk|primary|secondary|tertiary)(_link)?|unclassified|residential|living_street)$/;
/** Old streets keep their irrigation ditches. */
const DITCHED = /^(tertiary|residential|living_street)$/;

/** Whether a place is off every carriageway that runs on or under the ground, and off every bridge lower than `under`. */
export function clear(roads: Road[]) {
  type Segment = [ax: number, az: number, bx: number, bz: number, half: number, ay?: number, by?: number];
  const cells = new Map<string, Segment[]>();
  const cell = (x: number, z: number) => `${Math.floor(x / 64)},${Math.floor(z / 64)}`;
  for (const { bridge, drive, line, y, width } of roads)
    if (drive)
      for (let i = 2; i < line.length; i += 2) {
        const segment: Segment = [line[i - 2], line[i - 1], line[i], line[i + 1], width / 2];
        // Only a bridge has heights to be asked about: everything else is in the way at any height.
        if (bridge) segment.push(y[i / 2 - 1], y[i / 2]);
        // Pieces are at most a few metres long: the cells of its ends and their neighbours cover it.
        for (const key of new Set([cell(line[i - 2], line[i - 1]), cell(line[i], line[i + 1])])) {
          const list = cells.get(key);
          if (list) list.push(segment);
          else cells.set(key, [segment]);
        }
      }
  return (x: number, z: number, under = Number.NEGATIVE_INFINITY) => {
    for (let dx = -64; dx <= 64; dx += 64)
      for (let dz = -64; dz <= 64; dz += 64)
        for (const [ax, az, bx, bz, half, ay, by] of cells.get(cell(x + dx, z + dz)) ?? []) {
          const [vx, vz] = [bx - ax, bz - az];
          const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
          if (ay !== undefined && !(ay + ((by as number) - ay) * t < under)) continue;
          if (Math.hypot(x - ax - vx * t, z - az - vz * t) < half + 0.8) return false;
        }
    return true;
  };
}

/** Two carriageways may run into each other by this much and both keep their kerbs, metres. */
const TOUCH = 0.4;

/**
 * Whether a place on or beside a street, which runs there from one point to the other, lies on the asphalt of another
 * street, `by` metres from its edge or deeper. The other carriageway of an avenue is not asked: the kerbs between the two
 * are its median. `wider` asks only those wider than the street itself.
 */
function onAnother(roads: Road[]) {
  const near = segments(roads.filter((r) => r.drive && !r.bridge && !r.tunnel));
  return (road: Road, [x, , z]: Point, from: Point, to: Point, by: number, wider = false) => {
    const [ux, uz] = [to[0] - from[0], to[2] - from[2]];
    const length = Math.hypot(ux, uz);
    return near(x, z).some(({ road: other, ax, az, bx, bz, px, pz, away }) => {
      if (other === road || away > other.width / 2 - by || (wider && other.width <= road.width)) return false;
      // Beyond its end there is no asphalt of it.
      const { line } = other;
      const end = (i: number) => Math.hypot(px - line[i], pz - line[i + 1]) < 1e-6;
      if (end(0) || end(line.length - 2)) return false;
      const course = ((bx - ax) * ux + (bz - az) * uz) * way(road) * way(other);
      return course >= -0.9 * length * Math.hypot(bx - ax, bz - az);
    });
  };
}

/** Two pieces of a street go on in each other when the way turns by less than 60 degrees there. */
const ONWARD = 0.5;

/**
 * For each street on the ground the point where it goes on beyond its start and beyond its end: the next one of the
 * straightest street that meets it there, one of its own width before others. Both pieces are then cut along the same
 * line, or a wedge of earth would show between them at a bend.
 */
export function onward(roads: Road[]) {
  type End = { road: Road; last: boolean; next: Point; ux: number; uz: number };
  const nodes = new Map<string, End[]>();
  for (const road of roads) {
    const { a, b, line } = road;
    if (!road.drive || road.bridge || road.tunnel || a === b) continue;
    for (const last of [false, true]) {
      const [i, j] = last ? [line.length - 2, line.length - 4] : [0, 2];
      const [dx, dz] = [line[j] - line[i], line[j + 1] - line[i + 1]];
      const length = Math.hypot(dx, dz) || 1;
      const end: End = { road, last, next: [line[j], 0, line[j + 1]], ux: dx / length, uz: dz / length };
      const node = last ? b : a;
      const list = nodes.get(node);
      if (list) list.push(end);
      else nodes.set(node, [end]);
    }
  }
  const out = new Map<Road, { before?: Point; after?: Point }>();
  const goes = ({ road, last }: End, to: Point) =>
    out.set(road, { ...out.get(road), ...(last ? { after: to } : { before: to }) });
  for (const ends of nodes.values()) {
    const pairs = ends.flatMap((p, i) =>
      ends.slice(i + 1).flatMap((q) => {
        const straight = -(p.ux * q.ux + p.uz * q.uz);
        return p.road !== q.road && straight > ONWARD
          ? [{ p, q, score: straight + (p.road.width === q.road.width ? 1 : 0) }]
          : [];
      }),
    );
    const taken = new Set<End>();
    for (const { p, q } of pairs.sort((x, y) => y.score - x.score)) {
      if (taken.has(p) || taken.has(q)) continue;
      taken.add(p).add(q);
      goes(p, q.next);
      goes(q, p.next);
    }
  }
  return out;
}

/**
 * A line without the points that add nothing from far off: those within `flat` metres on the map and `rise` metres in
 * height of the straight run that replaces them. A road seen from level 1 or 2 keeps a fifth to a third of its triangles.
 */
export function straightened(points: Point[], flat: number, rise: number): Point[] {
  const out = points.slice(0, 1);
  const near = (from: number, to: number) => {
    const [a, b] = [points[from], points[to]];
    const [vx, vz] = [b[0] - a[0], b[2] - a[2]];
    const square = vx * vx + vz * vz || 1;
    return points.slice(from + 1, to).every(([x, y, z]) => {
      const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[2]) * vz) / square));
      return Math.hypot(x - a[0] - vx * t, z - a[2] - vz * t) <= flat && Math.abs(y - a[1] - (b[1] - a[1]) * t) <= rise;
    });
  };
  for (let i = 0; i + 1 < points.length; ) {
    let j = i + 1;
    while (j + 1 < points.length && near(i, j + 1)) j++;
    out.push(points[j]);
    i = j;
  }
  return out;
}

/** A road's points on the ground of a level: as high above it as above the real ground, paths just under the streets. */
const laid = (grid: Grid, road: Road, ground: (x: number, z: number) => number): Point[] =>
  road.y.map((y, i) => {
    const [x, z] = [road.line[i * 2], road.line[i * 2 + 1]];
    return [x, y - sample(grid, x, z) + ground(x, z) + (road.drive ? 0.2 : 0.12), z];
  });

/**
 * Where a pillar may stand under a deck of a level. A road of the same bridge lies above `head` by the deck's thickness;
 * a bridge lower than that would have the pillar come up through it.
 */
function beneath(grid: Grid, roads: Road[], ground: (x: number, z: number) => number): Free {
  const open = clear(roads);
  return (x, z, head) => open(x, z, head - ground(x, z) + sample(grid, x, z));
}

/** Where the pillars of the bridges stand, by level 0 tile: nothing drives or walks through them. */
export function piers(grid: Grid, roads: Road[]) {
  const out = new Map<string, { x: number; z: number }[]>();
  const ground = (x: number, z: number) => meshHeight(grid, 0, x, z);
  const free = beneath(grid, roads, ground);
  for (const road of roads) {
    if (!road.bridge || road.tunnel) continue;
    for (const pillar of pillars(laid(grid, road, ground), ground, free)) {
      const key = tileKey(tileAt(pillar.x, pillar.z));
      const list = out.get(key);
      if (list) list.push(pillar);
      else out.set(key, [pillar]);
    }
  }
  return out;
}

/** The roads of one level as meshes by tile and layer. */
export function roadMeshes(grid: Grid, roads: Road[], level: number, zebras: Zebra[] = []) {
  const meshes = new Map<string, Mesh>();
  const ground = (x: number, z: number) => meshHeight(grid, level, x, z);
  /** The mesh of the tile that holds a place, and the corner its coordinates start from. */
  const tile = (layer: Layer, px: number, pz: number) => {
    const t = tileAt(px, pz, level);
    const name = `${layer} ${tileKey(t)}`;
    let mesh = meshes.get(name);
    if (!mesh) {
      meshes.set(name, (mesh = new Mesh(level < 2)));
      if (layer === 'roads') mesh.lift = ROAD_LIFT;
    }
    const { x, z } = tileBounds(t);
    return { mesh, move: ([cx, cy, cz]: Point): Point => [cx - x, cy, cz - z] };
  };
  const put = (layer: Layer, faces: Face[]) => {
    for (const { points, out, color, uv } of faces) {
      const { mesh, move } = tile(layer, (points[0][0] + points[1][0]) / 2, (points[0][2] + points[1][2]) / 2);
      mesh.face(points.map(move), out, color, uv);
    }
  };
  const stops = level === 0 ? junctions(roads) : new Map<string, number>();
  const another = level === 0 ? onAnother(roads) : undefined;
  const beyond = level === 0 ? onward(roads) : undefined;
  // Where a pillar may stand; only bridges ask, so the roads are sorted when the first one does.
  let free: Free | undefined;

  for (const road of roads) {
    if (!showsRoad(level, road.kind, road.drive)) continue;
    const layer: Layer = road.tunnel ? 'underground' : 'roads';
    const all = laid(grid, road, ground);
    // Half the height a street lies above its ground, at most: a run that replaced the points must stay above it.
    const points = level ? straightened(all, 2 ** level / 4, Math.min(0.05 * level, 0.1)) : all;
    const { before, after } = beyond?.get(road) ?? {};
    let edge = sides(points, road.width, before, after);
    // On a cross slope each edge follows its own ground, or the hill would cover half the road.
    if (!road.bridge && !road.tunnel)
      edge = edge.map(
        (pair, i) =>
          pair.map(([x, , z]): Point => {
            const [cx, cy, cz] = points[i];
            return [x, cy + ground(x, z) - ground(cx, cz), z];
          }) as [Point, Point],
      );
    const [forward, backward] = road.lanes ?? [0, 0];
    const code = PAINTED.test(road.kind) ? forward + 16 * backward : 0;
    const across = forward + backward || 1;
    let run = 0;
    for (let k = 0; k + 1 < points.length; k++) {
      const [a, b] = [points[k], points[k + 1]];
      const { mesh, move } = tile(layer, (a[0] + b[0]) / 2, (a[2] + b[2]) / 2);
      const corners = [edge[k][0], edge[k + 1][0], edge[k + 1][1], edge[k][1]].map(move);
      const next = run + Math.hypot(b[0] - a[0], b[2] - a[2]);
      // Across in lanes from the left edge, along in metres.
      const uv: [number, number][] = [
        [0, run],
        [0, next],
        [across, next],
        [across, run],
      ];
      run = next;
      // A slip road lies for a while on the avenue it leaves: there the avenue alone is drawn, not a worn edge on it.
      if (road.drive && !road.bridge && !road.tunnel) {
        // The middle too: between two arms of a wider road there may be none of it.
        const spots = [...edge[k], ...edge[k + 1], along(a, b, 0.5)];
        if (another && spots.every((p) => another(road, p, a, b, 0, true))) continue;
      }
      // Two triangles turned up one by one: at a sharp bend the four corners can cross.
      const color = road.drive ? ROAD : PATH;
      for (const three of [
        [0, 1, 2],
        [0, 2, 3],
      ])
        mesh.face(
          three.map((i) => corners[i]),
          [0, 1, 0],
          color,
          three.map((i) => uv[i]),
          code,
        );
    }
    if (road.tunnel) continue;
    if (road.bridge) {
      if (level <= 1) {
        free ??= beneath(grid, roads, ground);
        put(layer, deck(points, road.width, ground, free));
      }
    } else if (level === 0 && road.drive && KERBED.test(road.kind)) {
      const [start, end] = [stops.get(road.a) ?? 0, stops.get(road.b) ?? 0];
      const line = trim(points, start, end);
      const bare = another && ((from: Point, to: Point) => another(road, along(from, to, 0.5), from, to, TOUCH));
      const ditch = DITCHED.test(road.kind);
      put(layer, kerbs(line, road.width, ground, ditch, bare, start ? undefined : before, end ? undefined : after));
    }
  }
  if (level === 0) for (const crossing of zebras) put('roads', zebra(crossing, ground));
  return meshes;
}

/** Logic of the level 0 tiles: what physics and rules need. */
export function logicTiles(
  roads: Road[],
  buildings: Building[],
  rules: Pick<Graph, 'turns' | 'signals'> & Partial<Pick<Graph, 'zebras'>>,
) {
  type Tile = Pick<TileLogic, 'buildings' | 'roads' | 'turns' | 'signals'> & { zebras: Zebra[] };
  const tiles = new Map<string, Tile>();
  const of = (key: string) => {
    let t = tiles.get(key);
    if (!t) tiles.set(key, (t = { buildings: [], roads: [], turns: [], signals: [], zebras: [] }));
    return t;
  };
  for (const b of buildings) {
    // One that starts above a car's roof can be driven under; a canopy is open, only its posts are solid.
    if (b.from >= 3 || b.kind === 'canopy') continue;
    const t = tileAt(...centroid(b.rings[0]));
    const { x, z } = tileBounds(t);
    of(tileKey(t)).buildings.push({
      id: b.id,
      outline: b.rings[0].map((v, i) => round(v - (i % 2 ? z : x))),
      height: b.height,
      base: b.base,
    });
  }

  for (const [zx, zz, ux, uz, width] of rules.zebras ?? []) {
    const t = tileAt(zx, zz);
    const { x, z } = tileBounds(t);
    of(tileKey(t)).zebras.push([round(zx - x), round(zz - z), round(ux), round(uz), width]);
  }

  // Names of the pieces, as the contract has them.
  const taken = new Set<string>();
  const cuts = roads.map((road) =>
    pieces(road).map((p) => {
      let way = road.id.split(':')[0];
      // A way that runs twice between the same two nodes.
      while (taken.has(`${way}:${p.nodes[0]}:${p.nodes[1]}`)) way += '.2';
      const id = `${way}:${p.nodes[0]}:${p.nodes[1]}`;
      taken.add(id);
      return { ...p, id };
    }),
  );
  // For each road of the graph: the piece a car is on when it reaches a node by it, and the one it leaves the node on.
  // Both ends of a ring are at the node: it is reached by its last piece and left by its first, the other way round if
  // it only runs backward.
  const ends = new Map<string, (via: string) => [arrive: string, leave: string]>();
  roads.forEach((road, i) => {
    const [first, last] = [cuts[i][0].id, cuts[i][cuts[i].length - 1].id];
    const ring: [string, string] = road.lanes[0] ? [last, first] : [first, last];
    ends.set(road.id, (via) => (road.a === road.b ? ring : via === road.a ? [first, first] : [last, last]));
  });
  const rulesAt = new Map<string, TileLogic['turns']>();
  for (const [from, via, to, kind] of rules.turns) {
    const [f, t] = [ends.get(from), ends.get(to)];
    if (!f || !t) continue;
    let list = rulesAt.get(via);
    if (!list) rulesAt.set(via, (list = []));
    list.push([f(via)[0], via, t(via)[1], kind]);
  }
  const lights = new Set(rules.signals);

  const seen = new Map<string, Set<string>>();
  roads.forEach((road, i) => {
    const name = road.name ? streetName(written(road.name)) : undefined;
    for (const p of cuts[i]) {
      const { x, z } = tileBounds(parseTileKey(p.tile));
      const tile = of(p.tile);
      tile.roads.push({
        id: p.id,
        nodes: p.nodes,
        line: road.line.slice(p.from * 2, p.to * 2 + 2).map((v, k) => round(v - (k % 2 ? z : x))),
        y: road.y.slice(p.from, p.to + 1).map(round),
        width: road.width,
        lanes: road.lanes,
        kind: road.kind,
        speed: road.speed,
        ...(name ? { name } : {}),
      });
      // The rules of a node stand in every tile where one of its roads stands.
      let done = seen.get(p.tile);
      if (!done) seen.set(p.tile, (done = new Set()));
      for (const node of p.nodes) {
        if (done.has(node)) continue;
        done.add(node);
        tile.turns.push(...(rulesAt.get(node) ?? []));
        if (lights.has(node)) tile.signals.push(node);
      }
    }
  });
  return tiles;
}

/**
 * A level is built one north-south strip of the city at a time, this wide: the meshes of all of it at once do not fit
 * in memory. Every tile is at most this wide, so each lies in one strip.
 */
const STRIP = TILE * 2 ** (LEVELS - 1);

/** The westmost and eastmost x of [x, z, ...]. */
export function extent(line: number[]): [number, number] {
  let [west, east] = [Infinity, -Infinity];
  for (let i = 0; i < line.length; i += 2) {
    west = Math.min(west, line[i]);
    east = Math.max(east, line[i]);
  }
  return [west, east];
}

/** How far around the start of the game the packed file reaches, metres: the physics is built from it once. */
const START = 1500;
// shortcut: of the trunks only the near ones, as the whole start area would add some 40,000 to the file the first
// picture waits for; further walkers pass through trees until walking reads tiles.
const TRUNKS = 500;

export interface StartArea {
  outlines: number[][];
  trunks: number[];
  streets: { p: number[]; width: number }[];
}

/** Whether the packed file of the start takes this tile. */
const atStart = (t: TileId) => {
  const { x, z, size } = tileBounds(t);
  return Math.hypot(Math.max(x, 0, -x - size), Math.max(z, 0, -z - size)) < START;
};

/**
 * The walls, trunks and streets around the start, in city metres: the client takes this one file instead of over a
 * hundred logic files. Whatever stands in several tiles is taken once.
 */
export function startArea(tiles: Iterable<[TileId, TileLogic]>): StartArea {
  const out: StartArea = { outlines: [], trunks: [], streets: [] };
  const seen = new Set<string>();
  const fresh = (id: string) => !seen.has(id) && !!seen.add(id);
  for (const [t, logic] of tiles) {
    if (!atStart(t)) continue;
    const { x, z } = tileBounds(t);
    const moved = (line: number[]) => line.map((v, i) => round(v + (i % 2 ? z : x)));
    for (const b of logic.buildings) if (fresh(b.id)) out.outlines.push(moved(b.outline));
    for (let i = 0; i < logic.posts.length; i += 3) {
      const [px, pz] = [logic.posts[i] + x, logic.posts[i + 1] + z];
      if (Math.hypot(px, pz) < TRUNKS) out.trunks.push(round(px), round(pz));
    }
    for (const r of logic.roads) if (fresh(r.id)) out.streets.push({ p: moved(r.line), width: r.width });
  }
  return out;
}

/** The straightest wide street near the centre, where a drive starts: `startPlace` of the client, ahead of time. */
export function startPoint(streets: StartArea['streets']) {
  let best: { x: number; z: number; yaw: number } | undefined;
  let top = Number.NEGATIVE_INFINITY;
  for (const { p, width } of streets) {
    const far = Math.hypot(p[0], p[1]);
    if (width < 10 || far > 900) continue;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [dx, dz] = [p[i + 2] - p[i], p[i + 3] - p[i + 1]];
      const length = Math.hypot(dx, dz);
      const score = Math.min(length, 260) - far * 0.12;
      if (length && score > top) {
        top = score;
        const two = (v: number) => Math.round(v * 100) / 100;
        best = { x: two(p[i] + (dx / length) * 6), z: two(p[i + 1] + (dz / length) * 6), yaw: two(Math.atan2(dx, dz)) };
      }
    }
  }
  return best;
}

/** The ground each door with walls of its own takes on the street (`assets/places`): a station entrance. */
export function outlines(places: string): Ring[] {
  return fs.readdirSync(places).flatMap((name) => {
    const { doors } = JSON.parse(fs.readFileSync(path.join(places, name), 'utf8')) as {
      doors: { street: { walls?: { outline: number[] }[] } }[];
    };
    return doors.flatMap(({ street: { walls = [] } }) => {
      const corners = walls.flatMap(({ outline }) =>
        Array.from({ length: outline.length / 2 }, (_, i): Ring[number] => [outline[i * 2], outline[i * 2 + 1]]),
      );
      return corners.length ? [hull(corners)] : [];
    });
  });
}

/** Where each of those doors stands on the street, [x, z, ...]. */
export function doorSteps(places: string): number[] {
  return fs.readdirSync(places).flatMap((name) => {
    const { doors } = JSON.parse(fs.readFileSync(path.join(places, name), 'utf8')) as {
      doors: { street: { x: number; z: number } }[];
    };
    return doors.flatMap(({ street: { x, z } }) => [x, z]);
  });
}

/**
 * OSM buildings that a landmark model stands in for (`place.replaces` in the asset registry): the tiles do not draw
 * them, the logic keeps them, so their walls and names still count.
 */
export function replaced(registry: string): Set<string> {
  const names = fs.existsSync(registry) ? fs.readdirSync(registry) : [];
  return new Set(
    names
      .filter((name) => name.startsWith('lm-') && name.endsWith('.json'))
      .flatMap((name) => JSON.parse(fs.readFileSync(path.join(registry, name), 'utf8')).place?.replaces ?? []),
  );
}

/**
 * Parts that float over a building a landmark stands in for (an upper floor or a roof that OSM maps by itself): they go
 * with it, or they would hang over the model.
 */
export function floating(landmarks: Set<string>, buildings: Building[]): string[] {
  const under = buildings.filter((b) => landmarks.has(b.id.split('.')[0]));
  const outlines = new Set(under.map((b) => b.rings[0].join()));
  return buildings
    .filter((b) => {
      if (!b.from || landmarks.has(b.id.split('.')[0])) return false;
      const [x, z] = centroid(b.rings[0]);
      return outlines.has(b.rings[0].join()) || under.some((u) => contains(u.rings, x, z));
    })
    .map((b) => b.id);
}

/** Whether a landmark stands in for this building: for all of it (`r12`), or for one of its pieces (`r12.1`). */
const standsFor = (landmarks: Set<string>, b: Building) => landmarks.has(b.id) || landmarks.has(b.id.split('.')[0]);

/** Metres from a landmark's edge within which no playground is put. */
const APART = 60;
/** Round each landmark of the registry: its middle on the map, and that far beyond its wider half. */
export function landmarkRounds(registry: string): [number, number, number][] {
  return fs
    .readdirSync(registry)
    .filter((name) => name.startsWith('lm-') && name.endsWith('.json'))
    .flatMap((name): [number, number, number][] => {
      const { place, size } = JSON.parse(fs.readFileSync(path.join(registry, name), 'utf8'));
      if (!place) return [];
      const { x, z } = toWorld(place.lon, place.lat);
      return [[x, z, APART + Math.max(size?.[0] ?? 0, size?.[1] ?? 0) / 2]];
    });
}

/**
 * The ids of `replaced` that no building of the city has: a slip in one of the two lists, and the model would stand
 * inside the house it was to take the place of.
 */
export function unknown(replaced: Set<string>, buildings: { id: string }[]): string[] {
  const known = new Set(buildings.map((b) => b.id.split('.')[0]));
  return [...replaced].filter((id) => !known.has(id));
}

/** Every tile of a level over the grid. */
function* tilesOver(g: Grid, level: number): Generator<TileId> {
  const size = TILE * 2 ** level;
  for (let iz = Math.floor(g.z0 / size); iz * size < g.z0 + (g.h - 1) * g.step; iz++)
    for (let ix = Math.floor(g.x0 / size); ix * size < g.x0 + (g.w - 1) * g.step; ix++) yield { level, ix, iz };
}

/**
 * The walls and gates of the yards of the whole city. They keep off every building, water, parking, stop (transit.json of
 * `city`), pavilion and door; a city where one stands on a way is not written.
 */
export function yards(
  city: string,
  places: string,
  flat: Areas,
  roads: Road[],
  buildings: Building[],
  metro: Pavilion[],
) {
  const walls = yardWalls(roads, buildings, flat.barriers ?? [], keepOf(city, places, flat, buildings, metro));
  const crossing = trespass(walls, roads);
  console.log(`${walls.length} pieces of yard wall, ${crossing} on a way`);
  if (crossing) throw new Error(`${crossing} pieces of yard wall stand on a way`);
  return walls;
}

/** Where nothing of the streets stands: houses, water, parking, what a door has of its own, stops and doors. */
function keepOf(city: string, places: string, flat: Areas, buildings: Building[], metro: Pavilion[]) {
  const { stops } = JSON.parse(fs.readFileSync(path.join(city, 'transit.json'), 'utf8')) as {
    stops: { x: number; z: number }[];
  };
  const spots = (at: number[], r: number) =>
    Array.from({ length: at.length / 2 }, (_, i): [number, number, number] => [at[2 * i], at[2 * i + 1], r]);
  return {
    stops: stops.flatMap((s) => [s.x, s.z]),
    areas: [
      ...buildings.map((b) => b.rings),
      ...flat.areas.filter((a) => a.kind === 'water' || a.kind === 'parking').map((a) => a.rings),
      ...outlines(places).map((ring) => [ring.flat()]),
    ],
    spots: [
      ...stops.map((s): [number, number, number] => [s.x, s.z, 8]),
      ...metro.map(([x, , z]): [number, number, number] => [x, z, 5]),
      ...spots(doorSteps(places), 6),
      ...spots(flat.entrances ?? [], 4),
    ],
  };
}

/** A wall as the logic tile has it, from the tile's corner. `kind` 1 is a fence, 2 a gate: who walks may pass it. */
export function logicWall({ line, height, kind, gate }: Wall, x: number, z: number) {
  const round = (v: number) => Math.round(v * 100) / 100;
  return { line: line.map((v, i) => round(v - (i % 2 ? z : x))), height, kind: gate ? 2 : kind };
}

/** By the level 0 tile that holds the middle of each. */
export function wallTiles(walls: Wall[]) {
  const out = new Map<string, Wall[]>();
  for (const wall of walls) {
    const middle = Math.floor(wall.line.length / 4) * 2;
    const [ax, az, bx, bz] = wall.line.slice(middle - 2, middle + 2);
    const key = tileKey(tileAt((ax + bx) / 2, (az + bz) / 2));
    const list = out.get(key);
    if (list) list.push(wall);
    else out.set(key, [wall]);
  }
  return out;
}

async function main() {
  const start = performance.now();
  const elapsed = () => (performance.now() - start) / 1000;
  const build = path.join(assets, 'build', 'city');
  const grid = loadGrid(build, 'terrain');
  const buildings: Building[] = [];
  for await (const line of readline.createInterface({
    input: fs.createReadStream(path.join(build, 'buildings.ndjson')),
  }))
    if (line) buildings.push(JSON.parse(line));
  const flat = JSON.parse(fs.readFileSync(path.join(build, 'areas.json'), 'utf8')) as Areas;
  const { areas } = flat;
  const graph = JSON.parse(fs.readFileSync(path.join(build, 'roads.json'), 'utf8')) as Graph & { roads: Road[] };
  const { roads } = graph;
  // The map window of the client wants the whole city's main streets at once.
  writeOverview(roads);

  const list: Source[] = JSON.parse(fs.readFileSync(path.join(project, 'sources.json'), 'utf8'));
  const day = list
    .find((s) => s.name === 'osm-city')
    ?.date.replaceAll('-', '')
    .slice(2);
  // The number at the end changes when the format of the files does; new data brings a new date.
  const version = `tas-${day}-24`;
  const city = path.join(assets, 'city');
  // Built aside and swapped in at the end, so that a run that fails leaves the version in use as it was.
  const aside = `${version}.tmp`;
  fs.rmSync(path.join(city, aside), { recursive: true, force: true });
  const write = (file: string, data: Uint8Array | string) => {
    const target = path.join(assets, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  };

  const layers: Partial<Record<Layer, Record<string, [number, number, number, number]>>> = {};
  const total = Array.from({ length: LEVELS }, (_, l) => [...tilesOver(grid, l)].length).reduce((a, b) => a + b);
  let done = 0;
  let last = 0;
  // As they are drawn: no footway runs over a metro entrance. Who walks still has the whole way, in the logic tiles.
  const places = fileURLToPath(new URL('../../../assets/places/', import.meta.url));
  // Every door one walks through is an entrance: no footway and no tree right before it.
  const mapped = flat.entrances ?? [];
  // Team art's plain pavilion over every entrance that no named place covers with its own.
  const named = outlines(places).map((ring): [number, number, number] => {
    const [x, z] = [0, 1].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / ring.length);
    return [x, z, Math.max(...ring.map((p) => Math.hypot(p[0] - x, p[1] - z)))];
  });
  const metro = pavilions(mapped, named, roads, buildings, (x, z) => meshHeight(grid, 0, x, z));
  // A pavilion moved back from its street takes no footway and no tree under its roof either.
  flat.entrances = [...mapped, ...metro.flatMap(([x, , z]) => [x, z]), ...doorSteps(places)];
  const keep = entranceRings(flat.entrances, outlines(places));
  const drawn = roads.flatMap((r) => (r.drive || r.bridge || r.tunnel ? [r] : clearWay(r, keep)));
  const spans = drawn.map((r) => extent(r.line));
  const flatSpans = areas.map((a) => extent(a.rings[0]));
  const landmarks = replaced(fileURLToPath(new URL('../../../assets/registry/', import.meta.url)));
  const lost = unknown(landmarks, buildings);
  if (lost.length) throw new Error(`assets/registry replaces buildings the city does not have: ${lost.join(', ')}`);
  for (const id of floating(landmarks, buildings)) landmarks.add(id);
  console.log(`landmarks stand in for ${landmarks.size} buildings`);
  const yardPieces = yards(city, places, flat, roads, buildings, metro);
  // No tree, lamp or pole stands before a gate.
  const gated = atGate(yardPieces);
  const walls = wallTiles(yardPieces);
  // A canopy is open: people and cars pass under it, between its posts, and the rows of a bazaar go under its roof. No
  // post stands on a carriageway, under a roof that rests on a house, or where a landmark took the canopy's place.
  const canopies = buildings.filter((b) => b.kind === 'canopy');
  const free = clear(roads);
  const feet = new Map(
    canopies.map((b) => [
      b.id,
      b.from || landmarks.has(b.id.split('.')[0]) ? [] : columns(b).filter(([x, z]) => free(x, z)),
    ]),
  );
  const walledIn = buildings.filter((b) => b.kind !== 'canopy');
  const keeping = keepOf(city, places, flat, walledIn, metro);
  const stalls = stands({
    roads,
    buildings: walledIn,
    walls: yardPieces,
    // What is stood against a wall needs the wall drawn: a landmark draws its own.
    faces: buildings.filter((b) => !standsFor(landmarks, b)),
    areas: [...keeping.areas, ...flat.areas.filter((a) => a.kind === 'pitch').map((a) => a.rings)],
    roofs: canopies.map((b) => b.rings),
    spots: [...keeping.spots, ...[...feet.values()].flat().map(([x, z]): [number, number, number] => [x, z, 0.4])],
    stops: keeping.stops,
    atms: flat.atms ?? [],
    choyxonas: flat.choyxonas ?? [],
    playgrounds: flat.playgrounds ?? [],
    markets: flat.markets ?? [],
    parks: flat.parks ?? [],
    green: flat.areas.filter((a) => a.kind === 'grass' || a.kind === 'wood').map((a) => a.rings),
    centres: flat.centres ?? [],
    landmarks: landmarkRounds(fileURLToPath(new URL('../../../assets/registry/', import.meta.url))),
  });
  console.log(STANDS.map(([code], k) => `${code} ${stalls.reduce((n, s) => n + Number(s.kind === k), 0)}`).join(', '));
  const trouble = misplaced(stalls, roads, walledIn);
  console.log(`${trouble.onWay} of them on a way, ${trouble.inBuilding} in a building`);
  if (trouble.onWay || trouble.inBuilding) throw new Error('props stand on a way or in a building');
  // Seen by nobody: what keeps cars and people off the counters of a bazaar.
  const counters = wallTiles(counterWalls(stalls));
  // No tree and no lamp where one of them stands.
  const standing = covered(
    stalls.map((s) => {
      const r = STANDS[s.kind][1];
      return [[s.x - r, s.z - r, s.x + r, s.z - r, s.x + r, s.z + r, s.x - r, s.z + r]];
    }),
    0.5,
  );
  for (let level = 0; level < LEVELS; level++) {
    const byTile = new Map<string, Building[]>();
    for (const b of buildings) {
      const size = Math.abs(area(b.rings[0]));
      // `r5.1` is one part of relation r5: the entry names the relation.
      if (standsFor(landmarks, b) || !shown(level, size, b.height)) continue;
      const key = tileKey(tileAt(...centroid(b.rings[0]), level));
      const bucket = byTile.get(key);
      if (bucket) bucket.push(b);
      else byTile.set(key, [b]);
    }
    for (let west = Math.floor(grid.x0 / STRIP) * STRIP; west < grid.x0 + (grid.w - 1) * grid.step; west += STRIP) {
      // Whatever comes near the strip: a junction just outside it still decides where a kerb inside it stops.
      const near = ([from, to]: [number, number]) => to > west - 200 && from < west + STRIP + 200;
      const streets = roadMeshes(
        grid,
        drawn.filter((_, i) => near(spans[i])),
        level,
        graph.zebras.filter(([x]) => near([x, x])),
      );
      const floor = new Map<string, Color>();
      const flats = areaMeshes(
        grid,
        areas.filter((_, i) => near(flatSpans[i])),
        level,
        floor,
      );
      for (const t of tilesOver(grid, level)) {
        if (tileBounds(t).x < west || tileBounds(t).x >= west + STRIP) continue;
        const key = tileKey(t);
        const meshes: [Layer, Mesh | undefined][] = [
          // The whole ground in one mesh, one draw call: the terrain, the flat areas over it and the roads over those.
          ['terrain', joined([terrainMesh(grid, t, floor), flats.get(key), streets.get(`roads ${key}`)])],
          ['underground', streets.get(`underground ${key}`)],
        ];
        const own = byTile.get(key);
        const fences = level === 0 ? walls.get(key) : undefined;
        if (own || fences) {
          const mesh = new Mesh(level < 2);
          const { x, z } = tileBounds(t);
          for (const b of own ?? []) {
            const [cx, cz] = centroid(b.rings[0]);
            addBuilding(mesh, b, level, x, z, meshHeight(grid, level, cx, cz) - sample(grid, cx, cz), feet.get(b.id));
          }
          for (const wall of fences ?? []) addWall(mesh, wall, x, z, (px, pz) => meshHeight(grid, 0, px, pz));
          meshes.push(['buildings', mesh]);
        }
        for (const [layer, mesh] of meshes) {
          if (!mesh?.triangles) continue;
          const bytes = await glb(mesh);
          write(drawPath(layer, t, aside), bytes);
          let [low, high] = [Infinity, -Infinity];
          for (let i = 1; i < mesh.position.length; i += 3) {
            low = Math.min(low, mesh.position[i]);
            high = Math.max(high, mesh.position[i]);
          }
          const table = (layers[layer] ??= {});
          table[key] = [bytes.length, mesh.triangles, round(low), round(high)];
        }
        done++;
        if (elapsed() - last >= 10) {
          last = elapsed();
          const eta = (elapsed() / done) * (total - done);
          console.log(
            `Progress: ${done}/${total} (${((100 * done) / total).toFixed(1)}%) level ${level}, elapsed ${elapsed().toFixed(0)} s, ETA ${eta.toFixed(0)} s`,
          );
        }
      }
    }
  }

  // Trees: places only, the client draws team art's models there. An index of every house of the city takes most of a
  // gigabyte: each of the two has a block of its own and is let go of at its end.
  const planted = new Map<string, Tree[]>();
  // Map data reaches past the ground; a tree or a lamp out there would float, and widen the list of tiles.
  const ground = new Set([...tilesOver(grid, 0)].map(tileKey));
  {
    const built = covered([...buildings.map((b) => b.rings), ...treeless(areas)], 2);
    console.log(`Progress: planting trees, elapsed ${elapsed().toFixed(0)} s, ETA about 40 s`);
    for (const tree of plant(roads, flat, (x, z) => built(x, z) || standing(x, z), free)) {
      const key = tileKey(tileAt(tree.x, tree.z));
      if (!ground.has(key) || gated(tree.x, tree.z)) continue;
      const list = planted.get(key);
      if (list) list.push(tree);
      else planted.set(key, [tree]);
    }
  }
  console.log(`${[...planted.values()].reduce((sum, list) => sum + list.length, 0)} trees`);

  // Street lamps the same way: places and which way each looks.
  const lit = new Map<string, Lamp[]>();
  {
    const housed = covered(
      buildings.map((b) => b.rings),
      0.3,
    );
    const kept = covered(treeless(areas), 0.3);
    const atDoor = (x: number, z: number) => {
      const steps = flat.entrances!;
      for (let i = 0; i < steps.length; i += 2) if (Math.hypot(steps[i] - x, steps[i + 1] - z) < 5) return true;
      return false;
    };
    const inLot = (x: number, z: number) => free(x, z) && !housed(x, z) && !atDoor(x, z) && !standing(x, z);
    const open = (x: number, z: number) => inLot(x, z) && !kept(x, z);
    const lots = { rings: areas.filter((a) => a.kind === 'parking').map((a) => a.rings), open: inLot };
    const squares = areas.filter((a) => a.kind === 'paved').map((a) => a.rings);
    const park = covered([...areas.filter((a) => a.kind === 'grass').map((a) => a.rings), ...squares], 0);
    for (const lamp of lamps(drawn, flat.lamps ?? [], graph.zebras, open, park, squares, lots)) {
      const key = tileKey(tileAt(lamp.x, lamp.z));
      if (!ground.has(key) || gated(lamp.x, lamp.z)) continue;
      const list = lit.get(key);
      if (list) list.push(lamp);
      else lit.set(key, [lamp]);
    }
  }
  console.log(`${[...lit.values()].reduce((sum, list) => sum + list.length, 0)} lamps`);

  /** A layer of places where the client puts team art's models: one set of points for each. */
  async function points<T extends { x: number; z: number; up?: number }>(
    layer: 'trees' | 'props',
    tiles: Map<string, T[]>,
    names: readonly string[],
    which: (place: T) => number,
    facing?: (place: T) => [number, number],
  ) {
    const from = elapsed();
    let written = 0;
    for (const [key, list] of tiles) {
      if (++written % 500 === 0 || written === tiles.size) {
        const eta = ((elapsed() - from) / written) * (tiles.size - written);
        console.log(
          `Progress: ${layer} ${written}/${tiles.size} tiles, elapsed ${elapsed().toFixed(0)} s, ETA ${eta.toFixed(0)} s`,
        );
      }
      const t = parseTileKey(key);
      const { x, z } = tileBounds(t);
      const sets = names.flatMap((name, i): [string, number[], number[]?][] => {
        const own = list.filter((p) => which(p) === i);
        const places = own.flatMap((p) => [p.x - x, meshHeight(grid, 0, p.x, p.z) + (p.up ?? 0), p.z - z]);
        const turned = facing && own.flatMap((p) => [facing(p)[0], 0, facing(p)[1]]);
        return own.length ? [[name, places, turned]] : [];
      });
      const bytes = await pointsGlb(sets);
      write(drawPath(layer, t, aside), bytes);
      const heights = sets.flatMap(([, places]) => places.filter((_, i) => i % 3 === 1));
      // The second number is how many places, not triangles.
      const table = (layers[layer] ??= {});
      table[key] = [bytes.length, list.length, round(Math.min(...heights)), round(Math.max(...heights))];
    }
  }
  await points('trees', planted, SPECIES, (p) => p.species);
  // The stands go in the same layer as the lamps, under their own names: an older client passes over them.
  for (const stand of stalls) {
    const key = tileKey(tileAt(stand.x, stand.z));
    if (!ground.has(key)) continue;
    const placed = { ...stand, kind: LAMPS.length + stand.kind };
    const list = lit.get(key);
    if (list) list.push(placed);
    else lit.set(key, [placed]);
  }
  // The posts of the yard walls, each at the top of its wall: the client builds them downwards.
  for (const [x, z, nx, nz, up] of posts(yardPieces)) {
    const key = tileKey(tileAt(x, z));
    if (!ground.has(key)) continue;
    const placed = { x, z, nx, nz, up, kind: LAMPS.length + STANDS.length };
    const list = lit.get(key);
    if (list) list.push(placed);
    else lit.set(key, [placed]);
  }
  await points(
    'props',
    lit,
    [...LAMPS, ...STANDS.map(([code]) => code), 'prop-wall-post'],
    (p) => p.kind,
    (p) => [p.nx, p.nz],
  );

  // One file for the whole city, outside the index: a client that does not know it, or an older city, has no signs.
  const signs = hang(
    flat.shops ?? [],
    buildings.filter((b) => !standsFor(landmarks, b) && b.kind !== 'canopy'),
    roads.filter((r) => !r.bridge && !r.tunnel).map((r) => r.line),
    (x, z) => meshHeight(grid, 0, x, z),
  );
  console.log(`${signs.length} signs of ${flat.shops?.length ?? 0} shops and services`);
  write(`city/${aside}/signs.json`, JSON.stringify({ signs }));
  console.log(`${metro.length} metro pavilions at ${mapped.length / 2} entrances`);
  write(`city/${aside}/metro.json`, JSON.stringify({ pavilions: metro }));
  /** By level 0 tile, two round posts a pavilion: nothing drives or walks through it. */
  const solid = new Map<string, [number, number][]>();
  for (const [x, , z, nx, nz] of metro)
    for (const end of [-1.2, 1.2]) {
      const at: [number, number] = [x + nx * end, z + nz * end];
      const key = tileKey(tileAt(...at));
      solid.set(key, [...(solid.get(key) ?? []), at]);
    }

  const logic = logicTiles(roads, buildings, graph);
  const shed = new Map<string, [number, number][]>();
  for (const at of [...feet.values()].flat()) {
    const key = tileKey(tileAt(...at));
    const list = shed.get(key);
    if (list) list.push(at);
    else shed.set(key, [at]);
  }
  const stood = piers(grid, roads);
  // What is solid of the props, each circle in the tile that holds its middle.
  const frames = new Map<string, [number, number, number][]>();
  for (const circle of solids(stalls)) {
    const key = tileKey(tileAt(circle[0], circle[1]));
    const list = frames.get(key);
    if (list) list.push(circle);
    else frames.set(key, [circle]);
  }
  const water = waterOutlines(areas);
  const all: [TileId, TileLogic][] = [];
  for (const t of tilesOver(grid, 0)) {
    const own = logic.get(tileKey(t));
    const { x, z } = tileBounds(t);
    const tile = tileLogic.parse({
      buildings: own?.buildings ?? [],
      // Trunks, lamp posts, bridge pillars, metro pavilions, power poles and playgrounds: nothing drives or walks
      // through them.
      posts: [
        ...(planted.get(tileKey(t)) ?? []).flatMap((p) => [round(p.x - x), round(p.z - z), 0.3]),
        ...(lit.get(tileKey(t)) ?? []).flatMap((p) => [round(p.x - x), round(p.z - z), 0.15]),
        ...(stood.get(tileKey(t)) ?? []).flatMap((p) => [round(p.x - x), round(p.z - z), 0.7]),
        ...(frames.get(tileKey(t)) ?? []).flatMap(([px, pz, r]) => [round(px - x), round(pz - z), r]),
        ...(solid.get(tileKey(t)) ?? []).flatMap(([px, pz]) => [round(px - x), round(pz - z), 2.2]),
        ...(shed.get(tileKey(t)) ?? []).flatMap(([px, pz]) => [round(px - x), round(pz - z), 0.17]),
      ],
      roads: own?.roads ?? [],
      turns: own?.turns ?? [],
      signals: own?.signals ?? [],
      zebras: own?.zebras ?? [],
      water: water.get(tileKey(t)),
      walls:
        walls.has(tileKey(t)) || counters.has(tileKey(t))
          ? [...(walls.get(tileKey(t)) ?? []), ...(counters.get(tileKey(t)) ?? [])].map((wall) => logicWall(wall, x, z))
          : undefined,
      heights: tileHeights(grid, t).map(round),
    });
    write(logicPath(t, aside), JSON.stringify(tile));
    // Only those of the start are kept: the logic of the whole city does not fit in memory.
    if (atStart(t)) all.push([t, tile]);
  }
  const near = startArea(all);
  write(`city/${aside}/start.json`, JSON.stringify(near));
  // Which tiles there are and how heavy: the triangles of each, in steps, instead of a list of names.
  const counts = Object.fromEntries(
    Object.entries(layers).map(([layer, rows]) => [
      layer,
      Object.fromEntries(Object.entries(rows).map(([key, row]) => [key, row[1]])),
    ]),
  );
  const { grid: span, layers: levels, bytes: index } = packIndex(counts);
  write(indexPath(aside), index);

  const manifest = cityManifest.parse({
    format: 2,
    version,
    created: new Date().toISOString(),
    sources: list.map(({ name, date, url }) => ({ name, date, url })),
    start: startPoint(near.streets),
    grid: span,
    layers: levels,
  });
  // Only what this script wrote before under the same name.
  fs.rmSync(path.join(city, version), { recursive: true, force: true });
  // Windows refuses while anything, an antivirus for one, still reads a file in the folder: ask again for a minute.
  for (let tries = 1; ; tries++) {
    try {
      fs.renameSync(path.join(city, aside), path.join(city, version));
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EPERM' || tries === 60) throw e;
      await setTimeout(1000);
    }
  }
  write('city/manifest.json', JSON.stringify(manifest));

  const stats: Record<string, object> = {};
  for (const [layer, table] of Object.entries(layers))
    for (let level = 0; level < LEVELS; level++) {
      const rows = Object.entries(table).flatMap(([key, row]) => (key.startsWith(`${level}/`) ? [row] : []));
      if (!rows.length) continue;
      const sum = (i: number) => rows.reduce((a, r) => a + r[i], 0);
      const most = (i: number) => rows.reduce((a, r) => Math.max(a, r[i]), 0);
      stats[`${layer} ${level}`] = {
        files: rows.length,
        MB: round(sum(0) / 1e6),
        largestKB: round(most(0) / 1e3),
        triangles: sum(1),
        mostTriangles: most(1),
      };
    }
  fs.writeFileSync(path.join(build, 'tiles.stats.json'), `${JSON.stringify({ version, ...stats }, null, 2)}\n`);
  console.table(stats);
  console.log(`version ${version}, done in ${elapsed().toFixed(0)} s`);
}

if (import.meta.main) await main();
