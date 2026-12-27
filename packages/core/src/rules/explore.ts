/**
 * Finding the city: famous places open when you reach them, the twelve old city gates are hidden, and a camera
 * fills the album. Mirrors game.discovery. Places come from OpenStreetMap (© contributors), with their Wikidata ids.
 */
import { toWorld } from '../geo.ts';
import type { Reward } from './reward.ts';

export type PlaceKind = 'sight' | 'gate';
export interface Place {
  /** Texts are `place.<code>` and `story.<code>`. */
  code: string;
  kind: PlaceKind;
  x: number;
  z: number;
  /** How close counts, metres: wide enough to reach from the nearest street. */
  reach: number;
  wikidata: string;
}

const at = (code: string, kind: PlaceKind, lon: number, lat: number, reach: number, wikidata: string): Place => ({
  code,
  kind,
  ...toWorld(lon, lat),
  reach,
  wikidata,
});

/** Gates that no longer stand, where the old city wall ran. Not shown on any map until found. */
const GATES = [
  ['kokand', 69.2769, 41.3158, 50],
  ['koymas', 69.2638, 41.3121, 170],
  ['kashgar', 69.2822, 41.3257, 80],
  ['labzak', 69.2725, 41.3328, 80],
  ['takhtapul', 69.2576, 41.3382, 80],
  ['karasaroy', 69.2421, 41.3435, 80],
  ['sagbon', 69.2309, 41.3419, 80],
  ['chigatoy', 69.2231, 41.3385, 80],
  ['kukcha', 69.2148, 41.3219, 80],
  ['samarkand', 69.2219, 41.3098, 80],
  ['kamalan', 69.2318, 41.3062, 80],
  ['beshagach', 69.2471, 41.3045, 80],
] as const;

/** shortcut: reaches were measured on the 4 x 4 km prototype streets; measure the rest when the city tiles come. */
export const PLACES: readonly Place[] = [
  at('amir-temur', 'sight', 69.2798, 41.3112, 160, 'Q21661009'),
  at('temurid-museum', 'sight', 69.279, 41.3137, 110, 'Q4120971'),
  at('chimes', 'sight', 69.2798, 41.3096, 60, 'Q4058830'),
  at('history-museum', 'sight', 69.2694, 41.3118, 90, 'Q1835285'),
  at('navoi-theatre', 'sight', 69.2713, 41.3093, 110, 'Q3354568'),
  at('romanov-palace', 'sight', 69.2706, 41.3144, 90, 'Q3361191'),
  at('art-gallery', 'sight', 69.2712, 41.3155, 90, 'Q25527827'),
  at('art-museum', 'sight', 69.2781, 41.3029, 90, 'Q4146885'),
  at('polytechnic-museum', 'sight', 69.2785, 41.3073, 60, 'Q24089737'),
  at('assumption-cathedral', 'sight', 69.2788, 41.2908, 220, 'Q569986'),
  at('courage-monument', 'sight', 69.2725, 41.3237, 80, 'Q28934106'),
  at('tv-tower', 'sight', 69.2848, 41.3457, 150, 'Q868874'),
  at('minor-mosque', 'sight', 69.2752, 41.3355, 120, 'Q19899486'),
  at('chorsu-bazaar', 'sight', 69.2357, 41.3262, 150, 'Q13409233'),
  at('kukeldash', 'sight', 69.2362, 41.3234, 100, 'Q493304'),
  at('baraqkhan', 'sight', 69.239, 41.3369, 120, 'Q2658816'),
  at('sheikhantaur', 'sight', 69.2589, 41.3229, 100, 'Q18604489'),
  at('railway-museum', 'sight', 69.2914, 41.296, 120, 'Q1283029'),
  ...GATES.map(([name, lon, lat, reach]) => at(`gate-${name}`, 'gate', lon, lat, reach, 'Q609743')),
];

