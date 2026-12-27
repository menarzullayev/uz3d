// The shop: colours bought once, and a box with its odds shown, limited, for adults only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BOX,
  BOX_TABLE,
  boxOdds,
  type Change,
  createPlay,
  drawBox,
  FREE_PAINTS,
  newProgress,
  type Opening,
  PAINT_CODES,
  PAINTS,
  type PlayCommand,
  type PlayEvent,
  playCommand,
  playEvent,
  streetsOf,
} from '../../src/rules/index.ts';

const START = Date.parse('2027-05-10T12:00:00+05:00');
const DAY = 86_400_000;

function counter(
  o: {
    adult?: boolean;
    guest?: boolean;
    visitor?: boolean;
    keepsItems?: boolean;
    balance?: number;
    items?: string[];
    openings?: Opening[];
  } = {},
) {
  const sent: PlayEvent[] = [];
  const stored: Change[] = [];
  let now = START;
  let next = 0;
  const play = createPlay({
    streets: streetsOf([{ line: [0, 0, 100, 0] }]),
    send: (_id, events) => sent.push(...events),
    store: (c) => stored.push(c),
    random: () => next,
    newId: () => 'job',
    keepsItems: o.keepsItems ?? true,
  });
  const car = { x: 0, z: 0, speed: 0, yaw: 0, moved: START };
  play.join(1, 'p', car, {
    balance: o.balance ?? 5_000_000,
    progress: newProgress(),
    adult: o.adult ?? true,
    guest: o.guest,
    visitor: o.visitor,
    items: o.items,
    openings: o.openings,
  });
  const say = (cmd: PlayCommand) => {
    const from = sent.length;
    play.command(1, playCommand.parse(cmd), now);
    const events = sent.slice(from);
    for (const e of events) playEvent.parse(e);
    return events;
  };
  const shelf = () =>
    say({ type: 'shop', do: 'look' }).find((e) => e.type === 'shop') as Extract<PlayEvent, { type: 'shop' }>;
  const refused = (events: PlayEvent[]) => events.flatMap((e) => (e.type === 'refused' ? [e.code] : []))[0];
  const buy = (code: (typeof PAINT_CODES)[number]) => refused(say({ type: 'shop', do: 'buy', code }));
  const box = (r = 0) => {
    next = r;
    now += 1;
    const events = say({ type: 'shop', do: 'box' });
    return refused(events) ?? events.flatMap((e) => (e.type === 'paint' ? [e.code] : []))[0];
  };
  const pass = (ms: number) => {
    now += ms;
  };
  const balance = () => (say({ type: 'me' }).find((e) => e.type === 'me') as { balance: number }).balance;
  /** Out and in again, with nothing kept. */
  const again = () => {
    play.leave(1);
    play.join(1, 'p', car, { balance: 5_000_000, progress: newProgress(), adult: true });
  };
  return { say, shelf, buy, box, pass, balance, stored, play, again };
}

test('a colour is bought once, for its price, and stored with the money', () => {
  const c = counter();
  assert.equal(c.buy('anor'), undefined);
  assert.equal(c.balance(), 5_000_000 - PAINTS.anor.price);
  assert.equal(c.shelf().paints.find((p) => p.code === 'anor')?.owned, true);
  assert.equal(c.buy('anor'), 'owned');
  assert.equal(c.balance(), 5_000_000 - PAINTS.anor.price);
  const change = c.stored.at(-1)!;
  assert.deepEqual(
    [change.item, change.rows.map((r) => [r.delta, r.reason])],
    ['anor', [[-PAINTS.anor.price, 'purchase']]],
  );
  assert.equal(counter({ balance: 1000 }).buy('oltin'), 'not-enough');
  assert.equal(counter({ keepsItems: false }).buy('anor'), 'shop-not-yet');
  assert.equal(counter({ keepsItems: false, guest: true }).buy('anor'), undefined);
  assert.throws(() => playCommand.parse({ type: 'shop', do: 'buy', code: 'free-car' }));
});

test("only the free colours and one's own may be driven in", () => {
  const c = counter({ items: ['anor'] });
  assert.ok(c.play.mayPaint(1, FREE_PAINTS[0]!));
  assert.ok(c.play.mayPaint(1, PAINTS.anor.color));
  assert.ok(!c.play.mayPaint(1, PAINTS.oltin.color));
  assert.ok(!c.play.mayPaint(1, PAINTS.anor.color + 1), 'nor a shade next to it');
  assert.ok(!c.play.mayPaint(2, PAINTS.anor.color), 'nor a stranger');
});

test('a purchase that was not kept can be made again', () => {
  const c = counter();
  assert.equal(c.buy('anor'), undefined);
  c.again();
  c.pass(1000);
  assert.equal(c.buy('anor'), undefined);
});

