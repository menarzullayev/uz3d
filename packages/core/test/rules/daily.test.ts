// The day's three tasks: never the same two days running, open to a newcomer, each paid once, the shared one to
// every helper and nobody else.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type Act,
  CITY,
  createDaily,
  DAILY,
  DAILY_CODES,
  DAILY_PRIZE,
  type DailyCode,
  type DailyState,
  dailyCodes,
  SHARE,
  sharedGoal,
  type Who,
} from '../../src/rules/daily.ts';
import { newProgress, tashkentDay } from '../../src/rules/level.ts';
import { mahallaOf } from '../../src/rules/mahalla.ts';
import { type PlayEvent, playEvent } from '../../src/rules/messages.ts';
import type { Change } from '../../src/rules/play.ts';
import { DAY, house, START } from './market.ts';
import { town } from './town.ts';

const day = tashkentDay(START);
const HERE = '3:-4';
const who = (player: string, mahalla = HERE, newcomer = false, placesLeft = true): Who => ({
  player,
  mahalla,
  newcomer,
  placesLeft,
  kitchens: true,
});
/** Something that counts for a task. */
const ACTS: Record<DailyCode, Act> = {
  ride: { kind: 'taxi' },
  delivery: { kind: 'delivery', condition: 50 },
  careful: { kind: 'delivery', condition: 95 },
  photo: { kind: 'photo' },
  'three-rides': { kind: 'taxi' },
  'three-deliveries': { kind: 'delivery', condition: 50 },
  bus: { kind: 'bus' },
  'hot-food': { kind: 'delivery', food: 'osh', condition: 80 },
  'five-stars': { kind: 'taxi', rating: 5 },
  'new-place': { kind: 'place' },
  race: { kind: 'race', rating: 1 },
  'two-buses': { kind: 'bus' },
  'mahalla-jobs': { kind: 'bus' },
  'mahalla-rides': { kind: 'taxi' },
  'mahalla-deliveries': { kind: 'delivery', condition: 50 },
  'mahalla-food': { kind: 'delivery', food: 'non', condition: 40 },
};
const money = (rows: { money?: number }[]) => rows.reduce((sum, r) => sum + r.money!, 0);
/** The first time from the start whose day suits. */
const when = (fits: (day: number) => boolean) =>
  Array.from({ length: 200 }, (_, k) => START + k * DAY).find((at) => fits(tashkentDay(at)))!;

test('at least twelve tasks, none two days running, and a newcomer is asked only for what is open', () => {
  assert.ok(DAILY_CODES.length >= 12);
  const seen = new Set<DailyCode>();
  const closedToNew = ['hot-food', 'five-stars', 'new-place', 'race', 'two-buses'];
  for (const w of [who('a'), who('b', CITY, true), who('c', '9:9', false, false)]) {
    let before = dailyCodes(day - 1, w);
    for (let d = day; d < day + 100; d++) {
      const codes = dailyCodes(d, w);
      codes.forEach((c, slot) => assert.notEqual(c, before[slot], `${w.player} ${d} ${slot}`));
      before = codes;
      for (const c of codes) seen.add(c);
      if (w.newcomer) assert.ok(!closedToNew.includes(codes[0]) && !closedToNew.includes(codes[1]));
      if (!w.placesLeft) assert.ok(!codes.includes('new-place'));
    }
  }
  assert.equal(seen.size, DAILY_CODES.length, 'every task comes up');
});

test('neighbours have the same shared task', () => {
  for (let d = day; d < day + 20; d++) assert.equal(dailyCodes(d, who('a'))[2], dailyCodes(d, who('b'))[2]);
});

