/**
 * Water, green ground, parking, paved squares and mapped trees of the city.
 *   pnpm --filter @uz3d/pipeline-city areas
 * Reads the frozen OSM clip, writes <assets>/build/city/areas.json. Needs Docker.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { toWorld } from '@uz3d/core';
import { assets, docker, sourceFile } from './env.ts';
import { sides } from './mesh.ts';
import { mapped, written } from './names.ts';

export type AreaKind = 'water' | 'grass' | 'wood' | 'parking' | 'pitch' | 'paved';
export interface Area {
  kind: AreaKind;
  /** The outline, then the holes; [x, z, ...] in city metres. */
  rings: number[][];
  /** Width of the water course the piece belongs to, metres. */
  width?: number;
}
export interface Areas {
  areas: Area[];
  /** [x, z, ...] of every tree the map has, one by one or along a mapped row. */
  trees: number[];
  /** [x, z, ...] of the metro entrances: nothing is planted there. */
  entrances?: number[];
  /** [x, z, ...] of the street lamps the map has. */
  lamps?: number[];
  /** [x, z, name, open all night: 1 or 0] of the shops and services that have a name. */
  shops?: [number, number, string, number][];
  /** The walls and fences the map has: an open line [x, z, ...] in city metres, how high, and 1 for a fence. */
  barriers?: { line: number[]; height: number; kind?: number }[];
  /** [x, z, ...] of the banks and cash machines, of the choyxonas and of the playgrounds. */
  atms?: number[];
  choyxonas?: number[];
  playgrounds?: number[];
  /** Outer rings of the markets (a market mapped as a point is a ring of one) and of the parks and gardens. */
  markets?: number[][];
  parks?: number[][];
  /** Outer rings of the shopping centres and hotels. */
  centres?: number[][];
}

/** Width of a water course that says nothing about itself, metres. */
const COURSE: Record<string, number> = { river: 25, canal: 10, stream: 4, ditch: 1.5, drain: 1.5 };
/** Metres between the trees of a row. */
const APART = 7;

const kindOf = (t: Record<string, string>): AreaKind | undefined => {
  if (t.natural === 'water' || t.waterway === 'riverbank' || /^(reservoir|basin)$/.test(t.landuse ?? ''))
    return 'water';
  if (t.amenity === 'parking')
    return t.parking === 'underground' || t.parking === 'multi-storey' ? undefined : 'parking';
  if (t.leisure === 'pitch') return 'pitch';
  if (t.natural === 'wood' || t.landuse === 'forest' || t.landuse === 'orchard') return 'wood';
  if (/^(park|garden)$/.test(t.leisure ?? '') || /^(grass|meadow|cemetery)$/.test(t.landuse ?? '')) return 'grass';
  if (/^(grassland|scrub)$/.test(t.natural ?? '')) return 'grass';
  // An underpass or an underground market is not seen.
  if ((t.tunnel && t.tunnel !== 'no') || Number(t.layer) < 0 || t.location === 'underground') return undefined;
  // Squares, walking streets, markets and the ground of shops and offices are stone or asphalt, not earth.
  if (t.place === 'square' || t.amenity === 'marketplace' || /^(commercial|retail)$/.test(t.landuse ?? ''))
    return 'paved';
  if (t['area:highway'] || (t.highway === 'pedestrian' && t.area === 'yes')) return 'paved';
  return undefined;
};

/** What kinds of place hang a sign: every shop, and the services one walks in from the street. */
const SERVICES = /^(restaurant|cafe|fast_food|pharmacy|bank|clinic|dentist)$/;
/** The game is open from 12 years: these hang no sign, and neither do bars and pubs (not among the services). */
const GROWN = /^(alcohol|wine|tobacco|e-cigarette|erotic|lottery|bookmaker|gambling|weapons)$/;

/**
 * The same said by the name alone: many such shops are mapped as any other. "sex" is a workshop and "tabaka" a dish, and
 * "bez alkogolya" sells none.
 */
const GROWN_WORDS =
  /(?<!\p{L})(alkomarket|vino(?!\p{L})|vinovod|vodka|pivo|pivn|beer(?!\p{L})|wine(?!\p{L})|sigaret|tabako|nasvay|vape(?!\p{L})|kal[yi]an|bukmeker|kazino|casino|1xbet|mostbet)/iu;

