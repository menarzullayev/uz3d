// The places the map can find by name in any language and script: the game's sights and metro stations, which one can
// be taken to for a fare once one has been there, and the city's other named places from `city/places.json`.
import { PLACES, type Place } from '@uz3d/core/rules/explore';
import { fold, inScript, type Key, LANGS, type Lang, toCyrillic, translate } from '@uz3d/i18n';

/** The old gates stay hidden until the player finds them, so the map does not list them. */
export const SHOWN = PLACES.filter((p) => p.kind !== 'gate');
const NAMES = SHOWN.map((place) => ({
  place,
  names: LANGS.map((lang) => fold(translate(lang, `place.${place.code}` as Key))),
}));

/** Nearest to (x, z) first: the sights, and with something typed the sights and stations whose name has it. */
export function findPlaces(typed: string, x: number, z: number, inside: (p: Place) => boolean = () => true) {
  const wanted = fold(typed.trim());
  return NAMES.filter(
    ({ place, names }) => (wanted || place.kind === 'sight') && inside(place) && names.some((n) => n.includes(wanted)),
  )
    .map(({ place }) => ({ ...place, metres: Math.hypot(place.x - x, place.z - z) }))
    .sort((a, b) => a.metres - b.metres);
}

export const CITY_KINDS = [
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
export type CityKind = (typeof CITY_KINDS)[number];

export interface CityPlace {
  kind: CityKind;
  name: string;
  x: number;
  z: number;
  /** The name in every way it can be typed. */
  folded: string[];
}

const isKind = (v: unknown): v is CityKind => CITY_KINDS.includes(v as CityKind);
const SAME = 100;

/** The file's places in the language of the page, in its order: the better known first. */
export function readCity(json: unknown, lang: Lang): CityPlace[] {
  const list = (json as { places?: unknown } | undefined)?.places;
  if (!Array.isArray(list)) return [];
  return list.flatMap((p) => {
    // metro stations are not among the kinds: the game has its own fifty
    if (typeof p?.name !== 'string' || !isKind(p.kind) || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return [];
    // nor what the game already has at that spot: a sight mapped as one, or anything of the same name
    const word = fold(p.name);
    const had = NAMES.some(
      ({ place, names }) =>
        Math.hypot(place.x - p.x, place.z - p.z) < SAME &&
        ((p.kind === 'sight' && place.kind === 'sight') || names.includes(word)),
    );
    if (had) return [];
    const own: unknown = lang === 'ru' ? p.ru : lang === 'en' ? p.en : undefined;
    const name = typeof own === 'string' && own ? own : inScript(lang, p.name);
    const folded = [p.name, toCyrillic(p.name), p.ru, p.en].flatMap((n) => (typeof n === 'string' ? [fold(n)] : []));
    return [{ kind: p.kind, name, x: p.x, z: p.z, folded }];
  });
}

/** The first `most` of the city's places whose name has what was typed; nothing typed, none. */
export function findCity(
  city: readonly CityPlace[],
  typed: string,
  x: number,
  z: number,
  inside: (p: CityPlace) => boolean = () => true,
  most = 20,
) {
  const wanted = fold(typed.trim());
  const found: (CityPlace & { metres: number })[] = [];
  if (!wanted) return found;
  for (const p of city) {
    if (found.length === most) break;
    if (inside(p) && p.folded.some((n) => n.includes(wanted)))
      found.push({ ...p, metres: Math.hypot(p.x - x, p.z - z) });
  }
  return found;
}

let fetched: Promise<unknown> | undefined;

/** Asked for when the map is first opened. Without the file the map is as it was. */
export function loadCity(lang: Lang): Promise<CityPlace[]> {
  // shortcut: the whole file (0.8 MB), split it by kind if phones feel it
  fetched ??= fetch('assets/city/places.json')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .catch(() => {
      fetched = undefined; // tried again at the next opening
    });
  return fetched.then((json) => readCity(json, lang));
}

/** A name is written only when the view is at most this wide, metres. */
const SHOWN_UP_TO: Record<CityKind | 'metro', number> = {
  district: Number.POSITIVE_INFINITY,
  square: 6000,
  sight: 6000,
  park: 6000,
  stadium: 6000,
  market: 6000,
  station: 6000,
  metro: 4000,
  museum: 2500,
  theatre: 2500,
  university: 2500,
  hospital: 2500,
  worship: 2500,
  mahalla: 2500,
  street: 1200,
};
const LINE = 14;

/** [left, top, right, bottom] in the pixels of the map. */
export type Box = readonly [number, number, number, number];

/** The names to write above their places, the earlier ones first; none covers another, `taken` or the map's edge. */
export function labelled(
  places: readonly { kind: CityKind | 'metro'; name: string; x: number; z: number }[],
  span: number,
  size: number,
  at: (x: number, z: number) => [number, number],
  width: (name: string) => number,
  taken: readonly Box[] = [],
  most = 24,
) {
  const boxes = [...taken];
  const labels: { name: string; x: number; y: number }[] = [];
  for (const p of places) {
    if (labels.length === most) break;
    if (span > SHOWN_UP_TO[p.kind]) continue;
    const [x, y] = at(p.x, p.z);
    if (x < 0 || x > size || y < LINE || y > size) continue;
    const half = width(p.name) / 2;
    const box: Box = [x - half, y - 8 - LINE, x + half, y - 8];
    if (box[0] < 0 || box[2] > size || box[1] < 0) continue;
    if (boxes.some(([l, t, r, b]) => box[0] < r && box[2] > l && box[1] < b && box[3] > t)) continue;
    boxes.push(box);
    labels.push({ name: p.name, x, y: y - 8 });
  }
  return labels;
}
