import assert from 'node:assert/strict';
import test from 'node:test';
import { chosenQuery, read, withTier, write } from '../../src/ui/settings.ts';

test('the remembered quality is used unless the address names one', () => {
  assert.equal(withTier('', 'low'), '?tier=low');
  assert.equal(withTier('?lang=ru', 'mid'), '?lang=ru&tier=mid');
  assert.equal(withTier('?tier=high', 'low'), undefined);
  assert.equal(withTier('', 'auto'), undefined);
  assert.equal(withTier('', null), undefined);
});

test('a new choice replaces the one in the address, and auto takes it out', () => {
  assert.equal(chosenQuery('?lang=ru&tier=low', 'lang', 'uz'), '?lang=uz&tier=low');
  assert.equal(chosenQuery('?lang=ru&tier=low', 'tier', 'auto'), '?lang=ru');
});

test('a closed storage only forgets', () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get: () => {
      throw new Error('closed');
    },
  });
  write('k', 'v');
  assert.equal(read('k'), null);
});
