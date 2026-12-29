import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deedLimit, distanceTo, PROPERTY, priceOf, renovationCost, rentDue, resaleOf } from '../../src/rules/index.ts';
import { DAY, house, houses, market, START } from './market.ts';

test('the price grows with the floor area, the floors and nearness to the centre', () => {
  const small = priceOf(house('x', 0, 10));
  const place = 1 + PROPERTY.centreBoost * (1 - Math.hypot(5, 5) / PROPERTY.centreRadius);
  assert.equal(small, Math.round((100 * PROPERTY.perM2 * place) / 1000) * 1000);
  assert.ok(priceOf(house('x', 0, 20)) > 3.9 * small);
  assert.ok(priceOf({ ...house('x', 0), height: 9.6 }) > 2.9 * small);
  assert.equal(priceOf(house('x', 8000, 10)), 10 * 10 * PROPERTY.perM2);
  assert.equal(priceOf(house('x', 8000, 2)), PROPERTY.cheapest);
  assert.equal(distanceTo(house('x', 0).outline, 5, 5), 0);
  assert.equal(distanceTo(house('x', 0).outline, -5, 5), 5);
});

test('one building has one owner, and the price is paid once', () => {
  const m = market();
  const look = m.of(m.say(1, { type: 'property', do: 'look' }), 'building');
  assert.deepEqual([look.id, look.owner, look.price], ['a', 'free', priceOf(houses[0])]);
  const events = m.buy(1, 'a');
  assert.equal(m.of(events, 'money').delta, -look.price);
  assert.equal(m.of(events, 'building').owner, 'mine');
  assert.equal(m.balanceOf(1), 100_000_000 - look.price);
  assert.deepEqual([m.stored.length, m.stored[0].deed!.owner], [1, 'p1']);
  assert.equal(m.refused(1, { type: 'property', do: 'buy', building: 'a' }), 'taken');
  assert.equal(m.refused(2, { type: 'property', do: 'buy', building: 'a' }), 'taken');
  assert.equal(m.of(m.say(2, { type: 'property', do: 'look' }), 'building').owner, 'taken');
  assert.equal(m.refused(2, { type: 'property', do: 'sell', building: 'a' }), 'not-yours');
  assert.equal(m.balanceOf(2), 100_000_000);
});

test('it is bought from in front of it, with enough money, up to the limit of the level', () => {
  const m = market(priceOf(houses[0]) - 1);
  assert.equal(m.refused(1, { type: 'property', do: 'buy', building: 'b' }), 'no-building', 'too far');
  assert.equal(m.refused(1, { type: 'property', do: 'buy', building: 'nothing' }), 'no-building');
  assert.equal(m.refused(1, { type: 'property', do: 'buy', building: 'a' }), 'not-enough');
  assert.deepEqual(m.stored, []);

  const rich = market();
  assert.equal(deedLimit(1), 2);
  for (const [i, id] of ['a', 'b', 'c'].entries()) {
    rich.cars[0].x = i * 100 - 5;
    if (i < 2) rich.buy(1, id);
    else assert.equal(rich.refused(1, { type: 'property', do: 'buy', building: id }), 'too-many');
  }
});

test('renovating costs money, raises the rent three times at most and gives nothing back on sale', () => {
  const unkept = market(undefined, [], false, false);
  unkept.buy(1, 'a');
  assert.equal(unkept.refused(1, { type: 'property', do: 'renovate', building: 'a' }), 'repair-not-yet');
  const m = market();
  const price = priceOf(houses[0]);
  m.buy(1, 'a');
  m.pass(2 * DAY);
  const before = m.of(m.say(1, { type: 'property', do: 'look' }), 'building');
  assert.equal(before.renovate, renovationCost(price));
  const events = m.say(1, { type: 'property', do: 'renovate', building: 'a' });
  assert.deepEqual([m.of(events, 'money').delta, m.of(events, 'money').reason], [-renovationCost(price), 'repair']);
  const after = m.of(events, 'building');
  assert.equal(after.level, 1);
  assert.equal(after.rentPerDay, Math.floor(price * PROPERTY.rentPerDay * 1.1));
  assert.ok(after.due <= before.due && before.due - after.due <= 1, 'what had gathered stays');
  for (const level of [2, 3]) {
    m.pass(1);
    assert.equal(m.of(m.say(1, { type: 'property', do: 'renovate', building: 'a' }), 'building').level, level);
  }
  assert.equal(m.refused(1, { type: 'property', do: 'renovate', building: 'a' }), 'renovated');
  assert.equal(m.refused(2, { type: 'property', do: 'renovate', building: 'a' }), 'not-yours');
  assert.equal(m.of(m.say(1, { type: 'property', do: 'look' }), 'building').renovate, undefined);
  const sold = m.say(1, { type: 'property', do: 'sell', building: 'a' });
  assert.ok(m.of(sold, 'money').delta < resaleOf(price) + before.due * 2, 'what was spent is gone');
});

