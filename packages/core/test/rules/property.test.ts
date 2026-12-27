import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type Building,
  type Change,
  createPlay,
  deedLimit,
  distanceTo,
  newProgress,
  type PlayCommand,
  type PlayEvent,
  PROPERTY,
  playCommand,
  playEvent,
  priceOf,
  rentDue,
  streetsOf,
} from '../../src/rules/index.ts';

const DAY = 86_400_000;
const START = Date.UTC(2027, 4, 3, 6);
/** A square house of `side` metres with its west wall at x. */
const house = (id: string, x: number, side = 10, z = 0): Building => ({
  id,
  outline: [x, z, x + side, z, x + side, z + side, x, z + side],
  height: 3.2,
});
const houses = [house('a', 0), house('b', 100), house('c', 200), house('d', 300), house('e', 8000)];

/** Players 1 and 2, each with `balance`, standing at house a. */
function market(balance = 100_000_000, deeds: Change['deed'][] = []) {
  const sent: Record<number, PlayEvent[]> = { 1: [], 2: [] };
  const stored: Change[] = [];
  let now = START;
  const play = createPlay({
    streets: streetsOf([{ line: [0, 0, 100, 0] }]),
    send: (id, events) => sent[id].push(...events),
    store: (c) => stored.push(c),
    random: () => 0.5,
    newId: () => 'job',
    buildings: houses,
    deeds: deeds.map((d) => d!),
  });
  const cars = [1, 2].map((id) => {
    const car = { x: -5, z: 5, speed: 0, yaw: 0, moved: START };
    play.join(id, `p${id}`, car, { balance, progress: newProgress(), guest: id === 2 });
    return car;
  });
  const say = (id: number, cmd: PlayCommand) => {
    const from = sent[id].length;
    play.command(id, playCommand.parse(cmd), now);
    const events = sent[id].slice(from);
    for (const e of events) playEvent.parse(e);
    return events;
  };
  const of = <T extends PlayEvent['type']>(events: PlayEvent[], type: T) =>
    events.find((e) => e.type === type) as Extract<PlayEvent, { type: T }>;
  const balanceOf = (id: number) => of(say(id, { type: 'me' }), 'me').balance;
  const refused = (id: number, cmd: PlayCommand) => of(say(id, cmd), 'refused')?.code;
  const buy = (id: number, building: string) => say(id, { type: 'property', do: 'buy', building });
  const pass = (ms: number) => {
    now += ms;
  };
  return { play, cars, say, of, balanceOf, refused, buy, pass, stored };
}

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
