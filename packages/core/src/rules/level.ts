/** Levels and experience, mirrors game.level_rule and game.xp_rule. */

export const MAX_LEVEL = 100;
/** Total experience needed to reach a level: 0, 100, 300, 600, ... */
export const xpFor = (level: number) => 50 * (level - 1) * level;
export const levelOf = (xp: number) => Math.min(MAX_LEVEL, Math.floor((1 + Math.sqrt(1 + xp / 12.5)) / 2));
/** Soums paid on reaching a level. */
export const levelReward = (level: number) => level * 5000;

export interface XpRule {
  code: string;
  amount: number;
  /** Most experience this rule gives in one day. */
  dailyCap?: number;
}
export interface Progress {
  xp: number;
  /** The Tashkent day that `today` counts. */
  day: number;
  /** Experience taken today, by rule code. */
  today: Record<string, number>;
}
export const newProgress = (): Progress => ({ xp: 0, day: 0, today: {} });

/** Days since 1970 in Tashkent (UTC+5, no summer time). Daily limits turn over at local midnight. */
export const tashkentDay = (ms: number) => Math.floor((ms + 5 * 3_600_000) / 86_400_000);

/** Adds experience within the daily cap and returns how much was really added. */
export function gainXp(p: Progress, rule: XpRule, now: number, amount = rule.amount): number {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error(`bad experience amount: ${amount}`);
  const day = tashkentDay(now);
  if (day > p.day) {
    p.day = day;
    p.today = {};
  }
  const taken = p.today[rule.code] ?? 0;
  const gained = Math.max(0, Math.min(amount, (rule.dailyCap ?? Number.MAX_SAFE_INTEGER) - taken));
  p.today[rule.code] = taken + gained;
  p.xp += gained;
  return gained;
}
