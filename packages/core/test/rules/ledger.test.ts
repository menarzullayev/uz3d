import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  type Book,
  isWorld,
  newBook,
  openWallet,
  operationKey,
  post,
  REASONS,
  transfer,
  worldAccount,
} from '../../src/rules/index.ts';

const total = (book: Book) => [...book.balances.values()].reduce((a, b) => a + b, 0);
const book = (wallets: Record<string, number> = {}) => {
  const b = newBook();
  for (const [id, balance] of Object.entries(wallets)) openWallet(b, id, balance);
  return b;
};

test('reasons are exactly those of game.wallet_entry', () => {
  const model = readFileSync(new URL('../../../../db/model/06-oyin.er', import.meta.url), 'utf8');
  const column = /^table wallet_entry [\s\S]*?reason enum\(([^)]+)\)/m.exec(model);
  assert.ok(column);
  assert.deepEqual(column[1].split(','), [...REASONS]);
});

test('money is moved, never made or lost, over thousands of random operations', () => {
  const b = book({ a: 0, b: 0, c: 0 });
  let seed = 1;
  const next = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const accounts = ['a', 'b', 'c', worldAccount('taxi'), worldAccount('fine')];
  let done = 0;
  for (let i = 0; i < 10_000; i++) {
    const posted = transfer(b, `k${i}`, 'taxi', accounts[next(5)], accounts[next(5)], 1 + next(1000));
    if (posted.ok) done++;
    assert.equal(total(b), 0);
  }
  assert.ok(done > 3000, `${done}`);
  for (const [id, balance] of b.balances) assert.ok(isWorld(id) || balance >= 0, `${id} ${balance}`);
});

test('a key is applied once', () => {
  const b = book({ a: 0 });
  assert.equal(transfer(b, 'job:1', 'taxi', worldAccount('taxi'), 'a', 500).ok, true);
  assert.deepEqual(transfer(b, 'job:1', 'taxi', worldAccount('taxi'), 'a', 500), { ok: false, why: 'duplicate' });
  assert.equal(b.balances.get('a'), 500);
});

test('a wallet can be emptied but not overdrawn', () => {
  const b = book({ a: 100, b: 0 });
  assert.deepEqual(transfer(b, '1', 'gift', 'a', 'b', 101), { ok: false, why: 'not-enough' });
  assert.equal(transfer(b, '2', 'gift', 'a', 'b', 100).ok, true);
  assert.equal(b.balances.get('a'), 0);
  assert.deepEqual(transfer(b, '3', 'gift', 'a', 'b', 1), { ok: false, why: 'not-enough' });
});

test('a refused operation changes nothing and may be tried again with the same key', () => {
  const b = book({ a: 100, b: 0 });
  const cases: [[string, number][], string][] = [
    [[['a', -1]], 'unbalanced'],
    [[], 'unbalanced'],
    [
      [
        ['a', -1],
        ['b', 2],
      ],
      'unbalanced',
    ],
    [
      [
        ['a', -1],
        ['a', 1],
      ],
      'bad-amount',
    ],
    [
      [
        ['a', 0],
        ['b', 0],
      ],
      'bad-amount',
    ],
    [
      [
        ['a', -0.5],
        ['b', 0.5],
      ],
      'bad-amount',
    ],
    [
      [
        ['a', Number.NaN],
        ['b', 1],
      ],
      'bad-amount',
    ],
    [
      [
        [worldAccount('admin'), -(2 ** 53)],
        ['b', 2 ** 53],
      ],
      'bad-amount',
    ],
    [
      [
        ['b', 50],
        ['a', -200],
        [worldAccount('sale'), 150],
      ],
      'not-enough',
    ],
    [
      [
        ['a', -1],
        ['nobody', 1],
      ],
      'unknown-account',
    ],
  ];
  for (const [lines, why] of cases) {
    assert.deepEqual(post(b, { key: 'k', reason: 'sale', lines }), { ok: false, why }, JSON.stringify(lines));
    assert.deepEqual(
      [...b.balances],
      [
        ['a', 100],
        ['b', 0],
      ],
    );
  }
  assert.equal(transfer(b, 'k', 'sale', 'a', 'b', 1).ok, true);
});

test('transfer never runs backwards', () => {
  const b = book({ a: 100, b: 100 });
  for (const amount of [-1, 0, Number.NaN, 1.5])
    assert.deepEqual(transfer(b, `${amount}`, 'gift', 'a', 'b', amount), { ok: false, why: 'bad-amount' });
});

test('rows carry what game.wallet_entry needs', () => {
  const b = book({ a: 1000 });
  const posted = transfer(b, 'fine:7', 'fine', 'a', worldAccount('fine'), 300, '7');
  assert.ok(posted.ok);
  assert.deepEqual(posted.rows[0], {
    account: 'a',
    delta: -300,
    balance: 700,
    reason: 'fine',
    ref: '7',
    key: 'fine:7@a',
  });
  assert.equal(operationKey(posted.rows[0].key), 'fine:7');
});

test('the two sides of a gift can both be stored: every row has its own key', () => {
  const b = book({ a: 10, b: 0 });
  const posted = transfer(b, 'gift:1', 'gift', 'a', 'b', 10);
  assert.ok(posted.ok);
  assert.equal(new Set(posted.rows.map((r) => r.key)).size, 2);
});

test('a wallet is opened once, with a whole amount of zero or more', () => {
  const b = book({ a: 5 });
  assert.throws(() => openWallet(b, 'a'));
  assert.throws(() => openWallet(b, worldAccount('taxi')));
  for (const bad of [-1, 0.5, Number.NaN]) assert.throws(() => openWallet(b, `x${bad}`, bad));
});
