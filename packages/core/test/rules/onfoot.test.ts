// Jobs and getting out of the car: the server's body is then the person, `car` the car left behind.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JOB } from '../../src/rules/index.ts';
import { town } from './town.ts';

type Town = ReturnType<typeof town>;
/** The fastest the server lets a person go, metres a second. */
const WALK = 9;
const getOut = (t: Town) => {
  t.car.car = { x: t.car.x, z: t.car.z };
};
const getIn = (t: Town) => {
  t.car.car = undefined;
};
const order = (t: Town, kind: 'taxi' | 'delivery' | 'bus' | 'race') => {
  t.wait(5);
  t.command('ask', kind);
  t.command('accept', kind);
  return t.job().target;
};

for (const kind of ['taxi', 'bus', 'race'] as const) {
  test(`${kind}: nothing counts at the pick-up on foot`, () => {
    const t = town();
    const pickup = order(t, kind);
    getOut(t);
    t.drive(pickup, WALK);
    t.wait(5);
    assert.equal(t.job().state, 'accepted');
    assert.equal(t.job().secondsLeft! > 0, true);
  });
}

test('a taxi ride is not finished by walking to the address', () => {
  const t = town();
  t.drive(order(t, 'taxi'));
  assert.equal(t.job().state, 'picked_up');
  const to = t.job().target;
  getOut(t);
  t.drive(to, WALK);
  t.wait(3);
  assert.equal(t.job().state, 'picked_up');
  getIn(t);
  t.wait(2);
  assert.equal(t.job().state, 'done');
});

test('a parcel is handed over on foot only with the car close by', () => {
  const t = town();
  const shop = order(t, 'delivery');
  const leave = (from: number[], metres: number) => {
    t.car.car = { x: from[0] + metres, z: from[1] };
    t.wait(2);
    return t.job().state;
  };
  getOut(t);
  t.drive(shop, WALK);
  // The car stayed where one started, far from the shop; then just out of reach, then inside it.
  assert.equal(t.job().state, 'accepted');
  assert.equal(leave(shop, JOB.carry + 1), 'accepted');
  assert.equal(leave(shop, JOB.carry - 1), 'picked_up');
  // Walking the parcel to the address with the car still at the shop delivers nothing.
  const to = t.job().target;
  t.drive(to, WALK);
  assert.equal(t.job().state, 'picked_up');
  assert.equal(leave(to, JOB.carry + 1), 'picked_up');
  assert.equal(leave(to, JOB.carry - 1), 'done');
});
