/**
 * Three tasks a day: one done in a few minutes, a middling one and one the mahalla does together. The date chooses,
 * with the player for one's own and with the mahalla for the shared one, so neighbours have the same; no task comes
 * two days running. No streak: a day away takes nothing. Each is paid once, through `reward`.
 */
import type { FoodCode } from './food.ts';
import type { JobKind } from './jobs.ts';
import { tashkentDay } from './level.ts';
import type { Reward } from './reward.ts';

/** Something a player did that a task may count: a finished job, a photo taken or a new place reached. */
export interface Act {
  kind: JobKind | 'photo' | 'place';
  rating?: number;
  food?: FoodCode;
  /** A delivery: how whole it arrived, and a meal how warm, percent. */
  condition?: number;
  heat?: number;
}

const job = (a: Act) => a.kind !== 'photo' && a.kind !== 'place';
const is = (kind: Act['kind']) => (a: Act) => a.kind === kind;

/** `of` is how many times; for a shared task, what each neighbour is asked for. */
export const DAILY = {
  ride: { of: 1, counts: is('taxi') },
  delivery: { of: 1, counts: is('delivery') },
  careful: { of: 1, counts: (a: Act) => a.kind === 'delivery' && a.condition! >= 95 },
  photo: { of: 1, counts: is('photo') },
  'three-rides': { of: 3, counts: is('taxi') },
  'three-deliveries': { of: 3, counts: is('delivery') },
  bus: { of: 1, counts: is('bus') },
  'hot-food': { of: 3, counts: (a: Act) => !!a.food && a.heat! >= 80 },
  'five-stars': { of: 2, counts: (a: Act) => a.kind === 'taxi' && a.rating === 5 },
  'new-place': { of: 1, counts: is('place') },
  race: { of: 1, counts: (a: Act) => a.kind === 'race' && !!a.rating },
  'two-buses': { of: 2, counts: is('bus') },
  'mahalla-jobs': { of: 3, counts: job },
  'mahalla-rides': { of: 2, counts: is('taxi') },
  'mahalla-deliveries': { of: 2, counts: is('delivery') },
  'mahalla-food': { of: 1, counts: (a: Act) => !!a.food },
} satisfies Record<string, { of: number; counts(a: Act): boolean }>;
export type DailyCode = keyof typeof DAILY;
export const DAILY_CODES = Object.keys(DAILY) as [DailyCode, ...DailyCode[]];

/** By slot: about 18% of an hour's pay in all, by the model in balance.ts. */
export const DAILY_PRIZE = [6_000, 10_000, 8_000] as const;

const EASY: readonly DailyCode[] = ['ride', 'delivery', 'careful', 'photo'];
/** Open at the first level, where food and most kinds of ride are not. */
const FIRST_LEVEL: readonly DailyCode[] = ['three-rides', 'bus', 'three-deliveries'];
const MIDDLE: readonly DailyCode[] = ['hot-food', 'five-stars', 'new-place', 'race', 'two-buses'];
const SHARED: readonly DailyCode[] = ['mahalla-jobs', 'mahalla-rides', 'mahalla-deliveries', 'mahalla-food'];

/** Where those without a home belong. */
export const CITY = 'city';

/**
 * A shared task asks two thirds of those who played that day to do their part, ten parts at the most. From `from`
 * players on, one of them counts for one `from`th of it at most (a fifth), so the goal is rounded up to make that a
 * whole number that `from` of them can fill.
 */
export const SHARE = { from: 5, full: 10 } as const;
export const sharedGoal = (code: DailyCode, players: number) => {
  const goal = DAILY[code].of * Math.min(SHARE.full, Math.max(1, Math.ceil((players * 2) / 3)));
  return players < SHARE.from ? goal : SHARE.from * Math.ceil(goal / SHARE.from);
};

