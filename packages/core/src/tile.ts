/** How the city is cut into pieces. Written by pipeline/city, read by the client and the game server. */
import { z } from 'zod';

/** Side of a level 0 tile in metres; every level is twice as big. */
export const TILE = 256;
/** 0 = full detail near the player, 4 = 4 km blocks seen far away. */
export const LEVELS = 5;
export const LAYERS = ['terrain', 'roads', 'buildings', 'props', 'trees', 'water', 'underground'] as const;
export type Layer = (typeof LAYERS)[number];

export interface TileId {
  level: number;
  ix: number;
  iz: number;
}

export const tileAt = (x: number, z: number, level = 0): TileId => {
  const size = TILE * 2 ** level;
  return { level, ix: Math.floor(x / size), iz: Math.floor(z / size) };
};
/** North-west corner and side of a tile in metres. Vertices inside a tile file are relative to this corner. */
export const tileBounds = (t: TileId) => {
  const size = TILE * 2 ** t.level;
  return { x: t.ix * size, z: t.iz * size, size };
};
export const tileKey = (t: TileId) => `${t.level}/${t.ix}_${t.iz}`;
export function parseTileKey(key: string): TileId {
  const m = /^([0-4])\/(-?\d+)_(-?\d+)$/.exec(key);
  if (!m) throw new Error(`bad tile key: ${key}`);
  return { level: +m[1], ix: +m[2], iz: +m[3] };
}
export const parentTile = (t: TileId): TileId => ({ level: t.level + 1, ix: t.ix >> 1, iz: t.iz >> 1 });

/** Drawn geometry: GLB, meshopt compressed, KTX2 textures, one file per layer and tile. */
export const drawPath = (layer: Layer, t: TileId, version: string) => `city/${version}/${layer}/${tileKey(t)}.glb`;
/** What physics and rules need, level 0 only. */
export const logicPath = (t: TileId, version: string) => `city/${version}/logic/${t.ix}_${t.iz}.json`;

const flat = z.array(z.number());
/**
 * x and z are metres relative to the tile corner; heights are world y, the same zero as `heights`.
 * A building stands whole in one tile only, the one that holds the middle of its outline, so its points may lie outside
 * 0..256 (by 222 m at most in today's city): whoever looks for what stands at a place holds the tiles around it too. Its id
 * is, as far as OpenStreetMap allows, the same in every version of the city: things that players own are found again by it.
 * A road is cut where it enters another tile: each piece stands in one tile, and the two pieces share a made-up node that
 * begins with `c`.
 */
export const tileLogic = z
  .object({
    /** Closed outlines [x, z, x, z, ...] without the repeated last point. id: `w<way>` or `r<relation>` of OSM. */
    buildings: z.array(z.object({ id: z.string(), outline: flat, height: z.number(), base: z.number() })),
    /** Tree trunks and poles: x, z, radius triples, each in the one tile that holds its centre. */
    posts: flat,
    /** Centre lines, each from one junction, dead end, traffic light or tile border to the next. */
    roads: z.array(
      z.object({
        /** `<OSM way>:<first node>:<last node>` */
        id: z.string(),
        /** OSM ids of both ends, `c...` at a tile border; roads that share one are joined there. */
        nodes: z.tuple([z.string(), z.string()]),
        /** Runs from the first node to the last: that direction is "forward". */
        line: flat,
        /** Height of every point of `line`, metres: bridges and tunnels leave the ground here. */
        y: flat,
        width: z.number(),
        /** Forward, backward. A one-way road has 0 in the other direction. */
        lanes: z.tuple([z.number().int(), z.number().int()]),
        kind: z.string(),
        /** Limit, km/h. */
        speed: z.number(),
        /** The street's name in the 2026 alphabet; missing where the map has none, and in older cities. */
        name: z.string().optional(),
      }),
    ),
    /**
     * From this road, at this node, into that road: forbidden, or the only way. Stands in every tile where one of the node's
     * roads stands; the roads named may be found in a neighbouring tile. Rules that lead over a whole road are not kept.
     */
    turns: z.array(z.tuple([z.string(), z.string(), z.string(), z.enum(['no', 'only'])])),
    /** Nodes with traffic lights, in the same tiles as the rules above. */
    signals: z.array(z.string()),
    /**
     * Painted crossings, each in the one tile that holds its middle: x, z, the direction of the road under it (length 1; one
     * walks across it), and the width of that road. Missing in cities built before this field.
     */
    zebras: z.array(z.tuple([z.number(), z.number(), z.number(), z.number(), z.number()])).optional(),
    /**
     * Outlines of the ponds, canals and pools drawn in this tile, like a building's, cut at the tile's edges and coarse
     * (0.5 m); an island counts as water. Missing where there is none, and in older cities.
     */
    water: z.array(flat).optional(),
    /**
     * The mahallas' yard walls, gates and fences: open lines [x, z, x, z, ...] that stand on the ground, `height` metres
     * high; `kind` 1 is a fence, 2 a closed gate (who walks passes it, a car does not), without it a wall. Each in the
     * one tile that holds its middle. Missing in older cities, and gates are not marked before city -20.
     */
    walls: z.array(z.object({ line: flat, height: z.number(), kind: z.number().int().optional() })).optional(),
    /** Ground heights on a 17 x 17 grid, row by row from the north-west corner. */
    heights: z.array(z.number()).length(289),
  })
  .refine(
    (t) => t.roads.every((r) => r.line.length === r.y.length * 2 && r.y.length >= 2),
    'every road point needs a height',
  );
