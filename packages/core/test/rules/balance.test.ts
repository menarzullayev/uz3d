import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guessJob, simulate } from '../../src/rules/balance.ts';
import { TARIFF } from '../../src/rules/index.ts';

const house = (i: number, side: number) => ({
  id: `h${i}`,
  outline: [i * 50, 0, i * 50 + side, 0, i * 50 + side, side, i * 50, side],
  height: 6,
});
const buildings = [house(1, 5), house(2, 10), house(3, 20), house(4, 40)];

test('money is neither made nor lost outside the world accounts, and nobody owes', () => {
  const r = simulate({ players: 200, days: 30, seed: 3, buildings });
  let sum = 0;
  for (const [account, balance] of r.book.balances) {
    sum += balance;
    if (!account.startsWith('world:')) assert.ok(balance >= 0, account);
  }
  assert.equal(sum, 0);
  const supply = r.snapshots.at(-1)!.supply;
  assert.equal(
    supply,
    Object.values(r.flow).reduce((a, b) => a + b, 0),
  );
  assert.ok(supply > 0 && r.deeds > 0);
});

test('the same seed gives the same economy', () => {
  const once = () => simulate({ players: 50, days: 10, seed: 9, buildings });
  assert.deepEqual(once().snapshots, once().snapshots);
});

test('a guessed job pays at least the least fare, a race only with a medal', () => {
  let seed = 4;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 100; i++) {
    for (const kind of ['taxi', 'delivery', 'bus'] as const) {
      const least = kind === 'delivery' ? TARIFF.delivery.minimum * 0.6 : TARIFF[kind].minimum;
      assert.ok(guessJob(kind, random(), random).earned >= least);
    }
  }
  assert.equal(guessJob('race', 0, random).earned, 0);
  assert.ok(guessJob('race', 1, random).earned > 0);
});

test('the tuned economy: the jobs pay alike for an hour, and what places bring stays below what work pays', () => {
  const r = simulate({ players: 300, days: 90, seed: 2, buildings });
  for (const kind of ['delivery', 'bus'] as const) {
    const ratio = r.perHour[kind] / r.perHour.taxi;
    assert.ok(ratio > 0.7 && ratio < 1.25, `${kind} pays ${ratio.toFixed(2)} of a taxi`);
  }
  assert.ok(r.perHour.race < r.perHour.taxi, 'a race is for fun, not for a living');
  // Every player of the made-up town puts everything into buildings and a business in each as soon as it is paid for.
  assert.ok(r.last.trade > 0, 'businesses are run');
  const places = r.last.rent + r.last.trade;
  assert.ok(places < r.last.work, `rent ${r.last.rent}, trade ${r.last.trade}, work ${r.last.work}`);
});