/** FNV-1a: the same words give the same tasks on every server, after every restart. */
const hash = (text: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
};
/** Each day the next of the list, so none comes twice running. */
const turn = (list: readonly DailyCode[], day: number, of: string) => list[(day + hash(of)) % list.length];

/** Who is asking: the middling task is chosen among what is open to them when the day's tasks are first given. */
export interface Who {
  player: string;
  mahalla: string;
  newcomer: boolean;
  placesLeft: boolean;
  /** The city has places that make food: without them no task asks for any. */
  kitchens: boolean;
}

const sharedCode = (day: number, who: Who) =>
  turn(
    SHARED.filter((c) => who.kitchens || c !== 'mahalla-food'),
    day,
    who.mahalla,
  );

export function dailyCodes(day: number, who: Who): [DailyCode, DailyCode, DailyCode] {
  const list = who.newcomer ? FIRST_LEVEL : MIDDLE.filter((c) => who.kitchens || c !== 'hot-food');
  const middle = turn(list, day, who.player);
  // Swapped on its day, not taken off the list: a shorter list could bring yesterday's task again.
  return [
    turn(EASY, day, who.player),
    middle === 'new-place' && !who.placesLeft ? 'two-buses' : middle,
    sharedCode(day, who),
  ];
}

/** One player's day, as it is stored. `done` is the player's own count, of the shared task too. */
export interface DailyState {
  day: number;
  mahalla: string;
  tasks: { slot: 0 | 1 | 2; code: DailyCode; done: number; paid: boolean }[];
}

/** What the store had of one day, by mahalla, for a restarted server. */
export interface Carried {
  day: number;
  /** The sum of the players' counts of the shared task. */
  totals: Record<string, number>;
  /** How many players had done something. */
  players?: Record<string, number>;
  /** Where the shared task has been paid: it does not open again. */
  closed?: string[];
}

export interface DailyTask {
  code: DailyCode;
  done: number;
  of: number;
  paid: boolean;
  /** The shared task: the player's own part of `done`. */
  mine?: number;
}