export type TileLogic = z.infer<typeof tileLogic>;

const about = {
  version: z.string().regex(/^[a-z0-9-]{3,40}$/),
  created: z.iso.datetime(),
  sources: z.array(z.object({ name: z.string(), date: z.string(), url: z.url().optional() })),
  /** Where a drive starts, known before any street of the city is. */
  start: z.object({ x: z.number(), z: z.number(), yaw: z.number() }).optional(),
};
/** Every tile listed by name: 4 MB for the whole city. Read for one version more, then dropped. */
const listed = z.object({
  format: z.literal(1),
  ...about,
  /** For every layer: tile key -> [bytes, triangles, lowest y, highest y]. */
  layers: z.partialRecord(
    z.enum(LAYERS),
    z.record(z.string(), z.tuple([z.number(), z.number(), z.number(), z.number()])),
  ),
  logic: z.array(z.string()),
});
const cells = z.number().int().min(1).max(1024);
/** Only the shape of `index.bin` (see `packIndex`), which says which tiles there are. */
const indexed = z.object({
  format: z.literal(2),
  ...about,
  /** The level 0 tiles the city spans: westmost ix, northmost iz, how many to the east, how many to the south. */
  grid: z.tuple([z.number().int(), z.number().int(), cells, cells]),
  /** For each layer the city has, how many levels of it. */
  layers: z.partialRecord(z.enum(LAYERS), z.number().int().min(1).max(LEVELS)),
});
/** `city/manifest.json`. It changes with every build, so it is never cached. Read it through `cityIndex`. */
export const cityManifest = z.discriminatedUnion('format', [listed, indexed]);
export type CityManifest = z.infer<typeof cityManifest>;

/** Beside the tiles of its version, so it may be cached for ever. */
export const indexPath = (version: string) => `city/${version}/index.bin`;

/** Which tiles a city has. */
export interface CityIndex {
  version: string;
  start?: CityManifest['start'];
  /** Whether there is this drawn file. */
  has(layer: Layer, t: TileId): boolean;
  /** About how many triangles it holds, of trees and props how many places: for the memory budget. 0 without a file. */
  triangles(layer: Layer, t: TileId): number;
  /** Whether there is a logic file for this level 0 tile. */
  logic(t: TileId): boolean;
  /** Every level 0 tile that has one. */
  logicTiles(): TileId[];
}

type Grid = [ix: number, iz: number, width: number, height: number];

/** The tiles of one level that the level 0 grid touches. */
function block([ix, iz, width, height]: Grid, level: number) {
  const size = 2 ** level;
  const [x, z] = [Math.floor(ix / size), Math.floor(iz / size)];
  return { x, z, w: Math.floor((ix + width - 1) / size) - x + 1, h: Math.floor((iz + height - 1) / size) - z + 1 };
}