/** The words on the sign of a shop: a brand as it writes itself, any other name in the 2026 alphabet. */
function signName(tags: Record<string, string>) {
  if (!(tags.shop || SERVICES.test(tags.amenity ?? ''))) return;
  if (/^(bar|pub)$/.test(tags.amenity ?? '') || tags.shop?.split(';').some((kind) => GROWN.test(kind.trim()))) return;
  const asBrand = tags.brand && tags.name && !/\p{Script=Cyrillic}/u.test(tags.name);
  const name = asBrand ? tags.name : mapped(tags);
  if (!name) return;
  const sign = (asBrand ? name : written(name)).trim();
  return GROWN_WORDS.test(sign) ? undefined : sign;
}

const round = (v: number) => Math.round(v * 100) / 100;
/** World coordinates of a ring or line; a ring comes without its repeated last point. */
const flat = (points: [number, number][], closed: boolean) =>
  (closed ? points.slice(0, -1) : points).flatMap(([lon, lat]) => {
    const { x, z } = toWorld(lon, lat);
    return [round(x), round(z)];
  });

const CHOYXONA = /cho[’'ʼ‘`]?y ?x[ao]na|choyhona|chaykhana|chayxana|chaihana|чайхана|чойхона/iu;

/** What people stop at (stands.ts puts team art's models there). */
function stopPlace(type: string, coordinates: ReturnType<typeof JSON.parse>, tags: Record<string, string>, out: Areas) {
  const eats = /^(restaurant|cafe|fast_food)$/.test(tags.amenity ?? '');
  const choyxona = eats && CHOYXONA.test(`${tags.name} ${tags['name:uz']} ${tags['name:ru']}`);
  const atm = /^(atm|bank)$/.test(tags.amenity ?? '');
  const play = tags.leisure === 'playground';
  const market = tags.amenity === 'marketplace';
  const park = /^(park|garden)$/.test(tags.leisure ?? '');
  const centre = tags.shop === 'mall' || tags.tourism === 'hotel';
  if (!(choyxona || atm || play || market || park || centre)) return;
  const ring: [number, number][] =
    type === 'Point' ? [coordinates] : (type === 'Polygon' ? coordinates[0] : coordinates[0][0]).slice(0, -1);
  const at = flat(ring, false);
  const middle = [0, 1].map((odd) => round(at.reduce((sum, v, i) => (i % 2 === odd ? sum + v : sum), 0) / ring.length));
  if (choyxona) (out.choyxonas ??= []).push(...middle);
  if (atm) (out.atms ??= []).push(...middle);
  if (play) (out.playgrounds ??= []).push(...middle);
  if (market) (out.markets ??= []).push(at);
  if (park && type !== 'Point') (out.parks ??= []).push(at);
  if (centre && type !== 'Point') (out.centres ??= []).push(at);
}

/** Adds what one line of `osmium export -f geojsonseq` holds. */
export function read(line: string, out: Areas) {
  const { geometry, properties: tags } = JSON.parse(line);
  const { type, coordinates } = geometry;
  // A closed way comes as a line too: the sign and the places are taken from the node or the outline.
  if (type !== 'LineString') stopPlace(type, coordinates, tags, out);
  const sign = type !== 'LineString' && signName(tags);
  if (sign) {
    const ring: [number, number][] =
      type === 'Point' ? [coordinates] : (type === 'Polygon' ? coordinates[0] : coordinates[0][0]).slice(0, -1);
    const at = flat(ring, false);
    const mean = (odd: number) => round(at.reduce((sum, v, i) => (i % 2 === odd ? sum + v : sum), 0) / ring.length);
    (out.shops ??= []).push([mean(0), mean(1), sign, tags.amenity === 'pharmacy' ? 1 : 0]);
  }
  if (type === 'Point') {
    if (tags.natural === 'tree') out.trees.push(...flat([coordinates], false));
    if (tags.railway === 'subway_entrance') (out.entrances ??= []).push(...flat([coordinates], false));
    if (tags.highway === 'street_lamp') (out.lamps ??= []).push(...flat([coordinates], false));
    return;
  }
  if (type === 'LineString') {
    const p = flat(coordinates, false);
    if (/^(wall|city_wall|fence)$/.test(tags.barrier ?? '')) {
      const fence = tags.barrier === 'fence';
      const height = Math.min(Number.parseFloat(tags.height ?? '') || (fence ? 1.2 : 2.2), 4);
      (out.barriers ??= []).push(fence ? { line: p, height, kind: 1 } : { line: p, height });
      return;
    }
    if (tags.natural === 'tree_row') {
      let next = 0;
      for (let i = 2; i < p.length; i += 2) {
        const [dx, dz] = [p[i] - p[i - 2], p[i + 1] - p[i - 1]];
        const length = Math.hypot(dx, dz);
        for (; next <= length; next += APART)
          out.trees.push(round(p[i - 2] + (dx * next) / length), round(p[i - 1] + (dz * next) / length));
        next -= length;
      }
      return;
    }
    // A course under the ground is not seen.
    if (!(tags.waterway in COURSE) || (tags.tunnel && tags.tunnel !== 'no')) return;
    const width = Number.parseFloat(tags.width ?? '') || COURSE[tags.waterway];
    const points = Array.from({ length: p.length / 2 }, (_, i): [number, number, number] => [
      p[i * 2],
      0,
      p[i * 2 + 1],
    ]);
    const edge = sides(points, Math.min(width, 80));
    // One quad a segment: a whole river as one outline would be slow to cut into the terrain.
    for (let i = 0; i + 1 < edge.length; i++) {
      const ring = [edge[i][0], edge[i + 1][0], edge[i + 1][1], edge[i][1]];
      out.areas.push({ kind: 'water', rings: [ring.flatMap(([x, , z]) => [round(x), round(z)])], width });
    }
    return;
  }
  const kind = kindOf(tags);
  if (!kind) return;
  const polygons = type === 'Polygon' ? [coordinates] : type === 'MultiPolygon' ? coordinates : [];
  for (const rings of polygons) out.areas.push({ kind, rings: rings.map((r: [number, number][]) => flat(r, true)) });
}

async function main() {
  const start = performance.now();
  const stage = (n: number, name: string) =>
    console.log(`Progress: ${n}/2 ${name}, elapsed ${((performance.now() - start) / 1000).toFixed(0)} s`);
  const out = path.join(assets, 'build', 'city');
  const work = path.join(out, 'areas-work');
  fs.mkdirSync(work, { recursive: true });

  stage(1, 'water, green and parking out of the OSM clip');
  const filter = [
    'nwr/natural=water,wood,grassland,scrub,tree,tree_row',
    'wr/landuse=reservoir,basin,grass,meadow,cemetery,forest,orchard',
    'wr/leisure=park,garden,pitch',
    'wr/amenity=parking,marketplace',
    'wr/landuse=commercial,retail',
    'wr/place=square',
    'wr/highway=pedestrian',
    'wr/area:highway',
    'n/railway=subway_entrance',
    'n/highway=street_lamp',
    'nwr/shop',
    'nw/amenity=restaurant,cafe,fast_food,pharmacy,bank,clinic,dentist',
    'w/waterway=riverbank,river,canal,stream,ditch,drain',
    'w/barrier=wall,city_wall,fence',
    'nw/amenity=atm',
    'nwr/leisure=playground',
    'n/amenity=marketplace',
    'wr/tourism=hotel',
  ];
  docker(work, [
    'sh',
    '-c',
    `osmium tags-filter /src/${sourceFile('osm-city')} ${filter.join(' ')} -o /tmp/a.pbf --overwrite && ` +
      'osmium export /tmp/a.pbf -f geojsonseq -x print_record_separator=false -o /out/a.geojsonseq --overwrite',
  ]);

  stage(2, 'reading and writing');
  const result: Areas = { areas: [], trees: [] };
  for await (const line of readline.createInterface({ input: fs.createReadStream(path.join(work, 'a.geojsonseq')) }))
    if (line) read(line, result);
  fs.writeFileSync(path.join(out, 'areas.json'), JSON.stringify(result));
  fs.rmSync(work, { recursive: true, force: true });
  const tally: Record<string, number> = {};
  for (const a of result.areas) tally[a.kind] = (tally[a.kind] ?? 0) + 1;
  console.log({ ...tally, trees: result.trees.length / 2 });
  console.log(`done in ${((performance.now() - start) / 1000).toFixed(0)} s`);
}

if (import.meta.main) await main();
