/**
 * Game money as a double-entry ledger: every operation sums to zero, so money is never created or lost, only moved.
 * Mirrors game.wallet and game.wallet_entry. Real money never passes here (pay.ledger_entry is its own book).
 */

/** game.wallet_entry.reason */
export const REASONS = [
  'mission',
  'race',
  'taxi',
  'delivery',
  'business',
  'purchase',
  'sale',
  'fine',
  'refuel',
  'repair',
  'property',
  'gift',
  'reward',
  'loot_box',
  'travel',
  'admin',
] as const;
export type Reason = (typeof REASONS)[number];

/** Accounts with this prefix are where money comes from and goes to. Only they may be negative; they get no rows in the database. */
const WORLD = 'world:';
export const isWorld = (account: string) => account.startsWith(WORLD);
export const worldAccount = (reason: Reason) => `${WORLD}${reason}`;

export interface Book {
  /** Whole soums. A player account must be here before money can move, so an unloaded wallet is never taken for an empty one. */
  balances: Map<string, number>;
  /** Keys of the operations already done. */
  done: Set<string>;
}
export interface Operation {
  /** The same key is never applied twice. */
  key: string;
  reason: Reason;
  /** wallet_entry.reference_id, a uuid there: the job, deal or race behind the money. */
  ref?: string;
  /** [account, change] pairs that sum to zero. */
  lines: [string, number][];
}
/** One changed wallet. For a player account this is a row of game.wallet_entry. */
export interface Row {
  account: string;
  delta: number;
  /** After the change. */
  balance: number;
  reason: Reason;
  ref?: string;
  /** wallet_entry.idempotency_key, unique per row: the operation's key and the account. */
  key: string;
}
export type Refusal = 'duplicate' | 'bad-amount' | 'unbalanced' | 'unknown-account' | 'not-enough';
export type Posted = { ok: true; rows: Row[] } | { ok: false; why: Refusal };

export const rowKey = (key: string, account: string) => `${key}@${account}`;
/** The operation key of a stored row, to fill `done` after a restart. */
export const operationKey = (row: string) => row.slice(0, row.lastIndexOf('@'));

export const newBook = (): Book => ({ balances: new Map(), done: new Set() });

/** Brings a player's stored wallet into the book. */
export function openWallet(book: Book, account: string, balance = 0): void {
  if (isWorld(account) || book.balances.has(account)) throw new Error(`cannot open wallet "${account}"`);
  if (!Number.isSafeInteger(balance) || balance < 0) throw new Error(`bad stored balance: ${balance}`);
  book.balances.set(account, balance);
}

/** Applies the whole operation or nothing. */
export function post(book: Book, op: Operation): Posted {
  if (book.done.has(op.key)) return { ok: false, why: 'duplicate' };
  const rows: Row[] = [];
  const seen = new Set<string>();
  let sum = 0;
  for (const [account, delta] of op.lines) {
    if (!Number.isSafeInteger(delta) || delta === 0 || seen.has(account)) return { ok: false, why: 'bad-amount' };
    seen.add(account);
    sum += delta;
    const now = book.balances.get(account) ?? (isWorld(account) ? 0 : undefined);
    if (now === undefined) return { ok: false, why: 'unknown-account' };
    const balance = now + delta;
    if (!Number.isSafeInteger(balance)) return { ok: false, why: 'bad-amount' };
    if (balance < 0 && !isWorld(account)) return { ok: false, why: 'not-enough' };
    rows.push({ account, delta, balance, reason: op.reason, ref: op.ref, key: rowKey(op.key, account) });
  }
  if (sum !== 0 || rows.length < 2) return { ok: false, why: 'unbalanced' };
  for (const r of rows) book.balances.set(r.account, r.balance);
  book.done.add(op.key);
  return { ok: true, rows };
}

/** `amount` from one account to another. A negative amount is refused, so money cannot be pulled backwards. */
export function transfer(
  book: Book,
  key: string,
  reason: Reason,
  from: string,
  to: string,
  amount: number,
  ref?: string,
): Posted {
  if (!(amount > 0)) return { ok: false, why: 'bad-amount' };
  return post(book, {
    key,
    reason,
    ref,
    lines: [
      [from, -amount],
      [to, amount],
    ],
  });
}
