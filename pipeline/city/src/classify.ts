/** What a building is for the game: its kind (which facade it gets), floors, height and roof. */
import type { Tags } from './opl.ts';

/** Facade families of the city plus the special ones. */
export type Kind =
  | 'house'
  | 'khrushchevka'
  | 'panel'
  | 'tower'
  | 'office'
  | 'shop'
  | 'industrial'
  | 'school'
  | 'hospital'
  | 'worship'
  | 'garage'
  | 'greenhouse'
  | 'canopy'
  | 'other';
export type Roof = 'flat' | 'gabled' | 'hipped' | 'pyramidal' | 'skillion' | 'dome' | 'round';
/** Where the height comes from, from the most to the least certain. */
export type HeightSource = 'height' | 'levels' | 'near' | 'default';

const TAGGED: Record<string, Kind> = {
  house: 'house',
  detached: 'house',
  semidetached_house: 'house',
  bungalow: 'house',
  terrace: 'house',
  hut: 'house',
  office: 'office',
  commercial: 'office',
  government: 'office',
  public: 'office',
  civic: 'office',
  hotel: 'office',
  retail: 'shop',
  kiosk: 'shop',
  supermarket: 'shop',
  shop: 'shop',
  industrial: 'industrial',
  warehouse: 'industrial',
  manufacture: 'industrial',
  factory: 'industrial',
  hangar: 'industrial',
  service: 'industrial',
  school: 'school',
  kindergarten: 'school',
  university: 'school',
  college: 'school',
  hospital: 'hospital',
  clinic: 'hospital',
  mosque: 'worship',
  church: 'worship',
  cathedral: 'worship',
  synagogue: 'worship',
  chapel: 'worship',
  temple: 'worship',
  garage: 'garage',
  garages: 'garage',
  shed: 'garage',
  carport: 'garage',
  greenhouse: 'greenhouse',
  roof: 'canopy',
};

const number = (v: string | undefined, min: number, max: number) => {
  const n = Number.parseFloat((v ?? '').replace(',', '.'));
  return n >= min && n <= max ? n : undefined;
};
export const levelsOf = (tags: Tags) => number(tags['building:levels'], 1, 100);
export const heightOf = (tags: Tags) => number(tags.height, 2, 400);
/** Where a part starts above the ground, in metres. */
export const startOf = (tags: Tags) => number(tags.min_height, 0, 400);

const isFlats = (tags: Tags) =>
  ['apartments', 'residential', 'dormitory'].includes(tags.building ?? tags['building:part']);

/** The kind, from the tag, or else from size: area in square metres, floors if they are known. */
export function kindOf(tags: Tags, area: number, levels: number | undefined): Kind {
  const tag = tags.building ?? tags['building:part'] ?? 'yes';
  if (tags.amenity === 'place_of_worship') return 'worship';
  if (Object.hasOwn(TAGGED, tag)) return TAGGED[tag];
  if (!isFlats(tags)) {
    // What goes on inside outweighs the height: a museum of five floors is not a block of flats.
    const use = tags.amenity;
    if (use && Object.hasOwn(TAGGED, use) && ['school', 'hospital'].includes(TAGGED[use])) return TAGGED[use];
    if (tags.shop || use === 'marketplace') return 'shop';
    if (use || tags.office || tags.tourism) return 'office';
  }
  if (isFlats(tags) || (levels && levels >= 4 && area > 250)) {
    if (!levels) return area < 250 ? 'house' : 'khrushchevka';
    return levels >= 12 ? 'tower' : levels >= 6 ? 'panel' : levels >= 3 ? 'khrushchevka' : 'house';
  }
  if (area < 30) return 'garage';
  // Most of the city that says only "building" is low private housing.
  return area < 350 && (levels ?? 1) <= 3 ? 'house' : 'other';
}

/** Usual floors and floor height when neither the map nor the neighbours say. */
const DEFAULTS: Record<Kind, [floors: number, each: number]> = {
  house: [1, 3.2],
  khrushchevka: [4, 3],
  panel: [9, 3],
  tower: [14, 3],
  office: [3, 3.6],
  shop: [1, 4],
  industrial: [1, 7],
  school: [3, 3.6],
  hospital: [4, 3.6],
  worship: [1, 9],
  garage: [1, 2.6],
  greenhouse: [1, 3],
  canopy: [1, 4],
  other: [1, 3.5],
};

export function heightFor(tags: Tags, kind: Kind, nearLevels: number | undefined) {
  const [floors, each] = DEFAULTS[kind];
  const tagged = levelsOf(tags);
  const exact = heightOf(tags);
  const levels = tagged ?? (exact ? Math.max(1, Math.round(exact / each)) : (nearLevels ?? floors));
  const source: HeightSource = exact ? 'height' : tagged ? 'levels' : nearLevels ? 'near' : 'default';
  return { levels, height: exact ?? Math.round(levels * each * 10) / 10, source };
}

const ROOFS: Record<string, Roof> = {
  flat: 'flat',
  gabled: 'gabled',
  hipped: 'hipped',
  'half-hipped': 'hipped',
  gambrel: 'gabled',
  mansard: 'hipped',
  pyramidal: 'pyramidal',
  skillion: 'skillion',
  dome: 'dome',
  onion: 'dome',
  round: 'round',
};

/** `boxy`: the outline is close to a rectangle, so that a pitched roof fits it. */
export function roofFor(tags: Tags, kind: Kind, boxy: boolean): Roof {
  const tagged = ROOFS[tags['roof:shape']];
  if (tagged) return tagged;
  if (kind === 'worship' && tags.building === 'mosque') return 'dome';
  // Private houses here mostly carry pitched sheet roofs.
  return kind === 'house' && boxy ? 'gabled' : 'flat';
}
