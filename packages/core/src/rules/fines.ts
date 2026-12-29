/**
 * Fines for the rules of the road: the traffic sees an offence, the money is decided here. A fine takes only what is
 * in the wallet, never more in a day than the cap, and one kind counts once while it lasts. A newcomer is told and
 * not fined; what somebody else's push caused is nobody's fault; speeding by a little is not worth a word.
 */
import { type Book, isWorld, type Row, transfer, worldAccount } from './ledger.ts';
import { tashkentDay } from './level.ts';

export const FINE_KINDS = ['red-light', 'speed', 'wrong-way'] as const;
export type FineKind = (typeof FINE_KINDS)[number];

/** What the traffic says about an offence; `speed` and `limit` in one unit, whichever it is. */
export interface Offence {
  kind: FineKind;
  speed?: number;
  limit?: number;
  /** Somebody else's car pushed this one into it. */
  pushed?: boolean;
}

/** Soums, at most about a tenth of what an hour of driving brings (140 000 to 250 000). */
export const FINES = {
  'red-light': 15_000,
  'wrong-way': 15_000,
  speed: 10_000,
  /** Speeding counts from this share over the limit. */
  over: 0.25,
  perDay: 60_000,
  /** The same kind again within this time is the same offence. */
  againMs: 30_000,
  /** Below this experience, about an hour's work, a player is new: told, not fined. */
  newcomerXp: 600,
} as const;

export function createFines(book: Book) {
  const records = new Map<string, { day: number; paid: number; last: Partial<Record<FineKind, number>> }>();
  /**
   * Nothing when there is nothing to say: not the driver's doing, a trifle, or the same offence as a moment ago.
   * `amount` 0 when nothing is taken, with `hint` when that is because the player is new.
   */
  const fine = (player: string, { kind, speed = 0, limit, pushed }: Offence, now: number, xp: number) => {
    if (pushed || (kind === 'speed' && !(limit && speed > limit * (1 + FINES.over)))) return;
    const day = tashkentDay(now);
    let record = records.get(player);
    if (record?.day !== day) records.set(player, (record = { day, paid: 0, last: record?.last ?? {} }));
    if (now - (record.last[kind] ?? Number.NEGATIVE_INFINITY) < FINES.againMs) return;
    record.last[kind] = now;
    if (xp < FINES.newcomerXp) return { amount: 0, rows: [] as Row[], hint: true };
    const amount = Math.min(FINES[kind], FINES.perDay - record.paid, book.balances.get(player) ?? 0);
    if (amount <= 0) return { amount: 0, rows: [] as Row[] };
    const posted = transfer(book, `fine:${player}:${kind}:${now}`, 'fine', player, worldAccount('fine'), amount);
    if (!posted.ok) return;
    record.paid += amount;
    return { amount, rows: posted.rows.filter((r) => !isWorld(r.account)) };
  };
  return Object.assign(fine, {
    /**
     * What the store says fines had taken on the day of `at`, so that a restarted server does not open the day's cap
     * again. What is already counted here stands.
     */
    carry(player: string, { amount, at }: { amount: number; at: number }) {
      const day = tashkentDay(at);
      if (amount > 0 && records.get(player)?.day !== day) records.set(player, { day, paid: amount, last: {} });
    },
  });
}