test('every task counts what it says and no less', () => {
  for (const code of DAILY_CODES) assert.ok(DAILY[code].counts(ACTS[code]), code);
  assert.ok(!DAILY.careful.counts({ kind: 'delivery', condition: 94 }));
  assert.ok(!DAILY['hot-food'].counts({ kind: 'delivery', food: 'osh', condition: 79 }));
  assert.ok(!DAILY['hot-food'].counts({ kind: 'delivery', condition: 100 }));
  assert.ok(!DAILY['five-stars'].counts({ kind: 'taxi', rating: 4 }));
  assert.ok(!DAILY.race.counts({ kind: 'race', rating: 0 }), 'no medal');
  assert.ok(!DAILY['mahalla-jobs'].counts({ kind: 'photo' }));
});

test('a newcomer can do both of their own tasks, and each is paid once', () => {
  for (let d = 0; d < 12; d++) {
    const at = START + d * DAY;
    const daily = createDaily();
    const w = who('a', HERE, true);
    const codes = dailyCodes(tashkentDay(at), w);
    for (const slot of [0, 1] as const) {
      const { of } = DAILY[codes[slot]];
      // What the first task's work counted for the second is already there.
      for (let i = daily.state('a')?.tasks[slot].done ?? 0; i < of - 1; i++) daily.count(w, ACTS[codes[slot]], at);
      assert.equal(daily.due(w, at).filter((r) => r.key.endsWith(`:${slot}`)).length, 0, 'one short is not done');
      daily.count(w, ACTS[codes[slot]], at);
    }
    const paid = daily.due(w, at).filter((r) => !r.key.endsWith(':2'));
    const earlier = daily.state('a')!.tasks.filter((t) => t.slot < 2);
    assert.ok(earlier.every((t) => t.paid && t.done === DAILY[t.code].of));
    // What the first task's work also did for the second may have been paid on the way.
    assert.ok(money(paid) <= DAILY_PRIZE[0] + DAILY_PRIZE[1]);
    daily.count(w, ACTS[codes[0]], at);
    daily.count(w, ACTS[codes[1]], at);
    assert.equal(daily.due(w, at).filter((r) => !r.key.endsWith(':2')).length, 0, 'paid twice');
  }
});

/** A day when the shared task of HERE is `code`, and a helper's act for it. */
const shared = (code: DailyCode, mahalla = HERE, kitchens = true) =>
  when((d) => dailyCodes(d, { ...who('', mahalla), kitchens })[2] === code);
const sharedPay = (daily: ReturnType<typeof createDaily>, player: string, at: number) =>
  money(daily.due(who(player), at).filter((r) => r.key.endsWith(':2')));

test('one or two can do the mahalla’s task; an idle neighbour gets nothing', () => {
  const at = shared('mahalla-jobs');
  const { of } = DAILY['mahalla-jobs'];
  const alone = createDaily();
  alone.view(who('idle'), at);
  let reached = false;
  for (let i = 0; i < of; i++) reached = alone.count(who('a'), ACTS['mahalla-jobs'], at).reached;
  assert.ok(reached);
  assert.equal(sharedPay(alone, 'a', at), DAILY_PRIZE[2]);
  assert.equal(sharedPay(alone, 'a', at), 0, 'paid twice');
  assert.equal(sharedPay(alone, 'idle', at), 0);

  const two = createDaily();
  two.count(who('a'), ACTS['mahalla-jobs'], at);
  two.count(who('b'), ACTS['mahalla-jobs'], at);
  for (let i = 1; i < of; i++) for (const p of ['a', 'b']) two.count(who(p), ACTS['mahalla-jobs'], at);
  assert.deepEqual(two.view(who('a'), at).tasks[2].of, 2 * of);
  assert.equal(sharedPay(two, 'a', at), DAILY_PRIZE[2]);
  assert.equal(sharedPay(two, 'b', at), DAILY_PRIZE[2]);
});

