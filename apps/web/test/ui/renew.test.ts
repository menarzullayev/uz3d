import assert from 'node:assert/strict';
import test from 'node:test';
import { createRenewal } from '../../src/ui/renew.ts';

const setup = (items = new Map<string, string>()) => {
  const seen = { said: 0, reloaded: 0 };
  const renewal = createRenewal(
    () => seen.said++,
    () => seen.reloaded++,
    () => ({ getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v) }),
  );
  return { seen, renewal, items };
};
const still = () => true;
const moving = () => false;

test('the same city, or a version not known yet, changes nothing', () => {
  const { seen, renewal } = setup();
  renewal('a', 'a', still, 100);
  renewal(undefined, 'a', still, 100);
  renewal('b', undefined, still, 100);
  assert.deepEqual(seen, { said: 0, reloaded: 0 });
});

test('a newer city is said, and a player who stands still is reloaded once the line was read', () => {
  const { seen, renewal } = setup();
  renewal('b', 'a', still, 1);
  renewal('b', 'a', still, 1);
  assert.deepEqual(seen, { said: 1, reloaded: 0 });
  renewal('b', 'a', still, 3);
  renewal('b', 'a', still, 3);
  assert.deepEqual(seen, { said: 1, reloaded: 1 });
});

test('one who keeps going is reloaded after a minute', () => {
  const { seen, renewal } = setup();
  renewal('b', 'a', moving, 59);
  assert.equal(seen.reloaded, 0);
  renewal('b', 'a', moving, 1);
  assert.equal(seen.reloaded, 1);
});

test('once for a version: the old city from a CDN does not reload again, a newer one does', () => {
  const first = setup();
  first.renewal('b', 'a', still, 10);
  const again = setup(first.items);
  again.renewal('b', 'a', still, 10);
  assert.deepEqual(again.seen, { said: 0, reloaded: 0 });
  again.renewal('c', 'a', still, 10);
  assert.deepEqual(again.seen, { said: 1, reloaded: 1 });
});

test('where nothing can be kept, nothing is reloaded', () => {
  let reloaded = 0;
  const renewal = createRenewal(
    () => {},
    () => reloaded++,
    () => {
      throw new Error('no storage');
    },
  );
  renewal('b', 'a', still, 100);
  assert.equal(reloaded, 0);
});