test('the odds shown are the odds drawn by, among what is not yet owned', () => {
  const none = new Set<string>();
  const odds = boxOdds(none);
  assert.ok(Math.abs(odds.reduce((all, [, p]) => all + p, 0) - 100) < 0.5);
  // Drawn evenly over [0, 1), each colour comes exactly as often as shown.
  const draws = 10_000;
  const counts = new Map<string, number>();
  for (let i = 0; i < draws; i++) {
    const code = drawBox(none, i / draws)!;
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  for (const [code, percent] of odds) assert.ok(Math.abs((counts.get(code)! * 100) / draws - percent) < 0.1, code);
  assert.ok(!boxOdds(new Set(['anor'])).some(([code]) => code === 'anor'));
  assert.equal(drawBox(new Set(PAINT_CODES), 0.5), undefined);
});

test('a box gives a new colour for its price, until the day limit', () => {
  const c = counter();
  const got = [c.box(), c.box(), c.box()];
  assert.deepEqual(got, PAINT_CODES.slice(0, 3));
  assert.equal(c.box(), 'box-day');
  assert.equal(c.balance(), 5_000_000 - BOX.perDay);
  assert.equal(c.shelf().box.closed, 'box-day');
  assert.deepEqual(c.stored.at(-1)!.opening?.price, BOX.price);
  c.pass(-DAY);
  assert.equal(c.box(), 'box-day', 'a clock stepped back forgets nothing');
  c.pass(2 * DAY);
  assert.equal(c.box(0.999999), 'oltin');
});

test('the month limit holds across visits, and ends with the month', () => {
  const spent = (at: number) => [{ at, price: BOX.perMonth }];
  assert.equal(counter({ openings: spent(START - 3 * DAY) }).box(), 'box-month');
  assert.equal(counter({ openings: spent(Date.parse('2027-04-30T23:00:00+05:00')) }).box(), PAINT_CODES[0]);
});

test('a box is closed to anybody not said to be 18, to an unkept account and when nothing is left', () => {
  const minor = counter({ adult: false });
  assert.equal(minor.box(), 'box-age');
  assert.equal(minor.balance(), 5_000_000);
  assert.equal(minor.shelf().box.closed, 'box-age');
  assert.equal(counter({ keepsItems: false }).box(), 'shop-not-yet');
  assert.equal(counter({ guest: true }).box(), 'shop-not-yet', 'a guest who comes back is somebody new');
  // With a ticket the guest's wallet is kept, but the next ticket may be another guest, with limits untouched.
  const ticketed = counter({ visitor: true });
  assert.equal(ticketed.box(), 'shop-not-yet');
  assert.equal(ticketed.buy('anor'), undefined, "a colour may be bought with money of one's own");
  assert.equal(counter({ items: [...PAINT_CODES] }).box(), 'box-empty');
});

/** The draw done again from what is kept, as anybody may. */
const again = (o: { pool?: string[]; roll?: number }) =>
  drawBox(new Set(PAINT_CODES.filter((code) => !o.pool!.includes(code))), o.roll!);

test('every opening is kept with the numbers that prove it', () => {
  const c = counter();
  const first = c.box(0.123456789012345) as (typeof PAINT_CODES)[number];
  const kept = c.stored.at(-1)!.opening!;
  assert.deepEqual(kept, {
    at: START + 1,
    price: BOX.price,
    table: BOX_TABLE,
    roll: 0.12345678901,
    pool: [...PAINT_CODES],
    code: first,
  });
  assert.match(BOX_TABLE, /^[0-9a-f]{8}$/);
  c.box(0.5);
  const second = c.stored.at(-1)!.opening!;
  assert.ok(!second.pool!.includes(first), 'a box never gives what the buyer has');
  assert.equal(again(kept), kept.code);
  assert.equal(again(second), second.code);
});

test('the number kept is the one drawn with, at every edge between two colours', () => {
  const all = PAINT_CODES.reduce((sum, code) => sum + PAINTS[code].weight, 0);
  let edge = 0;
  for (const code of PAINT_CODES) {
    edge += PAINTS[code].weight;
    for (const r of [edge / all - 1e-13, Math.min(edge / all, 1 - 1e-13)]) {
      const c = counter();
      const got = c.box(r);
      const kept = c.stored.at(-1)!.opening!;
      assert.equal(kept.code, got);
      // As a column of 11 places gives it back.
      assert.equal(again({ ...kept, roll: Number(kept.roll!.toFixed(11)) }), got, `${code} at ${r}`);
    }
  }
});

test('the buyer sees their own openings with the numbers, stored ones too', () => {
  const old = {
    at: START - 40 * DAY,
    price: BOX.price,
    table: BOX_TABLE,
    roll: 0.5,
    pool: [...PAINT_CODES],
    code: 'qovun' as const,
  };
  // One stored without numbers counts for the limits and has nothing to show.
  const c = counter({ openings: [old, { at: START - 41 * DAY, price: BOX.price }], items: ['qovun'] });
  c.box();
  assert.deepEqual(c.shelf().box.history, [old, c.stored.at(-1)!.opening]);
});

test('an opening with a colour no longer sold is still shown, and the message still reads', () => {
  const old = { at: START - 40 * DAY, price: BOX.price, table: 'deadbeef', roll: 0.5, pool: ['gone'], code: 'gone' };
  // `shelf` reads every event through the schema the client reads it with.
  assert.deepEqual(counter({ openings: [old] }).shelf().box.history, [old]);
  const long = 'g'.repeat(33);
  assert.throws(() => counter({ openings: [{ ...old, code: long }] }).shelf());
  assert.throws(() => counter({ openings: [{ ...old, pool: [long] }] }).shelf());
});
