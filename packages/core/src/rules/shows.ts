/**
 * What the whole city sees at the same moment. The server's clock alone says when, so everybody has the same show and no
 * message is sent for it. Hours and days are those of Tashkent, which keeps one time all year.
 */
export const SHOWS = ['fireworks', 'fountain', 'wedding', 'navruz'] as const;
export type ShowKind = (typeof SHOWS)[number];
export interface Show {
  kind: ShowKind;
  /** Seconds since it began, and how many it lasts. */
  at: number;
  lasts: number;
  /** A holiday's, larger than on other days. */
  big: boolean;
}

const [MINUTE, DAY] = [60_000, 86_400_000];
/** Month and day of New Year, Navruz and Independence Day. */
const HOLIDAYS = new Set(['1-1', '3-21', '9-1']);

interface Plan {
  /** Minutes of the day of the first and the last beginning, and how far apart they are. */
  from: number;
  to: number;
  every: number;
  minutes: number;
  /** On a holiday; as on other days when not said. */
  holiday?: number;
  on?: (month: number, day: number) => boolean;
}
const PLANS: Record<ShowKind, Plan> = {
  fireworks: { from: 21 * 60, to: 21 * 60, every: 60, minutes: 4, holiday: 8 },
  fountain: { from: 10 * 60, to: 23 * 60, every: 15, minutes: 3 },
  wedding: { from: 10 * 60 + 5, to: 22 * 60 + 5, every: 30, minutes: 6 },
  navruz: { from: 8 * 60, to: 8 * 60, every: 60, minutes: 12 * 60, on: (m, d) => m === 3 && d >= 15 },
};

/** The day's beginning in Tashkent, in Unix ms, and what day it is. */
function dayOf(ms: number) {
  const start = Math.floor((ms + 300 * MINUTE) / DAY) * DAY;
  const date = new Date(start);
  const [month, day] = [date.getUTCMonth() + 1, date.getUTCDate()];
  return { start: start - 300 * MINUTE, month, day, holiday: HOLIDAYS.has(`${month}-${day}`) };
}

/** The show of this kind that goes on at a moment of the server's clock, Unix ms. */
export function showAt(kind: ShowKind, ms: number): Show | undefined {
  const plan = PLANS[kind];
  const { start, month, day, holiday } = dayOf(ms);
  if (plan.on && !plan.on(month, day)) return;
  const minute = (ms - start) / MINUTE;
  const turn = Math.min(Math.floor((minute - plan.from) / plan.every), Math.floor((plan.to - plan.from) / plan.every));
  const at = minute - plan.from - turn * plan.every;
  const lasts = holiday ? (plan.holiday ?? plan.minutes) : plan.minutes;
  if (turn < 0 || at >= lasts) return;
  return { kind, at: at * 60, lasts: lasts * 60, big: holiday };
}

/** When the next one of this kind begins after a moment, Unix ms. */
export function nextShow(kind: ShowKind, ms: number): number {
  const plan = PLANS[kind];
  for (let days = 0; days < 370; days++) {
    const { start, month, day } = dayOf(ms + days * DAY);
    if (plan.on && !plan.on(month, day)) continue;
    for (let m = plan.from; m <= plan.to; m += plan.every) if (start + m * MINUTE > ms) return start + m * MINUTE;
  }
  throw new Error(`no ${kind} within a year`);
}
