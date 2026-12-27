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
import { streetName, TOLD } from './streets.ts';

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
  // Where a single quote opens, the same sign after a word closes it and is no part of the last letter.
  const quoted = /(?<!\p{L})['‘](?=\p{L})/u.test(text);
  return text.replace(WORD, (word) => {
    // Uzbek has no W and no C of its own: such a word is somebody's name.
    if (/w|c(?!h)/i.test(word)) return word;
    const tail = quoted && /['’]$/.test(word) ? word.slice(-1) : '';
    return (
      word
        .slice(0, word.length - tail.length)
        .replace(MARKED, (_, c: string) => TURNED[c])
        .replace(/sh|ch/gi, (pair) => {
          const to = pair[0].toLowerCase() === 's' ? 'ş' : 'ç';
          return pair[0] === pair[0].toLowerCase() ? to : to.toUpperCase();
        })
        // "s" and "h" apart need no mark between them any more; the other marks are the tutuq belgisi.
        .replace(PARTED, '')
        .replace(/(?<=\p{L})['‘’ʻ`´](?=\p{L})/gu, 'ʼ') + tail
    );
  });
}

/** Ways with a name that are no street to look for. */
const NOT_STREETS = /^(footway|path|steps|platform|corridor|cycleway|elevator|proposed|construction)$/;

function kindOf(tags: Record<string, string>, type: string): Kind | undefined {
  if (tags.place === 'square') return 'square';
  // A walking street may be mapped as the ground it takes, not as a line.
  if (tags.highway)
    return (type === 'LineString' || tags.area === 'yes') && !NOT_STREETS.test(tags.highway) ? 'street' : undefined;
  if (tags.station === 'subway') return 'metro';
  if (tags.railway === 'station') return 'station';
  // A suburb shares its name with the district around it: listed as that, the district would be there twice.
  if (tags.place === 'district') return 'district';
  if (/^(suburb|neighbourhood|quarter|village|hamlet|locality)$/.test(tags.place)) return 'mahalla';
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

/** Station names the map spells wrong. */
export const SPELT: Record<string, string> = { Qipçok: 'Qipçoq', Tolarik: 'Tolariq' };

const cyrillic = (s: string) => /\p{Script=Cyrillic}/u.test(s);

const LETTERS: Record<string, string> = Object.fromEntries(
  'а:a б:b в:v г:g д:d е:e ё:yo ж:j з:z и:i й:y к:k л:l м:m н:n о:o п:p р:r с:s т:t у:u ф:f х:x ц:s ч:ç ш:ş щ:ş ъ:ʼ ы:i ь: э:e ю:yu я:ya ў:ö қ:q ғ:ğ ҳ:h ә:a ө:ö ү:u ұ:u і:i ң:ng һ:h'
    .split(' ')
    .map((pair) => pair.split(':')),
);
/** Russian words for a kind of way or ground, and what stands after the name instead. */
const WORDS: [RegExp, string][] = [
  [/(^| )(улица|ул\.|кучаси|кўчаси)(?= |$)/i, 'köçasi'],
  [/(^| )проезд(?= |$)/i, 'tor köçasi'],
  [/(^| )тупик(?= |$)/i, 'berk köçasi'],
  [/(^| )район(?= |$)/i, 'tumani'],
];
/** Districts mapped in Russian only: their Uzbek names are not their Russian adjectives spelt over. */
const DISTRICTS: Record<string, string> = {
  'Учтепинский район': 'Uçtepa tumani',
  'Шайхонтохурский район': 'Şayxontohur tumani',
};

/** A name mapped in Cyrillic only, in the 2026 alphabet; "улица X" turns into "X köçasi". */
export function fromCyrillic(name: string): string {
  if (DISTRICTS[name]) return DISTRICTS[name];
  let rest = name;
  let after = '';
  for (const [word, instead] of WORDS)
    if (word.test(rest)) {
      rest = rest.replace(word, '').trim();
      after = instead;
      break;
    }
  // "1-й проезд X" is "X 1-tor köçasi".
  const count = after ? /(?:^| )(\d+)-?(?:й|ый|ий|ой|я|ая)?(?= |$)/i.exec(rest) : null;
  if (count) rest = rest.replace(count[0], '').trim();
  const latin = rest.replace(/\p{Script=Cyrillic}/gu, (letter, at: number) => {
    const small = letter.toLowerCase();
    // "е" at the start of a word or after a vowel is read "ye".
    const to =
      small === 'е' && /(^|[^\p{L}]|[аеёиоуўэюя])$/iu.test(rest.slice(0, at)) ? 'ye' : (LETTERS[small] ?? letter);
    return letter === small ? to : to.charAt(0).toUpperCase() + to.slice(1);
  });
  return [latin, count ? `${count[1]}-${after}` : after].filter(Boolean).join(' ');
}

/** The name to write: the Uzbek one, or the default one where only that is in Latin letters. */
export function mapped(tags: Record<string, string>): string | undefined {
  const given = [tags['name:uz'], tags.name].filter(Boolean) as string[];
  // The default name of the city is sometimes the Russian one: the Latin one is the Uzbek.
  return given.find((s) => !cyrillic(s)) ?? given[0];
}

/** A name as mapped, written as the app writes it: in places.json and on the roads of the tiles. */
export function written(name: string): string {
  // A language mark typed into the name itself.
  const bare = name.replace(/^(uz|ru|en):\s*/, '');
  // Latin first: a name may be written in both scripts.
  const spelt = newLatin(bare);
  return cyrillic(spelt) ? fromCyrillic(spelt) : spelt;
}

/** One GeoJSON feature of the OSM clip, or nothing when it is not looked for by name. */
export function named(line: string): Found | undefined {
  const { properties: tags, geometry } = JSON.parse(line);
  const { type, coordinates } = geometry;
  const kind = kindOf(tags, type);
  const name = mapped(tags);
  if (!kind || !name) return;
  const lonLat: [number, number][] =
    type === 'Point'
      ? [coordinates]
      : type === 'LineString'
        ? coordinates
        : type === 'Polygon'
          ? coordinates[0]
          : coordinates.flatMap((polygon: [number, number][][]) => polygon[0]);
  // A former name kept in brackets would list a station a second time.
  const own = <T extends string | undefined>(s: T) => (kind === 'metro' ? (s?.replace(/ \(.*\)$/, '') as T) : s);
  const latin = own(written(name));
  const spelt = kind === 'street' || kind === 'square' ? streetName(latin) : (SPELT[latin] ?? latin);
  if (!spelt) return;
  const told = kind === 'street' ? TOLD[spelt] : undefined;
  return {
    name: spelt,
    ru: told?.ru ?? own(tags['name:ru'] ?? (tags.name && cyrillic(tags.name) ? tags.name : undefined)),
    en: told?.en ?? own(tags['name:en']),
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
    // Points by square of the size of NEAR, so that each is compared with those around it only.
    const cells = new Map<string, [x: number, z: number, piece: number][]>();
    pieces.forEach(({ points }, i) => {
      for (let k = 0; k < points.length; k += 2) {
        const [x, z] = [points[k], points[k + 1]];
        const [cx, cz] = [Math.floor(x / NEAR), Math.floor(z / NEAR)];
        for (let dx = -1; dx <= 1; dx++)
          for (let dz = -1; dz <= 1; dz++)
            for (const [ox, oz, j] of cells.get(`${cx + dx} ${cz + dz}`) ?? [])
              if (Math.hypot(ox - x, oz - z) <= NEAR) owner[first(j)] = first(i);
        const at = `${cx} ${cz}`;
        const list = cells.get(at);
        if (list) list.push([x, z, i]);
        else cells.set(at, [[x, z, i]]);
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
