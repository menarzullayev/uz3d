/**
 * Cuts the city into the tiles of packages/core/src/tile.ts.
 *   pnpm --filter @uz3d/pipeline-city tiles
 * Reads terrain.*, buildings.ndjson and roads.json of <assets>/build/city, writes <assets>/city/<version>/ (drawn GLB
 * files of five levels, logic JSON of level 0), <assets>/city/manifest.json and <assets>/build/city/tiles.stats.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {
  cityManifest,
  drawPath,
  type Layer,
  LEVELS,
  logicPath,
  parseTileKey,
  TILE,
  type TileId,
  type TileLogic,
  tileAt,
  tileBounds,
  tileKey,
  tileLogic,
} from '@uz3d/core';
import { assets, project } from './env.ts';
import { glb } from './glb.ts';
import type { Graph } from './graph.ts';
import { type Grid, loadGrid, sample, tileHeights } from './grid.ts';
import type { Road } from './lift.ts';
import type { Building } from './merge.ts';
import { addBuilding, Mesh, meshHeight, PATH, type Point, ROAD, sides, terrainMesh } from './mesh.ts';
import { area, centroid } from './shapes.ts';
import type { Source } from './sources.ts';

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

/** The roads of one level as meshes by tile and layer. */
export function roadMeshes(grid: Grid, roads: Road[], level: number) {
  const meshes = new Map<string, Mesh>();
  for (const road of roads) {
    if (!showsRoad(level, road.kind, road.drive)) continue;
    const layer: Layer = road.tunnel ? 'underground' : 'roads';
    // Kept as high above the ground of this level as it is above the real ground; paths just under the streets.
    const points = road.y.map((y, i): Point => {
      const [x, z] = [road.line[i * 2], road.line[i * 2 + 1]];
      return [x, y - sample(grid, x, z) + meshHeight(grid, level, x, z) + (road.drive ? 0.2 : 0.12), z];
    });
    let edge = sides(points, road.width);
    // On a cross slope each edge follows its own ground, or the hill would cover half the road.
    if (!road.bridge && !road.tunnel)
      edge = edge.map(
        (pair, i) =>
          pair.map(([x, , z]): Point => {
            const [cx, cy, cz] = points[i];
            return [x, cy + meshHeight(grid, level, x, z) - meshHeight(grid, level, cx, cz), z];
          }) as [Point, Point],
      );
    for (let k = 0; k + 1 < points.length; k++) {
      const t = tileAt((points[k][0] + points[k + 1][0]) / 2, (points[k][2] + points[k + 1][2]) / 2, level);
      const name = `${layer} ${tileKey(t)}`;
      let mesh = meshes.get(name);
      if (!mesh) meshes.set(name, (mesh = new Mesh()));
      const { x, z } = tileBounds(t);
      const corners = [edge[k][0], edge[k + 1][0], edge[k + 1][1], edge[k][1]].map(
        (p): Point => [p[0] - x, p[1], p[2] - z],
      );
      // Two triangles turned up one by one: at a sharp bend the four corners can cross.
      const color = road.drive ? ROAD : PATH;
      mesh.face([corners[0], corners[1], corners[2]], [0, 1, 0], color);
      mesh.face([corners[0], corners[2], corners[3]], [0, 1, 0], color);
    }
  }
  return meshes;
}

/** Logic of the level 0 tiles: what physics and rules need. */
export function logicTiles(roads: Road[], buildings: Building[], rules: Pick<Graph, 'turns' | 'signals'>) {
  type Tile = Pick<TileLogic, 'buildings' | 'roads' | 'turns' | 'signals'>;
  const tiles = new Map<string, Tile>();
  const of = (key: string) => {
    let t = tiles.get(key);
    if (!t) tiles.set(key, (t = { buildings: [], roads: [], turns: [], signals: [] }));
    return t;
  };
  for (const b of buildings) {
    // One that starts above a car's roof can be driven under.
    if (b.from >= 3) continue;
    const t = tileAt(...centroid(b.rings[0]));
    const { x, z } = tileBounds(t);
    of(tileKey(t)).buildings.push({
      id: b.id,
      outline: b.rings[0].map((v, i) => round(v - (i % 2 ? z : x))),
      height: b.height,
      base: b.base,
    });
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

/** Every tile of a level over the grid. */
function* tilesOver(g: Grid, level: number): Generator<TileId> {
  const size = TILE * 2 ** level;
  for (let iz = Math.floor(g.z0 / size); iz * size < g.z0 + (g.h - 1) * g.step; iz++)
    for (let ix = Math.floor(g.x0 / size); ix * size < g.x0 + (g.w - 1) * g.step; ix++) yield { level, ix, iz };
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
  const graph = JSON.parse(fs.readFileSync(path.join(build, 'roads.json'), 'utf8')) as Graph & { roads: Road[] };
  const { roads } = graph;

  const list: Source[] = JSON.parse(fs.readFileSync(path.join(project, 'sources.json'), 'utf8'));
  const day = list
    .find((s) => s.name === 'osm-city')
    ?.date.replaceAll('-', '')
    .slice(2);
  // The number at the end changes when the format of the files does; new data brings a new date.
  const version = `tas-${day}-2`;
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
  for (let level = 0; level < LEVELS; level++) {
    const byTile = new Map<string, Building[]>();
    for (const b of buildings) {
      const size = Math.abs(area(b.rings[0]));
      if (!shown(level, size, b.height)) continue;
      const key = tileKey(tileAt(...centroid(b.rings[0]), level));
      const bucket = byTile.get(key);
      if (bucket) bucket.push(b);
      else byTile.set(key, [b]);
    }
    const streets = roadMeshes(grid, roads, level);
    for (const t of tilesOver(grid, level)) {
      const key = tileKey(t);
      const meshes: [Layer, Mesh | undefined][] = [
        ['terrain', terrainMesh(grid, t)],
        ['roads', streets.get(`roads ${key}`)],
        ['underground', streets.get(`underground ${key}`)],
      ];
      const own = byTile.get(key);
      if (own) {
        const mesh = new Mesh(level < 2);
        const { x, z } = tileBounds(t);
        for (const b of own) {
          const [cx, cz] = centroid(b.rings[0]);
          addBuilding(mesh, b, level, x, z, meshHeight(grid, level, cx, cz) - sample(grid, cx, cz));
        }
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

  const logic = logicTiles(roads, buildings, graph);
  const keys: string[] = [];
  for (const t of tilesOver(grid, 0)) {
    const own = logic.get(tileKey(t));
    const tile = tileLogic.parse({
      buildings: own?.buildings ?? [],
      posts: [],
      roads: own?.roads ?? [],
      turns: own?.turns ?? [],
      signals: own?.signals ?? [],
      heights: tileHeights(grid, t).map(round),
    });
    write(logicPath(t, aside), JSON.stringify(tile));
    keys.push(tileKey(t));
  }

  const manifest = cityManifest.parse({
    format: 1,
    version,
    created: new Date().toISOString(),
    sources: list.map(({ name, date, url }) => ({ name, date, url })),
    layers,
    logic: keys,
  });
  // Only what this script wrote before under the same name.
  fs.rmSync(path.join(city, version), { recursive: true, force: true });
  fs.renameSync(path.join(city, aside), path.join(city, version));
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
