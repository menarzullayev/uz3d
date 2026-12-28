import type { Me } from '../net/account.ts';
import { isYoung } from './stopped.ts';

// What the player chose, kept in this browser.
export const LANG_KEY = 'uz3d.lang';
/** When somebody under 18 was at the adults-only door on this device, ms. */
export const YOUNG_KEY = 'uz3d.young';
export const TIER_KEY = 'uz3d.tier';
/** Steady view from the driver's seat; vehicles/drive.ts reads it. */
export const STEADY_KEY = 'uz3d.steady';
export const QUALITY_CHOICES = ['auto', 'low', 'mid', 'high'] as const;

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

/** Called with whoever a date was just kept for, in the door or in the account window. */
export function noteYoung(me: Me | undefined): void {
  if (isYoung(me)) write(YOUNG_KEY, String(Date.now()));
}
