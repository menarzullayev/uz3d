// Fines for the road: taken once, never below nothing, never more in a day than the cap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFines, FINES, newBook, openWallet, worldAccount } from '../../src/rules/index.ts';
import { DAY, market, START } from './market.ts';

const AGAIN = FINES.againMs;

function driver(balance: number) {
  const book = newBook();
  openWallet(book, 'p', balance);
  const fine = createFines(book);
  return { book, fine, left: () => book.balances.get('p')! };
}

test('one offence is fined once, and what it costs goes to the world, not away', () => {
  const d = driver(100_000);
  assert.equal(d.fine('p', { kind: 'red-light' }, START)?.amount, FINES['red-light']);
  assert.equal(d.fine('p', { kind: 'red-light' }, START), undefined, 'told twice');
  assert.equal(d.fine('p', { kind: 'red-light' }, START + AGAIN - 1), undefined, 'still the same one');
  assert.equal(d.fine('p', { kind: 'wrong-way' }, START + 1)?.amount, FINES['wrong-way'], 'another kind');
  assert.equal(d.fine('p', { kind: 'red-light' }, START + AGAIN)?.amount, FINES['red-light']);
  const taken = 2 * FINES['red-light'] + FINES['wrong-way'];
  assert.equal(d.left(), 100_000 - taken);
  assert.equal(d.book.balances.get(worldAccount('fine')), taken);
});

test('speeding costs more when it is far over the limit', () => {
  const d = driver(100_000);
  assert.equal(d.fine('p', { kind: 'speed', speed: 14, limit: 10 }, START)?.amount, FINES.speed);
  assert.equal(d.fine('p', { kind: 'speed', speed: 15, limit: 10 }, START + AGAIN)?.amount, FINES.grave);
  assert.equal(d.fine('p', { kind: 'speed' }, START + 2 * AGAIN)?.amount, FINES.speed, 'no numbers: the lesser');
});

test('a wallet never goes below nothing', () => {
  const d = driver(5000);
  assert.equal(d.fine('p', { kind: 'wrong-way' }, START)?.amount, 5000);
  assert.deepEqual(d.fine('p', { kind: 'wrong-way' }, START + AGAIN), { amount: 0, rows: [] });
  assert.equal(d.left(), 0);
});

test('a day costs no more than the cap, and the next day counts anew', () => {
  const d = driver(1_000_000);
  let taken = 0;
  for (let i = 0; i < 20; i++) taken += d.fine('p', { kind: 'wrong-way' }, START + i * AGAIN)!.amount;
  assert.equal(taken, FINES.perDay);
  assert.equal(d.fine('p', { kind: 'wrong-way' }, START + DAY)?.amount, FINES['wrong-way']);
});

test('in the game the fine is told, written down, and not forgotten by joining again', () => {
  const m = market(1_000_000);
  const from = m.stored.length;
  let at = START;
  const offend = () => m.play.fine(1, { kind: 'wrong-way' }, (at += AGAIN));
  const events = m.hear(1, offend);
  assert.deepEqual(events, [
    { type: 'money', delta: -FINES['wrong-way'], balance: 1_000_000 - FINES['wrong-way'], reason: 'fine' },
    { type: 'fine', kind: 'wrong-way', amount: FINES['wrong-way'] },
  ]);
  assert.equal(m.stored.length, from + 1);
  for (let i = 0; i < 10; i++) offend();
  m.play.leave(1);
  m.play.join(1, 'p1', m.cars[0], { balance: 500_000, progress: { xp: 0, day: 0, today: {} } });
  assert.deepEqual(m.hear(1, offend), [{ type: 'fine', kind: 'wrong-way', amount: 0 }]);
  m.play.fine(9, { kind: 'speed' }, at); // nobody there
});