export const EXPLORE = {
  sight: { money: 3000, xp: 100 },
  gate: { money: 5000, xp: 150 },
  /** For all twelve gates. */
  allGates: { money: 100_000, xp: 500 },
  photoXp: 50,
  /** A picture may be taken from this much further than the place's reach, metres. */
  photoExtra: 100,
  /** Half of the camera's view, radians; standing within `close` any direction shows the place. */
  photoView: Math.PI / 4,
  close: 25,
  /** A hidden gate is "warm" within these distances, metres. */
  warm: [250, 100],
} as const;

export interface Album {
  found: Set<string>;
  photos: Set<string>;
}
export const newAlbum = (saved?: { found: string[]; photos: string[] }): Album => ({
  found: new Set(saved?.found),
  photos: new Set(saved?.photos),
});

interface Looker {
  x: number;
  z: number;
  /** Radians; forward is (sin yaw, cos yaw). */
  yaw: number;
}
const away = (car: { x: number; z: number }, p: Place) => Math.hypot(p.x - car.x, p.z - car.z);

/** Fast travel to a found place, soums. */
export const TRAVEL = {
  base: 3000,
  perKm: 1000,
  /**
   * Nearer than this one drives. It is also further than the server lets a car move at once (150 m), so a message
   * still on its way from the old place is refused and does not bring the car back.
   */
  near: 300,
} as const;
export const travelFare = (metres: number) => Math.round((TRAVEL.base + (TRAVEL.perKm * metres) / 1000) / 500) * 500;

/** Places reached for the first time; they are marked as found. */
export function discover(album: Album, car: { x: number; z: number }): Place[] {
  const reached = PLACES.filter((p) => !album.found.has(p.code) && away(car, p) <= p.reach);
  for (const p of reached) album.found.add(p.code);
  return reached;
}

/** 0 cold, 1 warm, 2 hot: how near the closest gate still hidden is. */
export function warmth(album: Album, car: { x: number; z: number }): 0 | 1 | 2 {
  let best: 0 | 1 | 2 = 0;
  for (const p of PLACES) {
    if (p.kind !== 'gate' || album.found.has(p.code)) continue;
    const d = away(car, p);
    if (d <= EXPLORE.warm[1]) return 2;
    if (d <= EXPLORE.warm[0]) best = 1;
  }
  return best;
}

/** What the camera shows: a found sight or gate in front of the car, one not yet photographed first, then the nearest. */
export function inView(album: Album, car: Looker): Place | undefined {
  return PLACES.filter((p) => {
    const d = away(car, p);
    if (!album.found.has(p.code) || d > p.reach + EXPLORE.photoExtra) return false;
    if (d <= EXPLORE.close) return true;
    const turn = Math.atan2(p.x - car.x, p.z - car.z) - car.yaw;
    return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) <= EXPLORE.photoView;
  }).sort(
    (a, b) => Number(album.photos.has(a.code)) - Number(album.photos.has(b.code)) || away(car, a) - away(car, b),
  )[0];
}

export const foundReward = (p: Place, player: string): Reward => ({
  key: `found:${player}:${p.code}`,
  player,
  reason: 'reward',
  money: EXPLORE[p.kind].money,
  xp: { code: 'discovery', amount: EXPLORE[p.kind].xp },
});

export const photoReward = (p: Place, player: string): Reward => ({
  key: `photo:${player}:${p.code}`,
  player,
  reason: 'reward',
  xp: { code: 'photo', amount: EXPLORE.photoXp },
});

/** The prize for the whole set, once all twelve are found. */
export const gatesReward = (album: Album, player: string): Reward | undefined =>
  PLACES.every((p) => p.kind !== 'gate' || album.found.has(p.code))
    ? {
        key: `set:${player}:gates`,
        player,
        reason: 'reward',
        money: EXPLORE.allGates.money,
        xp: { code: 'set', amount: EXPLORE.allGates.xp },
      }
    : undefined;
