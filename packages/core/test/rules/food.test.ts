import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FOOD, FOODS, foodOrder, hotSeconds, playEvent } from '../../src/rules/index.ts';
import { ride, START, town } from './town.ts';

const places = { osh: [200, 0], somsa: [0, 300], non: [-250, 0] };
const car = { x: 0, z: 0 };
/** A kitchen every 300 m, so that one is near wherever the driver has ended up. */
const everywhere = {
  osh: Array.from({ length: 49 }, (_, i) => [((i % 7) - 3) * 300, (Math.floor(i / 7) - 3) * 300]).flat(),
};

test('a food order comes from a kitchen round the car, sometimes to two doors, otherwise a parcel', () => {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const orders = Array.from({ length: 2000 }, () => foodOrder(places, car, 80, 600, random));
  const meals = orders.filter((o) => o !== undefined);
  assert.ok(Math.abs(meals.length / orders.length - FOOD.share) < 0.05);
  assert.ok(Math.abs(meals.filter((o) => o.two).length / meals.length - FOOD.two) < 0.05);
  assert.deepEqual(
    new Set(meals.map((o) => `${o.food} ${o.from}`)),
    new Set(['osh 200,0', 'somsa 0,300', 'non -250,0']),
  );
  assert.equal(
    foodOrder(places, { x: 5000, z: 0 }, 80, 600, () => 0),
    undefined,
  );
  assert.equal(
    foodOrder({}, car, 80, 600, () => 0),
    undefined,
  );
});

/** A town with kitchens, its driver past the newcomer's level. */
function cooks() {
  const t = town(undefined, START, { food: everywhere });
  for (let i = 0; i < 4; i++) ride(t);
  return t;
}
/** Asks until food is offered, and accepts it. */
function order(t: ReturnType<typeof town>) {
  for (let i = 0; i < 30; i++) {
    t.wait(10);
    t.command('ask', 'delivery');
    if (t.job().food) {
      t.command('accept', 'delivery');
      return t.job();
    }
    t.command('cancel', 'delivery');
  }
  throw new Error('no food order');
}

test('a meal is collected beside its kitchen, delivered hot and paid once with its tip', () => {
  const t = cooks();
  const offer = order(t);
  const beside = everywhere.osh.some(
    (x, i) => i % 2 === 0 && Math.hypot(offer.target[0] - x, offer.target[1] - everywhere.osh[i + 1]) <= 50,
  );
  assert.ok(beside, `${offer.target}`);
  const before = t.me().balance;
  t.drive(t.job().target);
  assert.equal(t.job().state, 'picked_up');
  assert.ok(t.job().hot! > 30, 'the warm time is told');
  while (t.job().state === 'picked_up') t.drive(t.job().target);
  const done = t.job();
  assert.equal(done.state, 'done');
  assert.equal(done.condition, 100);
  assert.ok(done.tip! > 0);
  // Paid once; a level reached on the way adds its own row, so the wallet is the sum of them all.
  const rows = t.stored.flatMap((c) => c.rows);
  assert.equal(rows.filter((r) => r.reason === 'delivery' && r.delta === done.earned).length, 1);
  assert.equal(
    t.me().balance,
    rows.reduce((sum, r) => sum + r.delta, 0),
  );
  assert.ok(t.me().balance > before);
  assert.deepEqual(playEvent.parse(JSON.parse(JSON.stringify(done))), JSON.parse(JSON.stringify(done)));
});

test('a late meal cools and pays less, though never below the coldest', () => {
  const t = cooks();
  order(t);
  t.drive(t.job().target);
  const { food, hot, fare } = t.job();
  assert.equal(t.job().state, 'picked_up');
  t.loiter(hot! + 20);
  const cooled = 100 - t.job().heat!;
  assert.ok(Math.abs(cooled - 20 * FOODS[food!].cool) < 3, `${food}: ${cooled}`);
  assert.equal(t.job().condition, 100, 'cold does not break it');
  // Standing in a jam does not count, however often the server looks.
  t.wait(30);
  assert.ok(100 - t.job().heat! - cooled <= 2, `${t.job().heat} after ${cooled}`);
  while (t.job().state === 'picked_up') t.drive(t.job().target);
  assert.equal(t.job().state, 'done');
  assert.ok(t.job().earned! < fare, `${t.job().earned} of ${fare}`);
  assert.ok(t.job().heat! >= FOOD.coldest);
  assert.ok(hotSeconds(800) === 130);
});

test('a meal gone cold and then thrown about is lost as before the two were told apart', () => {
  const t = cooks();
  order(t);
  t.drive(t.job().target);
  // Long enough to be as cold as it gets, and still in time.
  t.loiter(t.job().hot! + (100 - FOOD.coldest) / FOODS[t.job().food!].cool);
  assert.deepEqual([t.job().state, t.job().heat, t.job().condition], ['picked_up', FOOD.coldest, 100]);
  // Dart, stand dead, again: each jolt takes FRAGILE.harshNormal, and six of them are all a cold meal is worth.
  for (let i = 0; i < 20 && t.job().state === 'picked_up'; i++) {
    for (let tick = 0; tick < 15; tick++) {
      t.car.x += i % 4 < 2 ? 1.2 : -1.2;
      t.car.speed = 12;
      t.step();
    }
    t.car.speed = 0;
    t.wait(1.5);
  }
  assert.deepEqual([t.job().state, t.job().why], ['failed', 'broken']);
  assert.ok(t.job().condition! > 50, `most of it is whole: ${t.job().condition}`);
});
