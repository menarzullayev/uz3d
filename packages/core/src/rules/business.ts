/**
 * A business in a building one owns. It earns by the hour while it has supplies, gathers at most a day's takings until
 * they are collected, and hired hands raise what it takes. The state lives in the building's deed (game.player_business
 * in the database). Money goes to and comes from `world:business`.
 */
import { type Book, isWorld, type Row, transfer, worldAccount } from './ledger.ts';
import type { Deed } from './property.ts';

export const BUSINESS_KINDS = ['teahouse', 'shop', 'carwash'] as const;
export type BusinessKind = (typeof BUSINESS_KINDS)[number];
/** Soums: to open it, its takings in an hour, its supplies for an hour. */
export const BUSINESS = {
  teahouse: { setup: 1_500_000, hourly: 2000, supplies: 600 },
  shop: { setup: 3_000_000, hourly: 4000, supplies: 1500 },
  carwash: { setup: 5_000_000, hourly: 5500, supplies: 1500 },
} as const;
export const TRADE = {
  /** One owner runs at most this many at a time: they earn while nobody plays (see balance.ts). */
  most: 3,
  /** Hands that may be hired. Each costs `fee` of the setup once, then adds `gain` of the takings and takes `wage`. */
  hands: 3,
  fee: 0.1,
  gain: 0.4,
  wage: 0.25,
  /** Takings gather this many hours until collected; supplies for `stock` hours fit, `order` of them at a time. */
  keep: 24,
  stock: 48,
  order: 24,
} as const;

export interface Business {
  kind: BusinessKind;
  staff: number;
  /** Hours of supplies left. */
  supplies: number;
  /** Soums waiting, and the hours it took to gather them. */
  till: number;
  hours: number;
  /** Worked out up to here, ms. */
  at: number;
}

const HOUR = 3_600_000;
/** What an hour brings after wages. */
export const takings = (kind: BusinessKind, staff: number) =>
  Math.round(BUSINESS[kind].hourly * (1 + staff * (TRADE.gain - TRADE.wage)));
export const hireFee = (kind: BusinessKind) => Math.round(BUSINESS[kind].setup * TRADE.fee);

/** The business as it is at `now`: whole hours only, and time spent standing idle is not made up for. */
export function worked(b: Business, now: number): Business {
  const passed = Math.floor((now - b.at) / HOUR);
  if (passed <= 0) return b;
  const hours = Math.min(passed, b.supplies, TRADE.keep - b.hours);
  return {
    ...b,
    till: b.till + hours * takings(b.kind, b.staff),
    supplies: b.supplies - hours,
    hours: b.hours + hours,
    // A part of an hour is carried only while it is still at work: a full till stands idle.
    at: hours === passed && b.hours + hours < TRADE.keep ? b.at + passed * HOUR : now,
  };
}

export type TradeRefusal =
  'no-business' | 'has-business' | 'too-many' | 'not-enough' | 'too-much' | 'nothing-due' | 'too-soon';
/** `deed` is the deed as it is after the deal; the caller keeps it. */
export type Traded = { ok: true; rows: Row[]; deed: Deed } | { ok: false; why: TradeRefusal };

const WORLD = worldAccount('business');
const no = (why: TradeRefusal): Traded => ({ ok: false, why });
function paid(book: Book, key: string, from: string, to: string, amount: number, deed: Deed): Traded {
  const posted = transfer(book, key, 'business', from, to, amount);
  if (posted.ok) return { ok: true, rows: posted.rows.filter((r) => !isWorld(r.account)), deed };
  if (posted.why === 'not-enough') return no('not-enough');
  // Twice within one millisecond: the key is taken, ask again.
  if (posted.why === 'duplicate') return no('too-soon');
  throw new Error(`business payment refused: ${posted.why}`);
}
const key = (what: string, d: Deed, now: number) => `${what}:${d.building}:${d.owner}:${now}`;

/** `mine` is everything the owner holds. */
export function openBusiness(book: Book, deed: Deed, kind: BusinessKind, mine: readonly Deed[], now: number): Traded {
  if (deed.business) return no('has-business');
  if (mine.filter((d) => d.business).length >= TRADE.most) return no('too-many');
  const business = { kind, staff: 0, supplies: 0, till: 0, hours: 0, at: now };
  return paid(book, key('open', deed, now), deed.owner, WORLD, BUSINESS[kind].setup, { ...deed, business });
}

/** As many hours of supplies as the player saw on offer, a day's at most, and never more than still fits. */
export function orderSupplies(book: Book, deed: Deed, wanted: number, now: number): Traded {
  if (!deed.business) return no('no-business');
  const b = worked(deed.business, now);
  const hours = Math.min(wanted, TRADE.order, TRADE.stock - b.supplies);
  if (hours <= 0) return no('too-much');
  // Out of supplies it stood idle: it starts again now.
  const business = { ...b, supplies: b.supplies + hours, at: b.supplies ? b.at : now };
  const price = hours * BUSINESS[b.kind].supplies;
  return paid(book, key('supplies', deed, now), deed.owner, WORLD, price, { ...deed, business });
}

export function hire(book: Book, deed: Deed, now: number): Traded {
  if (!deed.business) return no('no-business');
  const b = worked(deed.business, now);
  if (b.staff >= TRADE.hands) return no('too-much');
  const business = { ...b, staff: b.staff + 1 };
  // Keyed by which hand it is: several asked in one tick are all hired, and none twice.
  const which = `hire:${deed.building}:${deed.owner}:${deed.boughtAt}:${b.staff}`;
  return paid(book, which, deed.owner, WORLD, hireFee(b.kind), { ...deed, business });
}

export function takeTill(book: Book, deed: Deed, now: number): Traded {
  if (!deed.business) return no('no-business');
  const b = worked(deed.business, now);
  if (!b.till) return no('nothing-due');
  const business = { ...b, till: 0, hours: 0 };
  return paid(book, key('till', deed, now), WORLD, deed.owner, b.till, { ...deed, business });
}