test('from five players one counts for a fifth at most, and once reached it stays reached', () => {
  const at = shared('mahalla-rides');
  const daily = createDaily();
  const ride = ACTS['mahalla-rides'];
  // Seven have played today, but not yet at the shared task: something of their own that is no ride.
  const other = (p: string) =>
    dailyCodes(tashkentDay(at), who(p))
      .slice(0, 2)
      .map((c) => ACTS[c])
      .find((a) => a.kind !== 'taxi');
  const play = (p: string) => daily.count(who(p), other(p)!, at);
  const names = Array.from({ length: 200 }, (_, i) => `p${i}`).filter(other);
  for (const p of ['a', 'b', 'c', 'd', 'e', 'f', 'g'].filter(other)) play(p);
  for (const p of names.slice(0, 7 - ['a', 'b', 'c', 'd', 'e', 'f', 'g'].filter(other).length)) play(p);
  const goal = sharedGoal('mahalla-rides', 7);
  const most = goal / SHARE.from;
  for (let i = 0; i < goal + 3; i++) daily.count(who('a'), ride, at);
  assert.equal(daily.state('a')!.tasks[2].done, most, 'one may not do it all');
  assert.equal(sharedPay(daily, 'a', at), 0);
  for (const p of ['b', 'c', 'd', 'e']) for (let i = 0; i < most; i++) daily.count(who(p), ride, at);
  assert.equal(sharedPay(daily, 'a', at), DAILY_PRIZE[2]);
  // Twenty more arrive: the goal that was reached does not move, and one job is enough to share in it.
  for (const p of names.slice(20, 40)) play(p);
  const told = daily.view(who('a'), at).tasks[2];
  assert.deepEqual([told.done, told.of], [goal, goal]);
  const after = daily.count(who('g'), ride, at);
  assert.deepEqual([after.shared, after.reached], [false, false], 'nothing more to tell the neighbours');
  assert.equal(sharedPay(daily, 'g', at), DAILY_PRIZE[2]);
});

test('one never counts for more than a fifth from five players, and five can always fill the goal', () => {
  for (const code of DAILY_CODES)
    for (let n = SHARE.from; n < 40; n++) {
      const goal = sharedGoal(code, n);
      assert.equal(goal % SHARE.from, 0, `${code} ${n}`);
      assert.ok(goal / SHARE.from >= 1);
    }
  for (const code of DAILY_CODES) assert.equal(sharedGoal(code, 1), DAILY[code].of, 'one alone can');
});

test('whoever has something counted is one of the players, a photo too; a job that counts nowhere is not', () => {
  const at = shared('mahalla-rides');
  const daily = createDaily();
  const firsts = (code: DailyCode) =>
    Array.from({ length: 200 }, (_, i) => `p${i}`).filter((p) => dailyCodes(tashkentDay(at), who(p))[0] === code);
  for (const p of firsts('photo').slice(0, 4)) daily.count(who(p), { kind: 'photo' }, at);
  daily.count(who('nothing'), { kind: 'race', rating: 0 }, at);
  assert.equal(daily.view(who('x'), at).tasks[2].of, sharedGoal('mahalla-rides', 4));
});

test('the last place found does not bring yesterday’s task again', () => {
  for (let i = 0; i < 40; i++)
    for (const kitchens of [true, false]) {
      const w = { ...who(`p${i}`), kitchens };
      for (let d = day; d < day + 12; d++) {
        const yesterday = dailyCodes(d - 1, w)[1];
        const today = dailyCodes(d, { ...w, placesLeft: false })[1];
        assert.notEqual(today, yesterday, `${w.player} ${d}`);
        assert.notEqual(today, 'new-place');
      }
    }
});

test('without kitchens nothing asks for food, and a newcomer’s delivery is their share of the mahalla’s food', () => {
  for (let d = day; d < day + 40; d++) {
    const codes = dailyCodes(d, { ...who('a'), kitchens: false });
    assert.ok(!codes.includes('hot-food') && !codes.includes('mahalla-food'));
  }
  const at = shared('mahalla-food');
  const daily = createDaily();
  daily.count(who('old'), { kind: 'delivery', condition: 100 }, at);
  assert.equal(daily.state('old')!.tasks[2].done, 0, 'a parcel is not food');
  daily.count(who('new', HERE, true), { kind: 'delivery', condition: 100 }, at);
  assert.equal(daily.state('new')!.tasks[2].done, 1);
});

