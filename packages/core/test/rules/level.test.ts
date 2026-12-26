import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gainXp, levelOf, MAX_LEVEL, newProgress, tashkentDay, xpFor } from '../../src/rules/index.ts';

test('every level starts exactly at its experience', () => {
  assert.equal(levelOf(0), 1);
  for (let level = 2; level <= MAX_LEVEL; level++) {
    assert.equal(levelOf(xpFor(level)), level);
    assert.equal(levelOf(xpFor(level) - 1), level - 1);
  }
  assert.equal(levelOf(xpFor(MAX_LEVEL) * 100), MAX_LEVEL);
});

const taxi = { code: 'taxi', amount: 40, dailyCap: 100 };
/** 19:00 UTC is midnight in Tashkent. */
const midnight = Date.UTC(2027, 2, 9, 19);

test('the daily cap holds until midnight in Tashkent', () => {
  assert.equal(tashkentDay(midnight) - tashkentDay(midnight - 1), 1);
  const p = newProgress();
  assert.equal(gainXp(p, taxi, midnight - 3000), 40);
  assert.equal(gainXp(p, taxi, midnight - 2000), 40);
  assert.equal(gainXp(p, taxi, midnight - 1000), 20);
  assert.equal(gainXp(p, taxi, midnight - 1), 0);
  assert.equal(gainXp(p, { code: 'other', amount: 7 }, midnight - 1), 7, 'another rule has its own cap');
  assert.equal(gainXp(p, taxi, midnight), 40);
  assert.equal(p.xp, 147);
  // A clock that steps back does not open the day again.
  gainXp(p, taxi, midnight, 60);
  assert.equal(gainXp(p, taxi, midnight - 1), 0);
});

test('experience is never taken away or made of fractions', () => {
  for (const bad of [-1, 0.5, Number.NaN]) assert.throws(() => gainXp(newProgress(), taxi, midnight, bad));
});
