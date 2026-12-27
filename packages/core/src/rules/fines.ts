/**
 * Fines for the rules of the road: the traffic sees an offence, the money is decided here. A fine takes only what is
 * in the wallet, never more in a day than the cap, and one kind counts once while it lasts.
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
}

/** Soums, beside some 200 000 that an hour of driving brings. */
export const FINES = {
  'red-light': 15_000,
  'wrong-way': 20_000,
  speed: 10_000,
  /** Over the limit by more than this share of it, speeding costs `grave`. */
  over: 0.4,
  grave: 25_000,
  perDay: 100_000,
  /** The same kind again within this time is the same offence. */
  againMs: 30_000,
} as const;

export function createFines(book: Book) {
  // shortcut: counted in memory, so a restart opens the day's cap again; count the stored rows if that ever matters.
  const records = new Map<string, { day: number; paid: number; last: Partial<Record<FineKind, number>> }>();
  /** Nothing when this is the same offence as a moment ago; `amount` 0 when there is nothing more to take. */
  return (player: string, { kind, speed = 0, limit }: Offence, now: number) => {
    const day = tashkentDay(now);
    let record = records.get(player);
    if (record?.day !== day) records.set(player, (record = { day, paid: 0, last: record?.last ?? {} }));
    if (now - (record.last[kind] ?? Number.NEGATIVE_INFINITY) < FINES.againMs) return;
    record.last[kind] = now;
    const grave = kind === 'speed' && limit !== undefined && speed > limit * (1 + FINES.over);
    const due = grave ? FINES.grave : FINES[kind];
    const amount = Math.min(due, FINES.perDay - record.paid, book.balances.get(player) ?? 0);
    if (amount <= 0) return { amount: 0, rows: [] as Row[] };
    const posted = transfer(book, `fine:${player}:${kind}:${now}`, 'fine', player, worldAccount('fine'), amount);
    if (!posted.ok) return;
    record.paid += amount;
    return { amount, rows: posted.rows.filter((r) => !isWorld(r.account)) };
  };
}