test('what is done in a day stays in its mahalla, and the next day starts from nothing', () => {
  const at = shared('mahalla-jobs');
  const daily = createDaily();
  daily.view(who('a', CITY), at);
  daily.view(who('a'), at); // moved in before doing anything
  assert.equal(daily.state('a')!.mahalla, HERE);
  daily.count(who('a'), ACTS['mahalla-jobs'], at);
  daily.view(who('a', '9:9'), at);
  assert.equal(daily.state('a')!.mahalla, HERE);
  const next = daily.view(who('a', '9:9'), at + DAY);
  assert.equal(next.day, tashkentDay(at) + 1);
  assert.ok(next.tasks.every((t) => !t.done && !t.paid));
});

test('after a restart nothing is paid again, and what was reached stays reached', () => {
  const at = shared('mahalla-jobs');
  const before = createDaily();
  const jobs = ACTS['mahalla-jobs'];
  for (let i = 0; i < DAILY['mahalla-jobs'].of; i++) before.count(who('a'), jobs, at);
  assert.equal(sharedPay(before, 'a', at), DAILY_PRIZE[2]);
  before.count(who('b'), jobs, at);
  const [a, b] = [before.state('a')!, before.state('b')!];
  // Many came after it was reached: without `closed` they would have opened it again.
  const after = createDaily({
    day: tashkentDay(at),
    totals: { [HERE]: 4 },
    players: { [HERE]: 30 },
    closed: [HERE],
  });
  after.join('a', a);
  // A store may give the rows back in any order.
  after.join('b', { ...b, tasks: [...b.tasks].reverse() });
  assert.equal(sharedPay(after, 'a', at), 0, 'paid again');
  assert.equal(sharedPay(after, 'b', at), DAILY_PRIZE[2], 'the helper not yet paid');
  // Coming back without a restart: what is counted here is newer than what was stored.
  after.join('b', { ...b, tasks: b.tasks.map((t) => ({ ...t, paid: false })) });
  assert.equal(sharedPay(after, 'b', at), 0);
  const open = createDaily({ day: tashkentDay(at), totals: { [HERE]: 4 }, players: { [HERE]: 30 } });
  open.join('b', b);
  assert.equal(sharedPay(open, 'b', at), 0, 'thirty played: four jobs are not enough');
});

test('a task gone from the catalogue does not break the day', () => {
  const daily = createDaily();
  const tasks = [0, 1, 2].map((slot) => ({ slot: slot as 0 | 1 | 2, code: 'gone' as DailyCode, done: 1, paid: true }));
  daily.join('a', { day, mahalla: HERE, tasks });
  assert.equal(daily.view(who('a'), START).tasks.length, 3);
  assert.equal(daily.due(who('a'), START).length, 0);
});

/** One taxi ride of player 1, start to end. */
const ride = (t: ReturnType<typeof town>) => {
  t.wait(6);
  t.play.command(1, { type: 'job', kind: 'taxi', do: 'ask' }, t.at());
  t.play.command(1, { type: 'job', kind: 'taxi', do: 'accept' }, t.at());
  const job = () => t.sent.findLast((e) => e.type === 'job') as Extract<PlayEvent, { type: 'job' }>;
  t.drive(job().target, 20);
  t.drive(job().target, 20);
  assert.equal(job().state, 'done');
};
const paidFor = (stored: Change[], player: string, slot: number) =>
  stored
    .flatMap((c) => c.rows)
    .filter((r) => r.key.startsWith('daily:') && r.key.endsWith(`:${player}:${slot}@${player}`));
