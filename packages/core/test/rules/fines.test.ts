// Fines for the road: taken once, never below nothing, never more in a day than the cap, none from a newcomer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createFines,
  FINE_KINDS,
  FINES,
  newBook,
  type Offence,
  openWallet,
  worldAccount,
} from '../../src/rules/index.ts';
import { DAY, market, START } from './market.ts';

const AGAIN = FINES.againMs;
/** Experience of somebody long past the first hour. */
const OLD = FINES.newcomerXp;

function driver(balance: number) {
  const book = newBook();
  openWallet(book, 'p', balance);
  const fines = createFines(book);
  const fine = (offence: Offence, now: number, xp: number = OLD) => fines('p', offence, now, xp);
  return { book, fine, left: () => book.balances.get('p')! };
}

test('one offence is fined once, and what it costs goes to the world, not away', () => {
  const d = driver(100_000);
  assert.equal(d.fine({ kind: 'red-light' }, START)?.amount, FINES['red-light']);
  assert.equal(d.fine({ kind: 'red-light' }, START), undefined, 'told twice');
  assert.equal(d.fine({ kind: 'red-light' }, START + AGAIN - 1), undefined, 'still the same one');
  assert.equal(d.fine({ kind: 'wrong-way' }, START + 1)?.amount, FINES['wrong-way'], 'another kind');
  assert.equal(d.fine({ kind: 'red-light' }, START + AGAIN)?.amount, FINES['red-light']);
  const taken = 2 * FINES['red-light'] + FINES['wrong-way'];
  assert.equal(d.left(), 100_000 - taken);
  assert.equal(d.book.balances.get(worldAccount('fine')), taken);
});

test('speeding counts only well over the limit', () => {
  const d = driver(100_000);
  assert.equal(d.fine({ kind: 'speed', speed: 12.5, limit: 10 }, START), undefined);
  assert.equal(d.fine({ kind: 'speed' }, START), undefined, 'no numbers, no fine');
  assert.equal(d.fine({ kind: 'speed', speed: 12.6, limit: 10 }, START)?.amount, FINES.speed);
});

test('what a push by somebody else caused is not fined, and says nothing', () => {
  const d = driver(100_000);
  assert.equal(d.fine({ kind: 'wrong-way', pushed: true }, START), undefined);
  assert.equal(d.left(), 100_000);
});

test('a newcomer is told and pays nothing', () => {
  const d = driver(100_000);
  assert.deepEqual(d.fine({ kind: 'red-light' }, START, OLD - 1), { amount: 0, rows: [], hint: true });
  assert.equal(d.left(), 100_000);
});

test('no fine is more than about a tenth of an hour of the worst paid driving', () => {
  for (const kind of FINE_KINDS) assert.ok(FINES[kind] <= 15_000, kind);
});

test('a wallet never goes below nothing', () => {
  const d = driver(5000);
  assert.equal(d.fine({ kind: 'wrong-way' }, START)?.amount, 5000);
  assert.deepEqual(d.fine({ kind: 'wrong-way' }, START + AGAIN), { amount: 0, rows: [] });
  assert.equal(d.left(), 0);
});

test('a day costs no more than the cap, and the next day counts anew', () => {
  const d = driver(1_000_000);
  let taken = 0;
  for (let i = 0; i < 20; i++) taken += d.fine({ kind: 'wrong-way' }, START + i * AGAIN)!.amount;
  assert.equal(taken, FINES.perDay);
  assert.equal(d.fine({ kind: 'wrong-way' }, START + DAY)?.amount, FINES['wrong-way']);
});

test('in the game the fine is told, written down, and not forgotten by joining again', () => {
  const m = market(1_000_000);
  let at = START;
  const offend = () => m.play.fine(1, { kind: 'wrong-way' }, (at += AGAIN));
  const join = () => {
    m.play.leave(1);
    m.play.join(1, 'p1', m.cars[0], { balance: 1_000_000, progress: { xp: OLD, day: 0, today: {} } });
  };
  assert.deepEqual(m.hear(1, offend), [{ type: 'fine', kind: 'wrong-way', amount: 0, hint: true }]);
  join();
  const from = m.stored.length;
  assert.deepEqual(m.hear(1, offend), [
    { type: 'money', delta: -FINES['wrong-way'], balance: 1_000_000 - FINES['wrong-way'], reason: 'fine' },
    { type: 'fine', kind: 'wrong-way', amount: FINES['wrong-way'] },
  ]);
  assert.equal(m.stored.length, from + 1);
  for (let i = 0; i < 10; i++) offend();
  join();
  assert.deepEqual(m.hear(1, offend), [{ type: 'fine', kind: 'wrong-way', amount: 0 }]);
  m.play.fine(9, { kind: 'red-light' }, at); // nobody there
});

test('what was taken before a restart still counts against the day, and not against the next', () => {
  const book = newBook();
  openWallet(book, 'p', 1_000_000);
  const fines = createFines(book);
  fines.carry('p', { amount: FINES.perDay - 5000, at: START });
  assert.equal(fines('p', { kind: 'red-light' }, START, OLD)?.amount, 5000);
  assert.equal(fines('p', { kind: 'wrong-way' }, START + 1, OLD)?.amount, 0, 'the cap is full');
  // Coming back without a restart: what is counted here stands, whatever is carried in again.
  fines.carry('p', { amount: 1000, at: START + 2 });
  assert.equal(fines('p', { kind: 'red-light' }, START + AGAIN, OLD)?.amount, 0);
  assert.equal(fines('p', { kind: 'red-light' }, START + DAY, OLD)?.amount, FINES['red-light']);
});

test('a full day carried in does not close the next, when the first offence comes after midnight', () => {
  const book = newBook();
  openWallet(book, 'p', 1_000_000);
  const fines = createFines(book);
  fines.carry('p', { amount: FINES.perDay, at: START });
  assert.equal(fines('p', { kind: 'red-light' }, START + DAY, OLD)?.amount, FINES['red-light']);
});
