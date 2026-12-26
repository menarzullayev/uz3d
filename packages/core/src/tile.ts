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
/** Metres relative to the tile corner. */
export const tileLogic = z
  .object({
    /** Closed building outlines [x, z, x, z, ...] with the OSM id, so that a building can be bought or replaced. */
    buildings: z.array(z.object({ id: z.string(), outline: flat, height: z.number(), base: z.number() })),
    /** Tree trunks and poles: x, z, radius triples. */
    posts: flat,
    /** Road centre lines; `node` ids join pieces across tiles. */
    roads: z.array(
      z.object({
        id: z.string(),
        nodes: z.tuple([z.string(), z.string()]),
        line: flat,
        /** Height of every point of `line`, metres: bridges and tunnels leave the ground here. */
        y: flat,
        width: z.number(),
        lanes: z.tuple([z.number().int(), z.number().int()]),
        kind: z.string(),
        speed: z.number(),
      }),
    ),
    /** Turning rules: from this road, at this node, into that road is forbidden, or is the only way. */
    turns: z.array(z.tuple([z.string(), z.string(), z.string(), z.enum(['no', 'only'])])),
    /** Nodes with traffic lights. */
    signals: z.array(z.string()),
    /** Ground heights on a 17 x 17 grid, row by row from the north-west corner. */
    heights: z.array(z.number()).length(289),
  })
  .refine(
    (t) => t.roads.every((r) => r.line.length === r.y.length * 2 && r.y.length >= 2),
    'every road point needs a height',
  );
export type TileLogic = z.infer<typeof tileLogic>;

export const cityManifest = z.object({
  format: z.literal(1),
  version: z.string().regex(/^[a-z0-9-]{3,40}$/),
  created: z.iso.datetime(),
  sources: z.array(z.object({ name: z.string(), date: z.string(), url: z.url().optional() })),
  /** For every layer: tile key -> [bytes, triangles, lowest y, highest y]. */
  layers: z.partialRecord(
    z.enum(LAYERS),
    z.record(z.string(), z.tuple([z.number(), z.number(), z.number(), z.number()])),
  ),
  logic: z.array(z.string()),
});
export type CityManifest = z.infer<typeof cityManifest>;
