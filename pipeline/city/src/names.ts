/**
 * The streets, squares, metro stations and places people look for, `<assets>/city/places.json`, for the search of the map:
 * each with its Uzbek name in the 2026 alphabet (the one of the app, which makes the other scripts from it), its Russian and
 * English names as they are mapped, and a point to drive to.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { toWorld } from '@uz3d/core';
import { assets, docker, sourceFile } from './env.ts';

/** In this order in the file, so that a search shows the better known first; streets come last, the longest first. */
const KINDS = [
  'metro',
  'square',
  'district',
  'sight',
  'museum',
  'theatre',
  'park',
  'stadium',
  'market',
  'station',
  'university',
  'hospital',
  'worship',
  'mahalla',
  'street',
] as const;
type Kind = (typeof KINDS)[number];

export interface Place {
  name: string;
  ru?: string;
  en?: string;
  kind: Kind;
  x: number;
  z: number;
}
/** One mapped thing with a name: a piece of a street, a station, the outline of a park. */
export interface Found extends Omit<Place, 'x' | 'z'> {
  /** [x, z, ...] */
  points: number[];
}

const MARK = `['‘’ʻʼ\`´]`;
const MARKED = new RegExp(`([og])${MARK}`, 'gi');
const PARTED = new RegExp(`(?<=s)${MARK}(?=h)`, 'gi');
const WORD = new RegExp(`\\p{L}+(?:${MARK}\\p{L}*)*`, 'gu');
const TURNED: Record<string, string> = { o: 'ö', O: 'Ö', g: 'ğ', G: 'Ğ' };