/**
 * `index.bin` holds one byte for every place a tile can be: block after block, the layers in the order of `LAYERS`, each
 * from level 0 up, each block row by row from the north-west. 0 is no file, otherwise the file holds about
 * 2^((byte - 1) / 4) triangles.
 */
function blocks(grid: Grid, levels: Partial<Record<Layer, number>>) {
  const at = new Map<string, ReturnType<typeof block> & { offset: number }>();
  let length = 0;
  for (const layer of LAYERS)
    for (let level = 0; level < (levels[layer] ?? 0); level++) {
      const one = block(grid, level);
      at.set(`${layer} ${level}`, { ...one, offset: length });
      length += one.w * one.h;
    }
  const byte = (layer: Layer, t: TileId) => {
    const one = at.get(`${layer} ${t.level}`);
    if (!one) return -1;
    const [i, j] = [t.ix - one.x, t.iz - one.z];
    return i >= 0 && i < one.w && j >= 0 && j < one.h ? one.offset + j * one.w + i : -1;
  };
  return { length, byte };
}

/** For pipeline/city: the grid, levels and bytes of an index from the triangles of every tile, by layer and tile key. */
export function packIndex(counts: Partial<Record<Layer, Record<string, number>>>) {
  const levels: Partial<Record<Layer, number>> = {};
  let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const layer of LAYERS)
    for (const key of Object.keys(counts[layer] ?? {})) {
      const t = parseTileKey(key);
      const size = 2 ** t.level;
      [west, north] = [Math.min(west, t.ix * size), Math.min(north, t.iz * size)];
      [east, south] = [Math.max(east, (t.ix + 1) * size), Math.max(south, (t.iz + 1) * size)];
      levels[layer] = Math.max(levels[layer] ?? 0, t.level + 1);
    }
  const grid: Grid = [west, north, east - west, south - north];
  const { length, byte } = blocks(grid, levels);
  const bytes = new Uint8Array(length);
  for (const layer of LAYERS)
    for (const [key, triangles] of Object.entries(counts[layer] ?? {}))
      bytes[byte(layer, parseTileKey(key))] = Math.min(255, 1 + Math.round(4 * Math.log2(Math.max(1, triangles))));
  return { grid, layers: levels, bytes };
}

/**
 * The tiles of a city, from its manifest and, for format 2, the bytes of its `index.bin`. Throws when those do not fit
 * the manifest: a download that broke off must not become a city with holes.
 */
export function cityIndex(manifest: CityManifest, bytes?: Uint8Array): CityIndex {
  const { version, start } = manifest;
  if (manifest.format === 1) {
    const logic = new Set(manifest.logic);
    return {
      version,
      start,
      has: (layer, t) => !!manifest.layers[layer]?.[tileKey(t)],
      triangles: (layer, t) => manifest.layers[layer]?.[tileKey(t)]?.[1] ?? 0,
      logic: (t) => logic.has(tileKey(t)),
      logicTiles: () => manifest.logic.map(parseTileKey),
    };
  }
  const { length, byte } = blocks(manifest.grid, manifest.layers);
  if (bytes?.length !== length) throw new Error(`city index ${version}: ${bytes?.length ?? 0} bytes, not ${length}`);
  const code = (layer: Layer, t: TileId) => bytes[byte(layer, t)] ?? 0;
  return {
    version,
    start,
    has: (layer, t) => code(layer, t) > 0,
    triangles: (layer, t) => (code(layer, t) ? Math.round(2 ** ((code(layer, t) - 1) / 4)) : 0),
    // Every tile with ground has a logic file.
    logic: (t) => code('terrain', t) > 0,
    logicTiles: () => {
      const [ix, iz, width, height] = manifest.grid;
      const all = Array.from({ length: width * height }, (_, i) => ({
        level: 0,
        ix: ix + (i % width),
        iz: iz + Math.floor(i / width),
      }));
      return all.filter((t) => code('terrain', t) > 0);
    },
  };
}
