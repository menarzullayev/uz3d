/** The one gate every payout goes through: a key pays money and experience once, and level prizes once. */
import { type Book, post, type Reason, worldAccount } from './ledger.ts';
import { gainXp, levelOf, levelReward, type Progress, type XpRule } from './level.ts';
import type { PlayEvent } from './messages.ts';

export interface Reward {
  /** Names the thing paid for, e.g. `taxi:<job id>`. */
  key: string;
  player: string;
  reason: Reason;
  ref?: string;
  money?: number;
  xp?: XpRule;
}

/** Returns what happened, or nothing when this key was already paid. Throws on a bad amount or a wallet not opened. */
export function reward(book: Book, progress: Progress, r: Reward, now: number): PlayEvent[] {
  if (book.done.has(r.key)) return [];
  const events: PlayEvent[] = [];
  const pay = (key: string, reason: Reason, amount: number) => {
    const posted = post(book, {
      key,
      reason,
      ref: r.ref,
      lines: [
        [worldAccount(reason), -amount],
        [r.player, amount],
      ],
    });
    if (posted.ok) events.push({ type: 'money', delta: amount, balance: posted.rows[1].balance, reason });
    else if (posted.why !== 'duplicate') throw new Error(`reward ${key} refused: ${posted.why}`);
  };
  if (!book.balances.has(r.player)) throw new Error(`wallet "${r.player}" is not open`);
  if (r.money) pay(r.key, r.reason, r.money);
  book.done.add(r.key); // also for a reward of experience only
  if (!r.xp) return events;
  const before = levelOf(progress.xp);
  const gained = gainXp(progress, r.xp, now);
  if (!gained) return events;
  events.push({ type: 'xp', gained, total: progress.xp });
  for (let level = before + 1; level <= levelOf(progress.xp); level++) {
    events.push({ type: 'level', level });
    pay(`level:${r.player}:${level}`, 'reward', levelReward(level));
  }
  return events;
}

export const me = (book: Book, progress: Progress, player: string): PlayEvent => ({
  type: 'me',
  balance: book.balances.get(player) ?? 0,
  xp: progress.xp,
  level: levelOf(progress.xp),
});