/** The current Uzbek Latin (oʻ gʻ sh ch) written in the 2026 alphabet (ö ğ ş ç). */
export function newLatin(text: string): string {
  return text.replace(WORD, (word) => {
    // Uzbek has no W and no C of its own: such a word is somebody's name.
    if (/w|c(?!h)/i.test(word)) return word;
    return (
      word
        .replace(MARKED, (_, c: string) => TURNED[c])
        .replace(/sh|ch/gi, (pair) => {
          const to = pair[0].toLowerCase() === 's' ? 'ş' : 'ç';
          return pair[0] === pair[0].toLowerCase() ? to : to.toUpperCase();
        })
        // "s" and "h" apart need no mark between them any more; the other marks are the tutuq belgisi.
        .replace(PARTED, '')
        .replace(/(?<=\p{L})['‘’ʻ`´](?=\p{L})/gu, 'ʼ')
    );
  });
}

/** Ways with a name that are no street to look for. */
const NOT_STREETS = /^(footway|path|steps|platform|corridor|cycleway|elevator|proposed|construction)$/;

function kindOf(tags: Record<string, string>, type: string): Kind | undefined {
  if (tags.place === 'square') return 'square';
  if (tags.highway) return type === 'LineString' && !NOT_STREETS.test(tags.highway) ? 'street' : undefined;
  if (tags.station === 'subway') return 'metro';
  if (tags.railway === 'station') return 'station';
  if (/^(district|suburb)$/.test(tags.place)) return 'district';
  if (/^(neighbourhood|quarter|village|hamlet|locality)$/.test(tags.place)) return 'mahalla';
  if (tags.tourism === 'museum') return 'museum';
  if (/^(attraction|zoo|theme_park)$/.test(tags.tourism)) return 'sight';
  if (/^(theatre|cinema)$/.test(tags.amenity)) return 'theatre';
  if (tags.amenity === 'marketplace' || tags.shop === 'mall') return 'market';
  if (tags.amenity === 'university') return 'university';
  if (tags.amenity === 'hospital') return 'hospital';
  if (tags.amenity === 'place_of_worship') return 'worship';
  if (tags.leisure === 'park') return 'park';
  if (tags.leisure === 'stadium') return 'stadium';
}

const cyrillic = (s: string) => /\p{Script=Cyrillic}/u.test(s);

/** One GeoJSON feature of the OSM clip, or nothing when it is not looked for by name. */
export function named(line: string): Found | undefined {
  const { properties: tags, geometry } = JSON.parse(line);
  const { type, coordinates } = geometry;
  const kind = kindOf(tags, type);
  const given = [tags['name:uz'], tags.name].filter(Boolean) as string[];
  // The default name of the city is sometimes the Russian one: the Latin one is the Uzbek.
  const name = given.find((s) => !cyrillic(s)) ?? given[0];
  if (!kind || !name) return;
  const lonLat: [number, number][] =
    type === 'Point'
      ? [coordinates]
      : type === 'LineString'
        ? coordinates
        : type === 'Polygon'
          ? coordinates[0]
          : coordinates.flatMap((polygon: [number, number][][]) => polygon[0]);
  return {
    name: newLatin(name),
    ru: tags['name:ru'] ?? (tags.name && cyrillic(tags.name) ? tags.name : undefined),
    en: tags['name:en'],
    kind,
    points: lonLat.flatMap(([lon, lat]) => {
      const { x, z } = toWorld(lon, lat);
      return [x, z];
    }),
  };
}

/** Pieces of one name that come this close are one place; further apart, the name is used twice. */
const NEAR = 300;

/** One entry for each place: the pieces of a street, and a station mapped as a point and as a building, are put together. */
export function gather(found: Found[]): Place[] {
  const names = new Map<string, Found[]>();
  for (const f of found) {
    const key = `${f.kind} ${f.name.toLowerCase().replaceAll('ʼ', '')}`;
    const list = names.get(key);
    if (list) list.push(f);
    else names.set(key, [f]);
  }
  const out: (Place & { length: number })[] = [];
  for (const pieces of names.values()) {
    const owner = pieces.map((_, i) => i);
    const first = (i: number): number => (owner[i] === i ? i : (owner[i] = first(owner[i])));
    const cells = new Map<string, number>();
    pieces.forEach(({ points }, i) => {
      for (let k = 0; k < points.length; k += 2) {
        const [cx, cz] = [Math.floor(points[k] / NEAR), Math.floor(points[k + 1] / NEAR)];
        for (let dx = -1; dx <= 1; dx++)
          for (let dz = -1; dz <= 1; dz++) {
            const other = cells.get(`${cx + dx} ${cz + dz}`);
            if (other !== undefined) owner[first(other)] = first(i);
          }
        cells.set(`${cx} ${cz}`, i);
      }
    });
    const clusters = new Map<number, Found[]>();
    pieces.forEach((p, i) => {
      const at = first(i);
      const list = clusters.get(at);
      if (list) list.push(p);
      else clusters.set(at, [p]);
    });
    for (const members of clusters.values()) {
      const points = members.flatMap((m) => m.points);
      const middle = [0, 0];
      for (let k = 0; k < points.length; k++) middle[k % 2] += points[k] / (points.length / 2);
      // A point of the thing itself, not its middle, which for a bent street lies among the houses.
      let [best, x, z] = [Number.POSITIVE_INFINITY, 0, 0];
      for (let k = 0; k < points.length; k += 2) {
        const d = Math.hypot(points[k] - middle[0], points[k + 1] - middle[1]);
        if (d < best) [best, x, z] = [d, points[k], points[k + 1]];
      }
      let length = 0;
      for (const { points: p } of members)
        for (let k = 2; k < p.length; k += 2) length += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
      out.push({
        name: members[0].name,
        ru: members.find((m) => m.ru)?.ru,
        en: members.find((m) => m.en)?.en,
        kind: members[0].kind,
        x: Math.round(x),
        z: Math.round(z),
        length,
      });
    }
  }
  return out
    .sort(
      (a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || b.length - a.length || a.name.localeCompare(b.name),
    )
    .map(({ length: _, ...place }) => place);
}

async function main() {
  const start = performance.now();
  const stage = (n: number, name: string) =>
    console.log(`Progress: ${n}/2 ${name}, elapsed ${((performance.now() - start) / 1000).toFixed(0)} s`);
  const work = path.join(assets, 'build', 'city', 'names-work');
  fs.mkdirSync(work, { recursive: true });

  stage(1, 'named things out of the OSM clip');
  const filter = [
    'w/highway',
    'n/place',
    'nwr/place=square',
    'nwr/station=subway',
    'nwr/railway=station',
    'nwr/tourism=museum,attraction,zoo,theme_park',
    'nwr/amenity=theatre,cinema,marketplace,university,hospital,place_of_worship',
    'nwr/leisure=park,stadium',
    'nwr/shop=mall',
  ];
  docker(work, [
    'sh',
    '-c',
    `osmium tags-filter /src/${sourceFile('osm-city')} ${filter.join(' ')} -o /tmp/n.pbf --overwrite && ` +
      'osmium export /tmp/n.pbf -f geojsonseq -x print_record_separator=false -o /out/n.geojsonseq --overwrite',
  ]);

  stage(2, 'reading and writing');
  const found: Found[] = [];
  for await (const line of readline.createInterface({ input: fs.createReadStream(path.join(work, 'n.geojsonseq')) })) {
    const one = line ? named(line) : undefined;
    if (one) found.push(one);
  }
  const places = gather(found);
  const text = JSON.stringify({ places });
  fs.mkdirSync(path.join(assets, 'city'), { recursive: true });
  fs.writeFileSync(path.join(assets, 'city', 'places.json'), text);
  fs.rmSync(work, { recursive: true, force: true });
  const tally: Record<string, number> = {};
  for (const p of places) tally[p.kind] = (tally[p.kind] ?? 0) + 1;
  console.log(tally);
  console.log(`places.json: ${places.length} places, ${(Buffer.byteLength(text) / 1000).toFixed(0)} kB`);
  console.log(`done in ${((performance.now() - start) / 1000).toFixed(0)} s`);
}

if (import.meta.main) await main();
