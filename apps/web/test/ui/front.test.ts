import assert from 'node:assert/strict';
import { test } from 'node:test';
import { offered, opensAtStart, showroom } from '../../src/ui/front.ts';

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
  assert.deepEqual(offered(false, modes, garage), { hello: undefined, modes: [], cars: [], settings: false });
  assert.deepEqual(offered(true, undefined, undefined), { hello: undefined, modes: [], cars: [], settings: true });
  assert.deepEqual(offered(true, modes, garage), {
    hello: undefined,
    modes: [
      { id: 'taxi', open: true },
      { id: 'race', open: true },
    ],
    cars: [{ key: 'cobalt', name: 'Cobalt' }],
    settings: true,
  });
});

test('whoever has a level is greeted by it, a newcomer is not', () => {
  const me = { name: 'Aziz', level: 3, balance: 1200 };
  assert.deepEqual(offered(true, undefined, undefined, me).hello, me);
  assert.equal(offered(false, undefined, undefined, me).hello, undefined);
  assert.equal(offered(true, undefined, undefined, {}).hello, undefined);
});

test("the camera stands at the car's front quarter, and the car keeps clear of the menu", () => {
  const car = { x: 10, y: 2, z: -5 };
  for (const yaw of [0, 1.3, 3.1])
    for (const aspect of [16 / 9, 800 / 360, 390 / 844, 320 / 568]) {
      const wide = aspect > 1;
      const { from, at } = showroom(car, yaw, aspect, 0);
      const ahead = (from.x - car.x) * Math.sin(yaw) + (from.z - car.z) * Math.cos(yaw);
      assert.ok(ahead > 0, 'in front of the car');
      const far = Math.hypot(from.x - car.x, from.z - car.z);
      assert.ok(far > 4.5 && far < 10, `${far} m`);
      assert.ok(from.y - car.y < 2, 'low');
      // where the car falls on the screen: to the right of the middle on a wide one, above it on a tall one
      const f = [at.x - from.x, at.z - from.z];
      const right = [-f[1], f[0]];
      const side = (car.x - at.x) * right[0] + (car.z - at.z) * right[1];
      if (wide) assert.ok(side > 0, 'right of the middle');
      else assert.ok(at.y < car.y, 'above the middle');
    }
});
