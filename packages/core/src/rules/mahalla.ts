/**
 * The mahalla and its hashar. A player lives where their first building stands, in a square of the city; the jobs the
 * residents finish in a week add up, and when the mahalla has done enough together, each who helped gets a share.
 * Mirrors game.crew and game.crew_goal.
 */
import { tashkentDay } from './level.ts';

export const HASHAR = {
  /** The side of a mahalla, metres. */
  side: 600,
  /** Jobs in a week, by at least this many neighbours: nobody makes a hashar alone. */
  jobs: 20,
  helpers: 2,
  prize: 20_000,
} as const;

export const mahallaOf = (x: number, z: number) => `${Math.floor(x / HASHAR.side)}:${Math.floor(z / HASHAR.side)}`;
/** Tashkent's weeks, Monday to Sunday: 1 January 1970 was a Thursday. */
export const weekOf = (now: number) => Math.floor((tashkentDay(now) + 3) / 7);

interface Goal {
  done: number;
  helpers: Set<string>;
  paid: boolean;
}

export function createHashar() {
  // shortcut: kept in memory, so a restart begins the week anew; store it as game.crew_goal.
  const goals = new Map<string, Goal>();
  let week = 0;
  const goal = (mahalla: string, now: number): Goal => {
    if (weekOf(now) !== week) {
      week = weekOf(now);
      goals.clear();
    }
    let g = goals.get(mahalla);
    if (!g) goals.set(mahalla, (g = { done: 0, helpers: new Set(), paid: false }));
    return g;
  };
  return {
    goal,
    /** A resident has finished a job. Returns who is to be paid: everybody who helped, once, when it is reached. */
    add(mahalla: string, player: string, now: number): string[] {
      const g = goal(mahalla, now);
      if (g.paid) return [];
      g.done++;
      g.helpers.add(player);
      if (g.done < HASHAR.jobs || g.helpers.size < HASHAR.helpers) return [];
      g.paid = true;
      return [...g.helpers];
    },
  };
}
