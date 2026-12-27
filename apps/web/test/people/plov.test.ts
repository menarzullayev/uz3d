import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isKey } from '../../../../packages/i18n/src/index.ts';
import { mixed, type Pot, put, STEPS, verdict } from '../../src/people/plov-window.ts';

test('only what the pot needs next goes in; the rest is counted', () => {
  let pot: Pot = { done: 0, mistakes: 0 };
  pot = put(pot, 'rice');
  assert.deepEqual(pot, { done: 0, mistakes: 1 });
  for (const step of STEPS) pot = put(pot, step);
  assert.deepEqual(pot, { done: STEPS.length, mistakes: 1 });
  // A full pot takes nothing more.
  assert.equal(put(pot, 'oil').done, STEPS.length);
});

test('the fewer mistakes, the better the plov', () => {
  assert.deepEqual([0, 1, 2, 3, 20].map(verdict), ['great', 'good', 'good', 'poor', 'poor']);
});

test('every step has its button and its riddle, and no button is lost in the mixing', () => {
  for (const step of STEPS) assert.ok(isKey(`plov.${step}`) && isKey(`plov.ask.${step}`), step);
  for (const word of ['title', 'wrong', 'great', 'good', 'poor']) assert.ok(isKey(`plov.${word}`), word);
  for (const r of [0, 0.3, 0.999]) assert.deepEqual(mixed(() => r).sort(), [...STEPS].sort());
});
