/** The one gate every payout goes through: a key pays money and experience once, and level prizes once. */
import { type Book, post, type Reason, type Row, worldAccount } from './ledger.ts';
import { gainXp, levelOf, levelReward, type Progress, type XpRule } from './level.ts';
import type { PlayEvent } from './messages.ts';

export interface Reward {
  /** Names the thing paid for, unique across all players: `taxi:<job id>`. */
  key: string;
  player: string;
  reason: Reason;
  ref?: string;
  money?: number;
  xp?: XpRule;
}
/** A row of game.xp_entry. `key` must be stored as unique, or experience can be given again after a restart. */
export interface XpEntry {
  player: string;
  rule: string;
  amount: number;
  ref?: string;
  key: string;
}
export interface Payout {
  /** For the client. */
  events: PlayEvent[];
  /** For the database: player wallets only. */
  rows: Row[];
  xp?: XpEntry;
}

const amountOk = (n: number) => Number.isSafeInteger(n) && n >= 0;

/**
 * Pays once: an empty payout when this key was already paid. Throws on a bad amount or a wallet not opened,
 * before anything has changed.
 */
export function reward(book: Book, progress: Progress, r: Reward, now: number): Payout {
  const out: Payout = { events: [], rows: [] };
  if (book.done.has(r.key)) return out;
  const money = r.money ?? 0;
  if (!amountOk(money) || (r.xp && !(amountOk(r.xp.amount) && amountOk(r.xp.dailyCap ?? 0))))
    throw new Error(`reward ${r.key}: bad amount`);
  if (!book.balances.has(r.player)) throw new Error(`wallet "${r.player}" is not open`);
  if (!Number.isSafeInteger(book.balances.get(r.player)! + money)) throw new Error(`reward ${r.key}: wallet is full`);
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
    if (posted.ok) {
      const row = posted.rows[1];
      out.rows.push(row);
      out.events.push({ type: 'money', delta: amount, balance: row.balance, reason });
    } else if (posted.why !== 'duplicate') throw new Error(`reward ${key} refused: ${posted.why}`);
  };
  if (money) pay(r.key, r.reason, money);
  book.done.add(r.key); // also for a reward of experience only
  if (!r.xp) return out;
  const before = levelOf(progress.xp);
  const gained = gainXp(progress, r.xp, now);
  if (!gained) return out;
  out.xp = { player: r.player, rule: r.xp.code, amount: gained, ref: r.ref, key: r.key };
  out.events.push({ type: 'xp', gained, total: progress.xp });
  for (let level = before + 1; level <= levelOf(progress.xp); level++) {
    out.events.push({ type: 'level', level });
    pay(`level:${r.player}:${level}`, 'reward', levelReward(level));
  }
  return out;
}

export const me = (book: Book, progress: Progress, player: string): PlayEvent => ({
  type: 'me',
  balance: book.balances.get(player) ?? 0,
  xp: progress.xp,
  level: levelOf(progress.xp),
});
