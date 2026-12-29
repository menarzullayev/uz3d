/**
 * Three tasks a day: two of one's own and one the mahalla does together, chosen by the date and the mahalla alone, so
 * neighbours have the same. No streak: a day away takes nothing. Each is paid once, through `reward`.
 */
import type { JobKind } from './jobs.ts';
import { tashkentDay } from './level.ts';
import type { Reward } from './reward.ts';

export const DAILY_CODES = [
  'rides',
  'deliveries',
  'buses',
  'five-stars',
  'mahalla-jobs',
  'mahalla-deliveries',
] as const;
export type DailyCode = (typeof DAILY_CODES)[number];

/** A job that was finished. */
export interface Finished {
  kind: JobKind;
  rating?: number;
}

export const DAILY: Record<DailyCode, { of: number; prize: number; counts(job: Finished): boolean }> = {
  rides: { of: 3, prize: 10_000, counts: (j) => j.kind === 'taxi' },
  deliveries: { of: 3, prize: 10_000, counts: (j) => j.kind === 'delivery' },
  buses: { of: 1, prize: 10_000, counts: (j) => j.kind === 'bus' },
  'five-stars': { of: 2, prize: 10_000, counts: (j) => j.rating === 5 },
  'mahalla-jobs': { of: 20, prize: 15_000, counts: () => true },
  'mahalla-deliveries': { of: 10, prize: 15_000, counts: (j) => j.kind === 'delivery' },
};

/** Where those without a home belong: they are many, so their task is this many times a mahalla's. */
export const CITY = 'city';
const CITY_TIMES = 5;

const OWN: readonly DailyCode[] = ['rides', 'deliveries', 'buses', 'five-stars'];
const SHARED: readonly DailyCode[] = ['mahalla-jobs', 'mahalla-deliveries'];

/** FNV-1a: the same day and mahalla give the same tasks on every server, after every restart. */
const hash = (text: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
};

export function dailyCodes(day: number, mahalla: string): [DailyCode, DailyCode, DailyCode] {
  const h = hash(`${day}:${mahalla}`);
  const first = h % OWN.length;
  const second = (first + 1 + ((h >>> 8) % (OWN.length - 1))) % OWN.length;
  return [OWN[first], OWN[second], SHARED[(h >>> 16) % SHARED.length]];
}

export const dailyGoal = (code: DailyCode, mahalla: string) =>
  DAILY[code].of * (mahalla === CITY && SHARED.includes(code) ? CITY_TIMES : 1);

/**
 * One player's day, as it is stored. `done` is always the player's own count, of the mahalla's task too: the
 * mahalla's total is the sum of them.
 */
export interface DailyState {
  day: number;
  mahalla: string;
  tasks: { slot: 0 | 1 | 2; done: number; paid: boolean }[];
}

export interface DailyTask {
  code: DailyCode;
  done: number;
  of: number;
  paid: boolean;
  /** The mahalla's task: the player's own part of `done`. */
  mine?: number;
}

const SLOTS = [0, 1, 2] as const;

/** `carried` is what the store had counted for each mahalla on one day, for a restarted server. */
export function createDaily(carried?: { day: number; totals: Record<string, number> }) {
  const players = new Map<string, DailyState>();
  const totals = new Map<string, number>();
  let day: number | undefined;

  /** The player's record for today, in their mahalla: once they have done something, that stays for the day. */
  const of = (player: string, mahalla: string, now: number) => {
    const today = tashkentDay(now);
    if (today !== day) {
      day = today;
      totals.clear();
      // Yesterday's records go: guests are new every time and would only pile up.
      for (const [name, held] of players) if (held.day !== today) players.delete(name);
      if (carried?.day === today) for (const [m, n] of Object.entries(carried.totals)) totals.set(m, n);
    }
    let record = players.get(player);
    if (record?.day !== today) {
      record = { day: today, mahalla, tasks: SLOTS.map((slot) => ({ slot, done: 0, paid: false })) };
      players.set(player, record);
    }
    if (record.tasks.every((t) => !t.done)) record.mahalla = mahalla;
    return record;
  };

  return {
    /** What was stored for this player. What is already counted here for that day is newer, and stands. */
    join(player: string, saved?: DailyState) {
      const held = players.get(player);
      if (saved && !(held && held.day >= saved.day))
        players.set(player, { ...saved, tasks: saved.tasks.map((t) => ({ ...t })) });
    },
    /** A finished job. Returns whether the mahalla's task has just been reached: its helpers are then to be paid. */
    count(player: string, mahalla: string, job: Finished, now: number): { reached?: string } {
      const record = of(player, mahalla, now);
      const codes = dailyCodes(record.day, record.mahalla);
      let reached: string | undefined;
      for (const task of record.tasks) {
        const code = codes[task.slot];
        if (!DAILY[code].counts(job)) continue;
        if (task.slot < 2) task.done = Math.min(task.done + 1, dailyGoal(code, record.mahalla));
        else {
          task.done++;
          const total = (totals.get(record.mahalla) ?? 0) + 1;
          totals.set(record.mahalla, total);
          if (total === dailyGoal(code, record.mahalla)) reached = record.mahalla;
        }
      }
      return { reached };
    },
    /** What is earned and not yet paid; asked once it is marked paid. A helper who was away is paid if seen again that day. */
    due(player: string, mahalla: string, now: number): Reward[] {
      const record = of(player, mahalla, now);
      const codes = dailyCodes(record.day, record.mahalla);
      return record.tasks.flatMap((task) => {
        const code = codes[task.slot];
        const goal = dailyGoal(code, record.mahalla);
        const met = task.slot < 2 ? task.done >= goal : task.done > 0 && (totals.get(record.mahalla) ?? 0) >= goal;
        if (task.paid || !met) return [];
        task.paid = true;
        const key = `daily:${record.day}:${player}:${task.slot}`;
        return [{ key, player, reason: 'mission' as const, money: DAILY[code].prize }];
      });
    },
    /** As told to the player: no one else is named. */
    view(player: string, mahalla: string, now: number): { day: number; tasks: DailyTask[] } {
      const record = of(player, mahalla, now);
      const codes = dailyCodes(record.day, record.mahalla);
      const tasks = record.tasks.map(({ slot, done, paid }) => {
        const code = codes[slot];
        const goal = dailyGoal(code, record.mahalla);
        if (slot < 2) return { code, done, of: goal, paid };
        return { code, done: Math.min(totals.get(record.mahalla) ?? 0, goal), of: goal, paid, mine: done };
      });
      return { day: record.day, tasks };
    },
    /** What is to be stored: absolute numbers, so that writing it twice counts nothing twice. */
    state(player: string): DailyState | undefined {
      const held = players.get(player);
      return held && { ...held, tasks: held.tasks.map((t) => ({ ...t })) };
    },
  };
}
