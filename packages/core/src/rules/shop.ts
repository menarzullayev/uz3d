/**
 * The shop: car colours for game money, and a box of them with its odds in the open. A box gives only what the buyer
 * does not have, has a limit a day and a month, and is closed to anybody not said to be 18. Real money never comes
 * here. Mirrors game.item, game.inventory and game.loot_opening.
 */
import { type Book, isWorld, type Row, transfer, worldAccount } from './ledger.ts';
import { tashkentDay } from './level.ts';
import type { PlayCommand, PlayEvent } from './messages.ts';

/** Colours everybody has, as the vehicles offer them. */
export const FREE_PAINTS: readonly number[] = [0xf3f3f0, 0xb9bec3, 0x17191c, 0x1f3f6e, 0x7b1c22, 0x2f5a45];
/** Colours for sale. `weight` is its share of a box. */
export const PAINTS = {
  anor: { color: 0xa3142f, price: 150_000, weight: 30 },
  feruza: { color: 0x1fa8a0, price: 150_000, weight: 30 },
  lojuvard: { color: 0x1c4fa0, price: 200_000, weight: 20 },
  qovun: { color: 0xe8b64a, price: 200_000, weight: 15 },
  zumrad: { color: 0x0f7a52, price: 300_000, weight: 12 },
  shafaq: { color: 0xe0662a, price: 300_000, weight: 10 },
  tun: { color: 0x3b2a63, price: 400_000, weight: 8 },
  oltin: { color: 0xc9a227, price: 1_000_000, weight: 5 },
} as const;
export type PaintCode = keyof typeof PAINTS;
export const PAINT_CODES = Object.keys(PAINTS) as [PaintCode, ...PaintCode[]];
/** Colours that are won, never sold or drawn: a gold medal in a race brings the champion's. */
export const PRIZES = { chempion: { color: 0xff2d7a } } as const;
export type PrizeCode = keyof typeof PRIZES;
export const PRIZE_CODES = Object.keys(PRIZES) as [PrizeCode, ...PrizeCode[]];
/** A box, and how much may go on boxes in one Tashkent day and one calendar month. */
export const BOX = { price: 150_000, perDay: 450_000, perMonth: 1_500_000 } as const;

/**
 * A row of game.loot_opening. The rules hand over all of it, so that an opening can be proved: `drawBox` over `pool`
 * with `roll` gives `code` again. A stored one may carry only what the limits need.
 */
export interface Opening {
  at: number;
  price: number;
  /** The odds table drawn from, `BOX_TABLE` of that time. */
  table?: string;
  /** The number drawn, from 0 up to 1, to 11 places. */
  roll?: number;
  /**
   * What could come out, in the table's order: a box never gives what the buyer has. Plain text, here and in `code`: a
   * colour sold once stays in the record when it is sold no more.
   */
  pool?: string[];
  code?: string;
}

/** FNV-1a: a short name for a text, not a signature. */
const hash = (text: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
};
/** Names the odds table: it changes with any colour or weight. */
export const BOX_TABLE = hash(PAINT_CODES.map((code) => `${code}:${PAINTS[code].weight}`).join());

const month = (ms: number) => new Date(ms + 5 * 3_600_000).toISOString().slice(0, 7);
export const boxSpent = (openings: readonly Opening[], now: number) => {
  const sum = (counts: (at: number) => boolean) => openings.reduce((all, o) => all + (counts(o.at) ? o.price : 0), 0);
  // Not only today's: a clock stepped back over midnight must not forget what was spent.
  return { day: sum((at) => tashkentDay(at) >= tashkentDay(now)), month: sum((at) => month(at) >= month(now)) };
};

const left = (owned: ReadonlySet<string>) => PAINT_CODES.filter((code) => !owned.has(code));
const weight = (codes: PaintCode[]) => codes.reduce((all, code) => all + PAINTS[code].weight, 0);
/** What a box may give this owner, with the chance of each in percent, to a tenth: from the weights it is drawn by. */
export const boxOdds = (owned: ReadonlySet<string>): [PaintCode, number][] => {
  const codes = left(owned);
  return codes.map((code) => [code, Math.round((PAINTS[code].weight / weight(codes)) * 1000) / 10]);
};
/** `r` from 0 up to 1. Nothing when there is nothing left to give. */
export function drawBox(owned: ReadonlySet<string>, r: number): PaintCode | undefined {
  const codes = left(owned);
  let rest = r * weight(codes);
  return codes.find((code) => (rest -= PAINTS[code].weight) < 0) ?? codes.at(-1);
}

interface Member {
  player: string;
  adult: boolean;
  guest: boolean;
  /** A guest, with a ticket or without. */
  visitor: boolean;
}
type Command = Extract<PlayCommand, { type: 'shop' }>;
interface Change {
  player: string;
  rows: Row[];
  /** game.inventory: a colour got, bought or from a box. */
  item?: PaintCode;
  /** game.loot_opening */
  opening?: Required<Opening>;
}

