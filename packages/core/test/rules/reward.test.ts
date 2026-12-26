import assert from 'node:assert/strict';
import { test } from 'node:test';
import { levelReward, me, newBook, newProgress, openWallet, playEvent, reward, xpFor } from '../../src/rules/index.ts';

const NOW = Date.UTC(2027, 0, 15, 8);
const fresh = () => {
  const book = newBook();
  openWallet(book, 'p');
  return { book, progress: newProgress() };
};
const total = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

test('one thing is paid once: money and experience', () => {
  const { book, progress } = fresh();
  const r = { key: 'taxi:1', player: 'p', reason: 'taxi' as const, money: 12_000, xp: { code: 'taxi', amount: 40 } };
  assert.deepEqual(reward(book, progress, r, NOW), [
    { type: 'money', delta: 12_000, balance: 12_000, reason: 'taxi' },
    { type: 'xp', gained: 40, total: 40 },
  ]);
  assert.deepEqual(reward(book, progress, r, NOW), []);
  assert.deepEqual([book.balances.get('p'), progress.xp, total(book.balances)], [12_000, 40, 0]);
});

test('experience alone is also given once', () => {
  const { book, progress } = fresh();
  const r = { key: 'found:1', player: 'p', reason: 'reward' as const, xp: { code: 'discovery', amount: 25 } };
  reward(book, progress, r, NOW);
  assert.deepEqual(reward(book, progress, r, NOW), []);
  assert.equal(progress.xp, 25);
});

test('passing several levels at once pays each prize once', () => {
  const { book, progress } = fresh();
  const events = reward(
    book,
    progress,
    { key: 'big', player: 'p', reason: 'mission', xp: { code: 'story', amount: xpFor(4) } },
    NOW,
  );
  assert.deepEqual(
    events.flatMap((e) => (e.type === 'level' ? [e.level] : [])),
    [2, 3, 4],
  );
  const prizes = levelReward(2) + levelReward(3) + levelReward(4);
  assert.equal(book.balances.get('p'), prizes);
  // Progress loaded from an older save cannot collect the same prizes again: the ledger remembers.
  reward(book, newProgress(), { key: 'b2', player: 'p', reason: 'mission', xp: { code: 'story', amount: 600 } }, NOW);
  assert.equal(book.balances.get('p'), prizes);
  assert.equal(total(book.balances), 0);
});

test('a bad amount or a closed wallet is a bug, not a silent loss', () => {
  const { book, progress } = fresh();
  assert.throws(() => reward(book, progress, { key: 'a', player: 'p', reason: 'taxi', money: -5 }, NOW));
  assert.throws(() => reward(book, progress, { key: 'b', player: 'q', reason: 'taxi', money: 5 }, NOW));
  assert.equal(book.done.size, 0);
});

test('events fit the messages the client accepts', () => {
  const { book, progress } = fresh();
  const events = reward(
    book,
    progress,
    { key: 'k', player: 'p', reason: 'race', money: 1, xp: { code: 'race', amount: 100 } },
    NOW,
  );
  assert.equal(events.length, 4);
  for (const e of [...events, me(book, progress, 'p')]) assert.deepEqual(playEvent.parse(e), e);
});