const saved = (daily?: DailyState) => ({ balance: 0, progress: newProgress(), done: ['taxi' as const], daily });
const told = (sent: PlayEvent[]) => sent.flatMap((e) => (e.type === 'daily' ? [e] : [])).at(-1)!;

test('in the game: told on arrival, paid once with its money stored, and not again after a restart', () => {
  // The town's player is new and has found every place.
  const p = who('p', CITY, true, false);
  const start = when((d) => dailyCodes(d, p)[0] === 'ride');
  const t = town(undefined, start, { keepsDaily: true });
  t.wait(1);
  assert.equal(told(t.sent).tasks[0].code, 'ride');
  ride(t);
  ride(t);
  const paid = t.stored.filter((c) => c.rows.some((r) => r.key.endsWith(':p:0@p')));
  assert.equal(paid.length, 1);
  assert.deepEqual(paid[0].daily!.tasks[0], { slot: 0, code: 'ride', done: 1, paid: true });
  assert.equal(told(t.sent).tasks[0].paid, true);
  for (const e of t.sent) playEvent.parse(e);

  const after = town(undefined, start, { keepsDaily: true });
  after.play.leave(1);
  assert.equal(after.play.join(1, 'p', after.car, saved(paid[0].daily)), true);
  after.wait(1);
  ride(after);
  assert.equal(paidFor(after.stored, 'p', 0).length, 0, 'paid again after a restart');

  const without = town(undefined, start);
  ride(without);
  assert.ok(without.stored.every((c) => !c.daily && c.rows.every((r) => !r.key.startsWith('daily:'))));
  assert.ok(without.sent.every((e) => e.type !== 'daily'));
});

test('in the game: the mahalla’s task pays who reaches it and each helper, here or back later, once', () => {
  const mahalla = mahallaOf(5, 25);
  const start = shared('mahalla-jobs', mahalla, false);
  const today = tashkentDay(start);
  const goal = sharedGoal('mahalla-jobs', 3);
  const deed = { building: 'a', owner: 'p', price: 500_000, boughtAt: START, collectedAt: start };
  const t = town(undefined, start, {
    buildings: [house('a', 0)],
    deeds: [deed],
    keepsDaily: true,
    dailyTotals: { day: today, totals: { [mahalla]: goal - 1 }, players: { [mahalla]: 3 } },
  });
  const helped: DailyState = {
    day: today,
    mahalla,
    tasks: [
      { slot: 0, code: 'ride', done: 0, paid: false },
      { slot: 1, code: 'bus', done: 0, paid: false },
      { slot: 2, code: 'mahalla-jobs', done: 4, paid: false },
    ],
  };
  t.play.join(2, 'q', { ...t.car }, saved(helped));
  t.wait(1);
  assert.equal(paidFor(t.stored, 'q', 2).length, 0, 'one job short');
  ride(t);
  t.play.join(3, 'r', { ...t.car }, saved(helped));
  t.wait(1);
  for (const p of ['p', 'q', 'r']) assert.equal(paidFor(t.stored, p, 2).length, 1, p);
  t.play.leave(3);
  t.play.join(3, 'r', { ...t.car }, saved(helped));
  t.wait(1);
  assert.equal(paidFor(t.stored, 'r', 2).length, 1, 'paid again on coming back');
});

test('in the game: a street race counts, and midnight brings the next day’s tasks', () => {
  const start = shared('mahalla-jobs', CITY, false);
  const t = town(undefined, start, { keepsDaily: true });
  t.wait(1);
  t.play.finished({ player: 'p', race: 'x', place: 1, entrants: 1 }, t.at());
  assert.equal(told(t.sent).tasks[2].mine, 1);

  const night = town(undefined, Date.parse('2027-05-04T00:00:00+05:00') - 2000, { keepsDaily: true });
  night.wait(1);
  const first = told(night.sent).day;
  night.wait(3);
  assert.equal(told(night.sent).day, first + 1);
});
