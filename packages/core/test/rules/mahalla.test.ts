// The mahalla's hashar: neighbours' jobs add up over a week, and reaching the goal pays each helper once.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHashar, HASHAR, mahallaOf, type PlayEvent, playEvent, weekOf } from '../../src/rules/index.ts';
import { START, town } from './town.ts';

const WEEK = 7 * 86_400_000;
const house = (id: string, x: number) => ({ id, outline: [x, 20, x + 10, 20, x + 10, 30, x, 30], height: 3 });
const deed = (building: string, owner: string) => ({
  building,
  owner,
  price: 500_000,
  boughtAt: START,
  collectedAt: START,
});

test('a mahalla is a square of the city, a week runs from Monday by Tashkent time', () => {
  assert.equal(mahallaOf(10, 10), mahallaOf(HASHAR.side - 1, 10));
  assert.notEqual(mahallaOf(10, 10), mahallaOf(-10, 10));
  const monday = Date.parse('2027-05-03T00:00:00+05:00');
  assert.equal(weekOf(monday), weekOf(monday + WEEK - 1));
  assert.equal(weekOf(monday - 1), weekOf(monday) - 1);
});

test('the goal needs enough jobs by enough neighbours, and is shared out once', () => {
  const h = createHashar();
  for (let i = 0; i < HASHAR.jobs + 3; i++) assert.deepEqual(h.add('m', 'p1', START), [], 'alone it is no hashar');
  assert.deepEqual(h.add('m', 'p2', START), ['p1', 'p2']);
  assert.deepEqual(h.add('m', 'p3', START), []);
  assert.deepEqual(h.add('other', 'p1', START), []);
  assert.equal(h.goal('m', 'p1', START + WEEK).done, 0, 'a new week');
});

test('two are asked for half as many jobs as a full street, and the target never falls', () => {
  const h = createHashar();
  assert.equal(h.goal('m', 'p1', START).jobs, HASHAR.each * HASHAR.helpers, 'alone, as for two');
  assert.equal(h.goal('m', 'p2', START).jobs, 10);
  assert.equal(h.goal('m', 'p3', START).jobs, 15);
  for (const p of ['p4', 'p5', 'p6']) assert.equal(h.goal('m', p, START).jobs, HASHAR.jobs, 'never more');
  const two = createHashar();
  two.goal('m', 'p1', START);
  two.goal('m', 'p2', START);
  for (let i = 0; i < 9; i++) assert.deepEqual(two.add('m', i % 2 ? 'p1' : 'p2', START), []);
  assert.deepEqual(two.add('m', 'p1', START), ['p2', 'p1'], 'the tenth job between two');
  assert.deepEqual(two.goal('m', 'p3', START), { done: 10, jobs: 10, paid: true }, 'reached stays reached');
  const alone = createHashar();
  for (let i = 0; i < 30; i++) alone.add('m', 'p1', START);
  assert.deepEqual(alone.goal('m', 'p1', START), { done: 10, jobs: 10, paid: false });
  alone.add('m', 'p2', START);
  assert.deepEqual(alone.goal('m', 'p2', START), { done: 10, jobs: 10, paid: true });
});

test('neighbours who work together are each paid, and see how far it has got', () => {
  const city = { buildings: [house('a', 0), house('b', 40)], deeds: [deed('a', 'p'), deed('b', 'p2')] };
  const t = town(undefined, START, city);
  const other = t.enter();
  const heard = (events: PlayEvent[]) => events.flatMap((e) => (e.type === 'mahalla' ? [e] : []));
  /** One taxi ride of a player, start to end. */
  const ride = (id: number, car = t.car, sent = t.sent) => {
    const job = () => sent.findLast((e) => e.type === 'job') as Extract<PlayEvent, { type: 'job' }>;
    t.wait(6);
    t.play.command(id, { type: 'job', kind: 'taxi', do: 'ask' }, t.at());
    t.play.command(id, { type: 'job', kind: 'taxi', do: 'accept' }, t.at());
    t.drive(job().target, 20, 0, car);
    t.drive(job().target, 20, 0, car);
    assert.equal(job().state, 'done');
  };
  ride(other.id, other.car, other.sent);
  const jobs = HASHAR.each * 2;
  assert.deepEqual(heard(t.sent).at(-1), { type: 'mahalla', done: 1, jobs, paid: false });
  for (let i = 1; i < jobs; i++) ride(1);
  assert.equal(heard(t.sent).at(-1)?.paid, true);
  assert.equal(heard(other.sent).at(-1)?.paid, true);
  // Told apart by the key: a level's prize may be the same sum.
  const shares = t.stored.flatMap((c) => c.rows).filter((r) => r.key.startsWith('hashar:'));
  assert.deepEqual(
    shares.map((r) => r.delta),
    [HASHAR.prize, HASHAR.prize],
  );
  assert.deepEqual(shares.map((r) => r.account).sort(), ['p', 'p2']);
  ride(1);
  assert.equal(t.stored.flatMap((c) => c.rows).filter((r) => r.key.startsWith('hashar:')).length, 2);
  for (const e of t.sent) playEvent.parse(e);
});

test('what is shown follows the week and the home', () => {
  const monday = Date.parse('2027-05-10T00:00:00+05:00');
  const t = town(undefined, monday - 2000, { buildings: [house('a', 0)], deeds: [deed('a', 'p')] });
  const heard = () => t.sent.filter((e) => e.type === 'mahalla');
  t.step();
  assert.equal(heard().length, 0);
  t.wait(3);
  assert.equal(heard().length, 1, 'told once that a new week has begun');
  t.play.command(1, { type: 'property', do: 'sell', building: 'a' }, t.at());
  t.wait(2);
  assert.equal(heard().length, 1, 'without a home there is nothing to say');
});
