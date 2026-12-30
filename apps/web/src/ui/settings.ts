// What the player chose, kept in this browser.
export const LANG_KEY = 'uz3d.lang';
/** When somebody under 18 was at the adults-only door on this device, ms. */
export const YOUNG_KEY = 'uz3d.young';
/** Set once this device knows of an adult: the first scene does not ask again. The server still has the last word. */
export const ADULT_KEY = 'uz3d.adult';
/** The street where one stopped, for the greeting of the next visit. */
export const STOPPED_KEY = 'uz3d.stopped';
export const TIER_KEY = 'uz3d.tier';
/** Steady view from the driver's seat; vehicles/drive.ts reads it. */
export const STEADY_KEY = 'uz3d.steady';
/** '0' or '1' once the player has said whether the camera may shake and blur; unsaid, the device's wish stands. */
export const SHAKE_KEY = 'uz3d.shake';
export const QUALITY_CHOICES = ['auto', 'low', 'mid', 'high', 'ultra'] as const;

/** Storage is closed in some private windows: the game then forgets the choice, nothing else. */
export function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
}

/** The page's query with the remembered quality in it, or nothing to change. A quality in the address wins. */
export function withTier(search: string, chosen: string | null): string | undefined {
  const params = new URLSearchParams(search);
  if (params.has('tier') || !chosen || chosen === 'auto') return undefined;
  params.set('tier', chosen);
  return `?${params}`;
}

/** The query that reloads the page with these choices: the address must not keep overriding them. */
export function chosenQuery(search: string, name: 'lang' | 'tier', value: string): string {
  const params = new URLSearchParams(search);
  if (value === 'auto') params.delete(name);
  else params.set(name, value);
  return `?${params}`;
}

/** Whether the two are on before the city is there to ask: the player's word, else the device's wish. */
export const shakes = (kept: string | null, calm: boolean): boolean => (kept === null ? !calm : kept === '1');

/** One choice for both: the shake of the camera and the blur of speed (engine/fx.ts). */
export function setShake(fx: { set(name: 'shake' | 'blur', on: boolean): void } | undefined, on: boolean): void {
  write(SHAKE_KEY, on ? '1' : '0');
  fx?.set('shake', on);
  fx?.set('blur', on);
}