export function createShop(
  book: Book,
  members: ReadonlyMap<number, Member>,
  o: {
    send(id: number, events: PlayEvent[]): void;
    store?(change: Change): void;
    random(): number;
    /** The store keeps items and openings; without that only a guest, who keeps nothing anyway, may buy. */
    keepsItems?: boolean;
  },
) {
  const items = new Map<string, Set<string>>();
  const openings = new Map<string, Opening[]>();
  const owned = (player: string) => items.get(player) ?? new Set<string>();

  /** Why this member may not open a box now; nothing when they may. */
  const closed = (me: Member, now: number) => {
    if (!me.adult) return 'box-age';
    // A limit that a restart or coming back forgets is no limit.
    if (!o.keepsItems || me.visitor) return 'shop-not-yet';
    if (!left(owned(me.player)).length) return 'box-empty';
    const spent = boxSpent(openings.get(me.player) ?? [], now);
    if (spent.day + BOX.price > BOX.perDay) return 'box-day';
    if (spent.month + BOX.price > BOX.perMonth) return 'box-month';
  };

  const shelf = (me: Member, now: number): PlayEvent => {
    const have = owned(me.player);
    const spent = boxSpent(openings.get(me.player) ?? [], now);
    return {
      type: 'shop',
      prizes: PRIZE_CODES.map((code) => ({ code, color: PRIZES[code].color, owned: have.has(code) })),
      paints: PAINT_CODES.map((code) => ({
        code,
        color: PAINTS[code].color,
        price: PAINTS[code].price,
        owned: have.has(code),
      })),
      box: {
        ...BOX,
        odds: boxOdds(have),
        spentDay: spent.day,
        spentMonth: spent.month,
        closed: closed(me, now),
        // Only a whole record is shown: a stored one may carry what the limits need and no more.
        history: (openings.get(me.player) ?? []).filter(
          (o): o is Required<Opening> => !!(o.code && o.table && o.pool) && o.roll !== undefined,
        ),
      },
    };
  };

  /** Takes the price; says why when it cannot. */
  const pay = (id: number, me: Member, key: string, reason: 'purchase' | 'loot_box', price: number) => {
    const posted = transfer(book, key, reason, me.player, worldAccount(reason), price);
    if (!posted.ok) return posted.why === 'duplicate' ? 'too-soon' : posted.why;
    const rows = posted.rows.filter((r) => !isWorld(r.account));
    o.send(
      id,
      rows.map((r): PlayEvent => ({ type: 'money', delta: r.delta, balance: r.balance, reason: r.reason })),
    );
    return rows;
  };
  const give = (me: Member, code: PaintCode) => {
    const have = owned(me.player);
    items.set(me.player, have.add(code));
  };

  const buy = (id: number, me: Member, code: PaintCode, now: number) => {
    if (owned(me.player).has(code)) return 'owned';
    if (!me.guest && !o.keepsItems) return 'shop-not-yet';
    // The time is in the key: a purchase the store lost can be made again. What is owned is not sold twice anyway.
    const rows = pay(id, me, `paint:${me.player}:${code}:${now}`, 'purchase', PAINTS[code].price);
    if (typeof rows === 'string') return rows;
    give(me, code);
    o.store?.({ player: me.player, rows, item: code });
  };

  const box = (id: number, me: Member, now: number) => {
    const why = closed(me, now);
    if (why) return why;
    const rows = pay(id, me, `box:${me.player}:${now}`, 'loot_box', BOX.price);
    if (typeof rows === 'string') return rows;
    // Cut to what the record holds before it is used, so that the draw can be done again from the record.
    const roll = Math.floor(o.random() * 1e11) / 1e11;
    const pool = left(owned(me.player));
    const code = drawBox(owned(me.player), roll)!;
    const opening = { at: now, price: BOX.price, table: BOX_TABLE, roll, pool, code };
    openings.set(me.player, [...(openings.get(me.player) ?? []), opening]);
    give(me, code);
    o.store?.({ player: me.player, rows, item: code, opening });
    o.send(id, [{ type: 'paint', code }]);
  };

  return {
    /** What was stored is the truth, as for the wallet: colours owned, and this month's boxes. */
    join(player: string, saved: { items?: readonly string[]; openings?: readonly Opening[] }) {
      items.set(player, new Set(saved.items));
      openings.set(player, [...(saved.openings ?? [])]);
    },
    /** A prize won: kept like a colour bought, once, and nothing is paid. */
    award(id: number, code: PrizeCode, now: number) {
      const me = members.get(id);
      if (!me || owned(me.player).has(code)) return;
      items.set(me.player, owned(me.player).add(code));
      // shortcut: the store writes any code into game.item, but Change.item is typed for the colours sold; widen it
      // there and here when the store wants to tell a prize from a purchase.
      o.store?.({ player: me.player, rows: [], item: code as string as PaintCode });
      o.send(id, [{ type: 'prize', code }, shelf(me, now)]);
    },
    /** Whether this member may drive in this colour. */
    mayPaint(id: number, color: number): boolean {
      if (FREE_PAINTS.includes(color)) return true;
      const me = members.get(id);
      if (!me) return false;
      const have = owned(me.player);
      return (
        PAINT_CODES.some((code) => PAINTS[code].color === color && have.has(code)) ||
        PRIZE_CODES.some((code) => PRIZES[code].color === color && have.has(code))
      );
    },
    command(id: number, cmd: Command, now: number) {
      const me = members.get(id);
      if (!me) return;
      const why = cmd.do === 'buy' ? buy(id, me, cmd.code, now) : cmd.do === 'box' ? box(id, me, now) : undefined;
      if (why) o.send(id, [{ type: 'refused', code: why }]);
      o.send(id, [shelf(me, now)]);
    },
    /** Called while the member is still in the map. */
    leave(id: number) {
      const me = members.get(id);
      if (!me) return;
      items.delete(me.player);
      openings.delete(me.player);
    },
  };
}
