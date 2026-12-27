/**
 * Days of the year when some jobs pay more: Navro'z, Independence, Ramadan evenings, winter. Times are Tashkent's
 * (UTC+5, no summer time). Decorations and snow are drawn elsewhere; this only says what is on.
 */
import type { JobKind } from './jobs.ts';

export const EVENT_CODES = ['navruz', 'independence', 'ramadan', 'winter'] as const;
export type EventCode = (typeof EVENT_CODES)[number];

/** `days` are [from, to] as MM-DD, both inclusive; `hours` [from, to) of the day. */
export const EVENTS: Record<EventCode, { kinds: readonly JobKind[]; percent: number; hours?: [number, number] }> = {
  navruz: { kinds: ['delivery'], percent: 50 },
  independence: { kinds: ['bus', 'race'], percent: 50 },
  ramadan: { kinds: ['delivery'], percent: 50, hours: [17, 21] },
  winter: { kinds: ['taxi'], percent: 30 },
};

// Ramadan follows the moon: the expected dates, to be corrected when the month is announced.
const RAMADAN = [
  ['2027-02-08', '2027-03-09'],
  ['2028-01-28', '2028-02-25'],
] as const;
const FIXED = [
  ['navruz', '03-19', '03-23'],
  ['independence', '08-31', '09-02'],
  ['winter', '12-20', '12-31'],
  ['winter', '01-01', '01-20'],
] as const;

/** The events on at `now` (ms since 1970). */
export function eventsAt(now: number): EventCode[] {
  const local = new Date(now + 5 * 3_600_000).toISOString();
  const date = local.slice(0, 10);
  const day = date.slice(5);
  const on: EventCode[] = FIXED.filter(([, from, to]) => day >= from && day <= to).map(([code]) => code);
  if (RAMADAN.some(([from, to]) => date >= from && date <= to)) on.push('ramadan');
  const hour = Number(local.slice(11, 13));
  return on.filter((code) => {
    const hours = EVENTS[code].hours;
    return !hours || (hour >= hours[0] && hour < hours[1]);
  });
}

/** What a finished job of this kind pays at `now`: the best bonus on, not their sum. */
export function boosted(kind: JobKind, money: number, now: number): number {
  const percent = Math.max(0, ...eventsAt(now).map((c) => (EVENTS[c].kinds.includes(kind) ? EVENTS[c].percent : 0)));
  return Math.round((money * (100 + percent)) / 100);
}