test('selling makes room under the limit', () => {
  const m = market();
  const stand = (i: number) => {
    m.cars[0].x = i * 100 - 5;
    return ['a', 'b', 'c'][i];
  };
  m.buy(1, stand(0));
  m.buy(1, stand(1));
  m.say(1, { type: 'property', do: 'sell', building: 'a' });
  m.buy(1, stand(2));
  assert.deepEqual(
    m.of(m.say(1, { type: 'me' }), 'estate').owned.map((o) => o.id),
    ['b', 'c'],
  );
});

test('rent gathers with time up to a week and is collected once', () => {
  const m = market();
  m.buy(1, 'a');
  const price = priceOf(houses[0]);
  const perDay = Math.floor(price * PROPERTY.rentPerDay);
  const start = m.balanceOf(1);
  m.pass(PROPERTY.collectEvery - 1);
  assert.equal(m.refused(1, { type: 'property', do: 'collect' }), 'too-soon');
  m.pass(DAY / 2 - PROPERTY.collectEvery + 1);
  assert.equal(m.of(m.say(1, { type: 'property', do: 'collect' }), 'money').delta, Math.floor(perDay / 2));
  assert.equal(m.refused(1, { type: 'property', do: 'collect' }), 'nothing-due');
  m.pass(30 * DAY);
  m.say(1, { type: 'property', do: 'collect' });
  assert.equal(m.balanceOf(1), start + Math.floor(perDay / 2) + perDay * PROPERTY.keepDays);
});

test('the city buys back for less, with the rent that waited, and the building is free again', () => {
  const m = market();
  m.buy(1, 'a');
  const price = priceOf(houses[0]);
  m.pass(DAY);
  const due = rentDue({ building: 'a', owner: 'p1', price, boughtAt: START, collectedAt: START }, START + DAY);
  const events = m.say(1, { type: 'property', do: 'sell', building: 'a' });
  assert.equal(m.of(events, 'money').delta, Math.floor(price * PROPERTY.resale) + due);
  assert.equal(m.of(events, 'building').owner, 'free');
  assert.equal(m.refused(1, { type: 'property', do: 'sell', building: 'a' }), 'not-yours');
  assert.ok(m.balanceOf(1) < 100_000_000, 'buying and selling loses money');
  assert.equal(m.stored.at(-1)!.sold, 'a');
});

test('selling and buying again in the same millisecond moves no money twice', () => {
  const m = market();
  m.buy(1, 'a');
  m.say(1, { type: 'property', do: 'sell', building: 'a' });
  const before = m.balanceOf(1);
  assert.equal(m.refused(1, { type: 'property', do: 'buy', building: 'a' }), 'too-soon');
  assert.equal(m.balanceOf(1), before);
});

test('what a guest owns is free again when they leave; a kept player keeps it', () => {
  const m = market();
  m.buy(2, 'a');
  m.play.leave(2);
  assert.equal(m.stored.at(-1)!.sold, 'a');
  m.buy(1, 'a');
  m.play.leave(1);
  const car = { x: -5, z: 5, speed: 0, yaw: 0, moved: START };
  m.play.join(2, 'p3', car);
  assert.equal(m.refused(2, { type: 'property', do: 'buy', building: 'a' }), 'taken');
});