export function createDaily(carried?: Carried) {
  const records = new Map<string, DailyState>();
  const totals = new Map<string, number>();
  const active = new Map<string, Set<string>>();
  /** Reached today, and at how much: whoever comes to play later does not move it. */
  const closed = new Map<string, number>();
  let day: number | undefined;

  // shortcut: after a restart the larger of the stored and the seen, not their union; store the names if it matters.
  const players = (mahalla: string) =>
    Math.max((carried && carried.day === day && carried.players?.[mahalla]) || 0, active.get(mahalla)?.size ?? 0);
  const goalOf = (mahalla: string, code: DailyCode) => closed.get(mahalla) ?? sharedGoal(code, players(mahalla));
  /** True the first time the mahalla's count is enough. */
  const reach = (mahalla: string, code: DailyCode) => {
    if (closed.has(mahalla)) return false;
    const goal = goalOf(mahalla, code);
    if ((totals.get(mahalla) ?? 0) < goal) return false;
    closed.set(mahalla, goal);
    return true;
  };

  /** The player's record for today. Once something is done in it, the mahalla stays for the day. */
  const of = (who: Who, now: number) => {
    const today = tashkentDay(now);
    if (today !== day) {
      day = today;
      totals.clear();
      active.clear();
      closed.clear();
      // Yesterday's records go: guests are new every time and would only pile up.
      for (const [name, held] of records) if (held.day !== today) records.delete(name);
      if (carried?.day === today) {
        for (const [m, n] of Object.entries(carried.totals)) totals.set(m, n);
        for (const m of carried.closed ?? []) closed.set(m, Math.max(1, carried.totals[m] ?? 0));
      }
    }
    let record = records.get(who.player);
    if (record?.day !== today) {
      const codes = dailyCodes(today, who);
      record = {
        day: today,
        mahalla: who.mahalla,
        tasks: ([0, 1, 2] as const).map((slot) => ({ slot, code: codes[slot], done: 0, paid: false })),
      };
      records.set(who.player, record);
    }
    if (record.tasks.every((t) => !t.done)) {
      record.mahalla = who.mahalla;
      record.tasks[2].code = sharedCode(today, who);
    }
    return record;
  };

  return {
    /** What was stored for this player. What is already counted here for that day is newer, and stands. */
    join(player: string, saved?: DailyState) {
      const held = records.get(player);
      if (!saved || (held && held.day >= saved.day)) return;
      // A task that is no longer in the catalogue keeps what was done and paid under another's name.
      const tasks = saved.tasks.map((t) => ({ ...t, code: t.code in DAILY ? t.code : EASY[0] }));
      records.set(player, { ...saved, tasks: tasks.sort((a, b) => a.slot - b.slot) });
    },
    /** `shared` when what the neighbours see has moved, `reached` when that made it enough. */
    count(who: Who, act: Act, now: number): { counted: boolean; shared: boolean; reached: boolean } {
      const record = of(who, now);
      const { mahalla } = record;
      // Food is not offered at the first level, so there any delivery is a newcomer's share of it.
      const counts = ({ code }: { code: DailyCode }) =>
        DAILY[code].counts(act) || (code === 'mahalla-food' && who.newcomer && act.kind === 'delivery');
      // Whoever has something counted is one of the day's players: the store counts the same after a restart.
      if (record.tasks.some(counts)) {
        let here = active.get(mahalla);
        if (!here) active.set(mahalla, (here = new Set()));
        here.add(who.player);
      }
      let [counted, shared, reached] = [false, false, false];
      for (const task of record.tasks) {
        if (!counts(task)) continue;
        if (task.slot < 2) {
          if (task.done >= DAILY[task.code].of) continue;
        } else {
          const n = players(mahalla);
          if (n >= SHARE.from && task.done >= sharedGoal(task.code, n) / SHARE.from) continue;
          totals.set(mahalla, (totals.get(mahalla) ?? 0) + 1);
          // Once reached the others see no change: they are not told of every job after.
          shared = !closed.has(mahalla);
        }
        task.done++;
        counted = true;
        if (task.slot === 2) reached = reach(mahalla, task.code);
      }
      return { counted, shared, reached };
    },
    /** What is earned and not yet paid; asked once it is marked paid. A helper who was away is paid if seen again that day. */
    due(who: Who, now: number): Reward[] {
      const record = of(who, now);
      return record.tasks.flatMap((task) => {
        if (task.paid) return [];
        if (task.slot < 2) {
          if (task.done < DAILY[task.code].of) return [];
        } else {
          if (!task.done) return [];
          reach(record.mahalla, task.code);
          if (!closed.has(record.mahalla)) return [];
        }
        task.paid = true;
        const key = `daily:${record.day}:${who.player}:${task.slot}`;
        return [{ key, player: who.player, reason: 'mission' as const, money: DAILY_PRIZE[task.slot] }];
      });
    },
    /** As told to the player: no one else is named. */
    view(who: Who, now: number): { day: number; tasks: DailyTask[] } {
      const record = of(who, now);
      const { mahalla } = record;
      const tasks = record.tasks.map(({ slot, code, done, paid }) => {
        if (slot < 2) return { code, done, of: DAILY[code].of, paid };
        const goal = goalOf(mahalla, code);
        const sum = closed.has(mahalla) ? goal : Math.min(totals.get(mahalla) ?? 0, goal);
        return { code, done: sum, of: goal, paid, mine: done };
      });
      return { day: record.day, tasks };
    },
    mahalla: (player: string) => records.get(player)?.mahalla,
    /** What is to be stored: absolute numbers, so that writing it twice counts nothing twice. */
    state(player: string): DailyState | undefined {
      const held = records.get(player);
      return held && { ...held, tasks: held.tasks.map((t) => ({ ...t })) };
    },
  };
}
