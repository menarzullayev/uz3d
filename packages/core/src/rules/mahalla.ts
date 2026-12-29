/**
 * The mahalla and its hashar. A player lives where their first building stands, in a square of the city; the jobs the
 * residents finish in a week add up, and when the mahalla has done enough together, each who helped gets a share.
 * Mirrors game.crew and game.crew_goal.
 */
import { tashkentDay } from './level.ts';

export const HASHAR = {
  /** The side of a mahalla, metres. */
  side: 600,
  /** Jobs in a week: this many for each neighbour seen in it, never more than `jobs`: two are not at it for hours. */
  each: 5,
  jobs: 20,
  /** Nobody makes a hashar alone. */
  helpers: 2,
  prize: 20_000,
} as const;

export const mahallaOf = (x: number, z: number) => `${Math.floor(x / HASHAR.side)}:${Math.floor(z / HASHAR.side)}`;
/** Tashkent's weeks, Monday to Sunday: 1 January 1970 was a Thursday. */
export const weekOf = (now: number) => Math.floor((tashkentDay(now) + 3) / 7);

interface Goal {
  done: number;
  helpers: Set<string>;
  /** Everybody with a home here who has been seen this week: it only grows, so the target never falls. */
  residents: Set<string>;
  paid: boolean;
}

export function createHashar() {
  // shortcut: kept in memory, so a restart begins the week anew; store it as game.crew_goal.
  const goals = new Map<string, Goal>();
  let week = 0;
  /** Once reached, the target stays what it was, whoever moves in afterwards. */
  const target = (g: Goal) =>
    g.paid ? g.done : Math.min(HASHAR.jobs, HASHAR.each * Math.max(HASHAR.helpers, g.residents.size));
  const of = (mahalla: string, player: string, now: number): Goal => {
    if (weekOf(now) !== week) {
      week = weekOf(now);
      goals.clear();
    }
    let g = goals.get(mahalla);
    if (!g) goals.set(mahalla, (g = { done: 0, helpers: new Set(), residents: new Set(), paid: false }));
    g.residents.add(player);
    return g;
  };
  return {
    /** How the week stands, as told to a resident, who counts as one of the mahalla from now on. */
    goal(mahalla: string, player: string, now: number): { done: number; jobs: number; paid: boolean } {
      const g = of(mahalla, player, now);
      return { done: Math.min(g.done, target(g)), jobs: target(g), paid: g.paid };
    },
    /** A resident has finished a job. Returns who is to be paid: everybody who helped, once, when it is reached. */
    add(mahalla: string, player: string, now: number): string[] {
      const g = of(mahalla, player, now);
      if (g.paid) return [];
      g.done++;
      g.helpers.add(player);
      if (g.done < target(g) || g.helpers.size < HASHAR.helpers) return [];
      g.done = target(g);
      g.paid = true;
      return [...g.helpers];
    },
  };
}