test('deeds brought back from the database hold', () => {
  const m = market(100_000_000, [
    { building: 'a', owner: 'p1', price: 500_000, boughtAt: 0, collectedAt: START - DAY },
  ]);
  const owned = m.of(m.say(1, { type: 'me' }), 'estate').owned;
  assert.deepEqual([owned[0].id, owned[0].due], ['a', 2500]);
  assert.equal(m.refused(2, { type: 'property', do: 'buy', building: 'a' }), 'taken');
});

test('rent asked for too early is not said to be none', () => {
  const m = market(100_000_000, [
    { building: 'a', owner: 'p1', price: 100_000_000, boughtAt: 0, collectedAt: START - 60_000 },
  ]);
  assert.equal(m.refused(1, { type: 'property', do: 'collect' }), 'too-soon');
});

test('somebody the building in front is too dear for is told of one within their means, and led to it', () => {
  // `a` in front, `b` and `c` a hundred and two hundred metres on, each cheaper the farther from the centre.
  const near = (money: number) => {
    const m = market(money);
    return { m, look: m.of(m.say(1, { type: 'property', do: 'look' }), 'building') };
  };
  const [a, b, c] = houses.map((h) => priceOf(h));
  assert.ok(a > b && b > c);
  assert.equal(near(a).look.near, undefined, 'the one in front can be bought');
  assert.equal(near(a - 1).look.near?.id, 'b', 'the nearest that can be paid for');
  assert.equal(near(b - 1).look.near?.id, 'c');
  const poor = near(0);
  assert.deepEqual(poor.look.near, { id: 'c', price: c, metres: 205 }, 'nothing can: the cheapest, to save for');
  // A way is looked up in the next tick, not at once.
  const way = poor.m.of(
    poor.m.hear(1, () => {
      poor.m.say(1, { type: 'way', building: 'c' });
      poor.m.play.tick(START);
    }),
    'way',
  );
  assert.equal(way.building, 'c');
  assert.deepEqual(way.target, [205, 5]);
});

test('one within means and within reach takes the card, and is bought where the car stands', () => {
  const m = market(1_000_000, [], false, true, [house('a', 0), house('s', 15, 4)]);
  assert.ok(priceOf(house('a', 0)) > 1_000_000);
  const look = m.of(m.say(1, { type: 'property', do: 'look' }), 'building');
  assert.deepEqual([look.id, look.near], ['s', undefined]);
  assert.equal(m.of(m.buy(1, 's'), 'building').owner, 'mine');
});

test('in a park, where no building is in reach, the nearest free one is offered and led to', () => {
  const m = market();
  const look = () => m.of(m.say(1, { type: 'property', do: 'look' }), 'refused');
  m.cars[0].x = -100;
  assert.deepEqual(look(), {
    type: 'refused',
    code: 'no-building',
    near: { id: 'a', price: priceOf(houses[0]), metres: 100 },
  });
  const way = m.of(
    m.hear(1, () => {
      m.say(1, { type: 'way', building: 'a' });
      m.play.tick(START);
    }),
    'way',
  );
  assert.equal(way.building, 'a');
  // Somebody else's is not offered.
  m.cars[1].x = 0;
  m.buy(2, 'a');
  m.pass(2000);
  assert.equal(look().near?.id, 'b');
  // Nothing round about: only the refusal.
  m.cars[0].x = -1000;
  m.pass(2000);
  assert.deepEqual(look(), { type: 'refused', code: 'no-building' });
});

test('an owner is told again what has gathered and how long the rent has to wait', () => {
  const m = market(100_000_000, [
    { building: 'a', owner: 'p1', price: 100_000_000, boughtAt: 0, collectedAt: START - 60_000 },
  ]);
  const tick = (after: number) =>
    m.hear(1, () => {
      m.pass(after);
      m.play.tick(START + after);
    });
  const first = m.of(tick(0), 'estate').owned[0];
  assert.equal(first.wait, PROPERTY.collectEvery / 1000 - 60);
  assert.equal(m.of(tick(5000), 'estate'), undefined, 'not at every tick');
  assert.equal(m.of(tick(20_000), 'estate').owned[0].wait, first.wait - 20);
  assert.equal(
    m.hear(2, () => m.play.tick(START + 40_000)).some((e) => e.type === 'estate'),
    false,
    'nothing for who owns nothing',
  );
});
