// The day's three tasks: the same for a mahalla, each paid once, the shared one to every helper and nobody else.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CITY, createDaily, DAILY, DAILY_CODES, dailyCodes, dailyGoal, type Finished } from '../../src/rules/daily.ts';
import { tashkentDay } from '../../src/rules/level.ts';
import { DAY, START } from './market.ts';

const day = tashkentDay(START);
const HERE = '3:-4';
const codes = dailyCodes(day, HERE);
/** A job that counts for a task. */
const job = (code: (typeof DAILY_CODES)[number]): Finished =>
  code === 'rides' || code === 'five-stars'
    ? { kind: 'taxi', rating: 5 }
    : code === 'buses'
      ? { kind: 'bus' }
      : { kind: 'delivery' };
const money = (rows: { money?: number }[]) => rows.reduce((sum, r) => sum + r.money!, 0);

test('the tasks hang on the date and the mahalla alone, two different of one own and one shared', () => {
  assert.deepEqual(dailyCodes(day, HERE), codes);
  const seen = new Set<string>();
  for (let d = day; d < day + 200; d++) {
    const [a, b, shared] = dailyCodes(d, HERE);
    assert.notEqual(a, b);
    assert.ok(shared.startsWith('mahalla-') && !a.startsWith('mahalla-') && !b.startsWith('mahalla-'));
    for (const c of [a, b, shared]) seen.add(c);
  }
  assert.equal(seen.size, DAILY_CODES.length, 'every task comes up');
});

test('a task of one own is counted to its end and paid once', () => {
  const daily = createDaily();
  const goal = dailyGoal(codes[0], HERE);
  for (let i = 0; i < goal - 1; i++) daily.count('a', HERE, job(codes[0]), START);
  assert.equal(daily.due('a', HERE, START).filter((r) => r.key.endsWith(':0')).length, 0, 'one short is not done');
  daily.count('a', HERE, job(codes[0]), START);
  const paid = daily.due('a', HERE, START).filter((r) => r.key.endsWith(':0'));
  assert.equal(money(paid), DAILY[codes[0]].prize);
  assert.equal(paid[0].key, `daily:${day}:a:0`);
  daily.count('a', HERE, job(codes[0]), START);
  assert.equal(daily.due('a', HERE, START).filter((r) => r.key.endsWith(':0')).length, 0, 'paid twice');
  assert.equal(daily.view('a', HERE, START).tasks[0].done, goal);
});

test('the mahalla does its task together: each helper is paid once, who did nothing is not', () => {
  const daily = createDaily();
  const goal = dailyGoal(codes[2], HERE);
  const shared = (p: string, at = START) => daily.due(p, HERE, at).filter((r) => r.key.endsWith(':2'));
  daily.count('a', HERE, job(codes[2]), START);
  daily.view('idle', HERE, START);
  let reached: string | undefined;
  for (let i = 1; i < goal; i++) reached = daily.count('b', HERE, job(codes[2]), START).reached;
  assert.equal(reached, HERE);
  assert.equal(money(shared('a')), DAILY[codes[2]].prize);
  assert.equal(money(shared('b')), DAILY[codes[2]].prize);
  assert.equal(shared('a').length + shared('idle').length, 0);
  const told = daily.view('a', HERE, START).tasks[2];
  assert.deepEqual([told.done, told.mine, told.of], [goal, 1, goal]);
});

test('the homeless share one task, five times a mahalla’s', () => {
  const [, , code] = dailyCodes(day, CITY);
  assert.equal(dailyGoal(code, CITY), 5 * DAILY[code].of);
});

test('what is done in a day stays in its mahalla, and the next day starts from nothing', () => {
  const daily = createDaily();
  daily.view('a', CITY, START);
  assert.equal(daily.state('a')!.mahalla, CITY);
  daily.view('a', HERE, START); // moved in before doing anything
  assert.equal(daily.state('a')!.mahalla, HERE);
  daily.count('a', HERE, job(codes[2]), START);
  daily.view('a', '9:9', START);
  assert.equal(daily.state('a')!.mahalla, HERE);
  const next = daily.view('a', '9:9', START + DAY);
  assert.equal(next.day, day + 1);
  assert.ok(next.tasks.every((t) => !t.done && !t.paid));
});

test('after a restart nothing is counted or paid again, and the mahalla keeps its total', () => {
  const before = createDaily();
  const goal = dailyGoal(codes[2], HERE);
  for (let i = 0; i < goal; i++) before.count('a', HERE, job(codes[2]), START);
  assert.ok(before.due('a', HERE, START).length > 0);
  before.count('b', HERE, job(codes[2]), START);
  const [a, b] = [before.state('a')!, before.state('b')!];
  const after = createDaily({ day, totals: { [HERE]: goal + 1 } });
  after.join('a', a);
  after.join('b', b);
  assert.equal(after.due('a', HERE, START).length, 0, 'paid again');
  assert.equal(money(after.due('b', HERE, START)), DAILY[codes[2]].prize, 'the helper who was not yet paid');
  assert.equal(after.view('a', HERE, START).tasks[2].done, goal);
  // Coming back without a restart: what is counted here is newer than what was stored.
  after.join('b', { ...b, tasks: b.tasks.map((t) => ({ ...t, paid: false })) });
  assert.equal(after.due('b', HERE, START).length, 0);
});
