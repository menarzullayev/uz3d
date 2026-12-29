import assert from 'node:assert/strict';
import { test } from 'node:test';
import { offered, opensAtStart } from '../../src/ui/front.ts';

const now = 1_800_000_000_000;

test('the menu stands before the game at a plain address', () => {
  assert.equal(opensAtStart('', null, now), true);
  assert.equal(opensAtStart('?tier=low&lang=ru', null, now), true);
});

test("a developer's address goes straight in", () => {
  for (const search of ['?still', '?debug', '?play', '?world=prototype', '?lang=uz&debug=1'])
    assert.equal(opensAtStart(search, null, now), false, search);
  assert.equal(opensAtStart('?world=tiles', null, now), true);
});

test('whoever was playing in the last ten minutes comes back to the game, not to the menu', () => {
  assert.equal(opensAtStart('', String(now - 60_000), now), false);
  assert.equal(opensAtStart('', String(now - 11 * 60_000), now), true);
  assert.equal(opensAtStart('', 'rubbish', now), true);
});

test('a newcomer gets only the way in; the rest is offered after the first pay, when it is there', () => {
  const modes = {
    list: () => [
      { id: 'taxi' as const, open: true },
      { id: 'race' as const, open: true },
    ],
    start() {},
  };
  const garage = {
    list: () => [{ key: 'cobalt' as never, name: 'Cobalt' }],
    current: () => 'cobalt' as never,
    choose() {},
  };
  assert.deepEqual(offered(false, modes, garage), { modes: [], cars: [], settings: false });
  assert.deepEqual(offered(true, undefined, undefined), { modes: [], cars: [], settings: true });
  assert.deepEqual(offered(true, modes, garage), {
    modes: [{ id: 'taxi', open: true }],
    cars: [{ key: 'cobalt', name: 'Cobalt' }],
    settings: true,
  });
});
