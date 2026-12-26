import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inOrder } from '../src/index.ts';

const names = (l: { name: string; after?: string[] }[]) => inOrder(l).map((f) => f.name);

test('features start after the ones they need and otherwise keep their place', () => {
  assert.deepEqual(
    names([{ name: 'ui' }, { name: 'net', after: ['cars'] }, { name: 'cars', after: ['world'] }, { name: 'world' }]),
    ['ui', 'world', 'cars', 'net'],
  );
  assert.deepEqual(names([]), []);
});
test('a missing, doubled or circular need is an error that names it', () => {
  assert.throws(() => names([{ name: 'a', after: ['b'] }]), /"a" needs "b"/);
  assert.throws(() => names([{ name: 'a' }, { name: 'a' }]), /same name/);
  assert.throws(
    () =>
      names([
        { name: 'a', after: ['b'] },
        { name: 'b', after: ['a'] },
      ]),
    /a > b > a/,
  );
});
