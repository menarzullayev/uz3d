// A business: opened in an owned building, supplied, staffed, collected; limited when left alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUSINESS, hireFee, type PlayCommand, TRADE, takings } from '../../src/rules/index.ts';
import { market, START } from './market.ts';

const HOUR = 3_600_000;
const shop = BUSINESS.teahouse;
const open: PlayCommand = { type: 'business', do: 'open', building: 'a', kind: 'teahouse' };
const supply: PlayCommand = { type: 'business', do: 'supply', building: 'a', hours: TRADE.order };
const staff: PlayCommand = { type: 'business', do: 'hire', building: 'a' };
const collect: PlayCommand = { type: 'property', do: 'collect' };

/** Player 1 owns house a, bought at the start, with a teahouse in it. */
function owner() {
  const m = market(100_000_000, [], true);
  m.buy(1, 'a');
  m.say(1, open);
  /** The takings alone: rent is taken in the same collect. */
  const till = () => m.of(m.say(1, { type: 'property', do: 'look' }), 'business').till;
  return { ...m, till };
}

test('only the owner of a building opens one business in it, and pays for it', () => {
  const m = market(100_000_000, [], true);
  assert.equal(m.refused(1, open), 'not-yours');
  m.buy(1, 'a');
  assert.equal(m.refused(2, open), 'not-yours');
  const before = m.balanceOf(1);
  assert.equal(m.of(m.say(1, open), 'business').kind, 'teahouse');
  assert.equal(m.balanceOf(1), before - shop.setup);
  assert.equal(m.refused(1, open), 'has-business');
  assert.equal(m.stored.at(-1)!.deed!.business!.kind, 'teahouse');
});

test('it earns only while supplied, for a day at most, and idle time is not made up', () => {
  const m = owner();
  m.pass(10 * HOUR);
  assert.equal(m.till(), 0, 'no supplies');
  const before = m.balanceOf(1);
  m.say(1, supply);
  assert.equal(m.balanceOf(1), before - TRADE.order * shop.supplies);
  m.pass(HOUR - 1);
  assert.equal(m.till(), 0, 'whole hours only');
  m.pass(1);
  assert.equal(m.till(), takings('teahouse', 0));
  m.say(1, supply);
  m.pass(1); // the same order twice in one millisecond is taken for one
  assert.equal(m.refused(1, supply), undefined, 'one hour fits again');
  assert.equal(m.refused(1, supply), 'too-much');
  m.pass(100 * HOUR);
  assert.equal(m.till(), TRADE.keep * takings('teahouse', 0), 'a day at most');
});

test('an order is never more than was offered, even when more room has opened since', () => {
  const m = owner();
  m.say(1, supply);
  m.pass(10 * HOUR);
  const before = m.balanceOf(1);
  m.say(1, { ...supply, hours: 8 } as PlayCommand);
  assert.equal(m.balanceOf(1), before - 8 * shop.supplies);
});

test('a full till stands idle: not even a part of an hour of that is made up', () => {
  const m = owner();
  m.say(1, supply);
  m.pass(1);
  m.say(1, supply);
  m.pass((TRADE.keep + 1) * HOUR - 60_000);
  m.say(1, collect);
  m.pass(60_000);
  assert.equal(m.till(), 0);
  m.pass(HOUR);
  assert.equal(m.till(), takings('teahouse', 0));
});

test('collecting pays the till once, with the rent, and empties it', () => {
  const m = owner();
  m.say(1, supply);
  m.pass(5 * HOUR);
  const before = m.balanceOf(1);
  const events = m.say(1, collect);
  const money = events.flatMap((e) => (e.type === 'money' ? [[e.reason, e.delta]] : []));
  assert.deepEqual(money.at(-1), ['business', 5 * takings('teahouse', 0)]);
  assert.equal(m.balanceOf(1), before + money.reduce((sum, [, d]) => sum + (d as number), 0));
  assert.equal(m.till(), 0);
  assert.equal(m.refused(1, collect), 'nothing-due');
});

test('three hands may be hired, each for a fee, and each raises the takings', () => {
  const m = owner();
  const before = m.balanceOf(1);
  for (let i = 0; i < TRADE.hands; i++) m.say(1, staff);
  assert.equal(m.balanceOf(1), before - TRADE.hands * hireFee('teahouse'));
  assert.equal(m.refused(1, staff), 'too-much');
  m.say(1, supply);
  m.pass(HOUR);
  assert.equal(m.till(), takings('teahouse', TRADE.hands));
  assert.ok(takings('teahouse', 3) > takings('teahouse', 0));
});

test('selling the building pays what waits in the till and ends the business', () => {
  const m = owner();
  m.say(1, supply);
  m.pass(3 * HOUR);
  const events = m.say(1, { type: 'property', do: 'sell', building: 'a' });
  const paid = events.flatMap((e) => (e.type === 'money' && e.reason === 'business' ? [e.delta] : []));
  assert.deepEqual(paid, [3 * takings('teahouse', 0)]);
  m.buy(1, 'a');
  assert.equal(m.refused(1, supply), 'no-business');
});

test('supplies cost less than the takings bring, for every kind', () => {
  for (const [kind, b] of Object.entries(BUSINESS)) {
    assert.ok(takings(kind as keyof typeof BUSINESS, 0) > b.supplies);
  }
});

test('an account whose business could not be kept may not open one', () => {
  const deed = { building: 'a', owner: 'p1', price: 500_000, boughtAt: START, collectedAt: START };
  assert.equal(market(100_000_000, [deed]).refused(1, open), 'not-yet');
  assert.equal(market(100_000_000, [deed], true).refused(1, open), undefined);
});

test('one owner runs three businesses at most, however many buildings they hold', () => {
  const deed = (building: string) => ({ building, owner: 'p1', price: 500_000, boughtAt: START, collectedAt: START });
  const m = market(100_000_000, ['a', 'b', 'c', 'd'].map(deed), true);
  const at = (building: string) => ({ ...open, building }) as PlayCommand;
  for (const id of ['a', 'b', 'c']) assert.equal(m.refused(1, at(id)), undefined);
  const before = m.balanceOf(1);
  assert.equal(m.refused(1, at('d')), 'too-many');
  assert.equal(m.balanceOf(1), before);
  // Selling one makes room, and the card is told how many are left.
  assert.equal(m.of(m.say(1, { type: 'property', do: 'sell', building: 'a' }), 'estate').businesses, 2);
  assert.equal(m.refused(1, at('d')), undefined);
});
