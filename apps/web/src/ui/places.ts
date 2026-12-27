// The sights the map can take the player to, found by their names in any language and script.
import { PLACES, type Place } from '@uz3d/core/rules/explore';
import { type Key, LANGS, translate } from '@uz3d/i18n';

/** Letters without their marks (Ş as S, Ö as O) and no apostrophes, so that any way of typing finds a name. */
export const fold = (s: string) =>
  s
    .toLocaleLowerCase('uz')
    .normalize('NFD')
    .replace(/[\p{M}ʻʼ'‘’`]/gu, '');

// the old gates are hidden until the player finds them, so only the sights are listed
const NAMES = PLACES.filter((p) => p.kind === 'sight').map((place) => ({
  place,
  names: LANGS.map((lang) => fold(translate(lang, `place.${place.code}` as Key))),
}));

/** The sights whose name has what was typed, nearest to (x, z) first. */
export function findPlaces(typed: string, x: number, z: number, inside: (p: Place) => boolean = () => true) {
  const wanted = fold(typed.trim());
  return NAMES.filter(({ place, names }) => inside(place) && names.some((n) => n.includes(wanted)))
    .map(({ place }) => ({ ...place, metres: Math.hypot(place.x - x, place.z - z) }))
    .sort((a, b) => a.metres - b.metres);
}
