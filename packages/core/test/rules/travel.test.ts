// Fast travel from the map: only to what was found, only for money, only from a standing car.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cityRoads, PLACES, playCommand, streetsOf, TRAVEL, travelFare } from '../../src/rules/index.ts';
import { ride, roads, START, town } from './town.ts';

const SQUARE = PLACES.find((p) => p.code === 'amir-temur')!;

/** A driver with a fare earned, standing far from the square. */
function traveller(found = ['amir-temur'], streets?: ReturnType<typeof streetsOf>) {
  const t = town({ found, photos: [] }, START, streets && { streets });
  t.drive([-800, -800]);
  ride(t);
  t.drive([-800, -800]);
  const go = (code = 'amir-temur') => t.play.command(1, { type: 'travel', code }, t.at());
  return { ...t, go };
}

test('a found place is reached for the fare, and nothing is paid for arriving', () => {
  const t = traveller();
  const before = t.me().balance;
  const stored = t.stored.length;
  const from = { x: t.car.x, z: t.car.z };
  t.go();
  assert.ok(Math.hypot(t.car.x - SQUARE.x, t.car.z - SQUARE.z) <= Math.max(SQUARE.reach, 100));
  const fare = travelFare(Math.hypot(t.car.x - from.x, t.car.z - from.z));
  assert.equal(t.me().balance, before - fare);
  assert.equal(t.stored.length, stored + 1);
  assert.deepEqual(
    t.stored.at(-1)!.rows.map((r) => [r.account, r.delta, r.reason]),
    [['p', -fare, 'travel']],
  );
  t.wait(3);
  assert.equal(t.me().balance, before - fare);
});

test('refused without moving or paying: not found, on foot, moving, busy, too near, no money', () => {
  const t = traveller(['amir-temur', 'chimes']);
  const before = t.me().balance;
  const at = [t.car.x, t.car.z];
  const no = (act: () => void, code: string) => {
    act();
    assert.equal(t.refusals().at(-1), code);
    assert.deepEqual([t.car.x, t.car.z], at);
    assert.equal(t.me().balance, before);
  };
  no(() => t.go('history-museum'), 'not-found');
  no(() => t.go('nowhere'), 'not-found');
  t.car.car = { x: t.car.x, z: t.car.z };
  no(() => t.go(), 'on-foot');
  t.car.car = undefined;
  t.car.speed = 5;
  no(() => t.go(), 'moving');
  t.car.speed = 0;
  t.wait(10);
  t.command('ask');
  no(() => t.go(), 'busy');
  t.command('cancel');
  t.go();
  t.wait(1);
  const arrived = t.me().balance;
  t.go();
  assert.equal(t.refusals().at(-1), 'too-near');
  assert.equal(t.me().balance, arrived);
  const poor = town({ found: ['amir-temur'], photos: [] });
  poor.car.x = -800;
  poor.car.z = -800;
  poor.play.command(1, { type: 'travel', code: 'amir-temur' }, poor.at());
  assert.equal(poor.refusals().at(-1), 'not-enough');
  assert.deepEqual([poor.car.x, poor.car.z], [-800, -800]);
});

test('the car is set down at the height of the street it arrives on', () => {
  // The city lies between -76 and 211 m: a car left at its old height would have every move refused as a climb.
  const high = roads.map((r) => ({ ...r, y: Array.from({ length: r.line.length / 2 }, () => 150) }));
  const t = traveller(['amir-temur'], streetsOf(high));
  t.car.y = -40;
  t.go();
  assert.equal(t.car.y, 150);
  const flat = traveller();
  flat.car.y = -40;
  flat.go();
  assert.equal(flat.car.y, -40, 'streets that carry no heights move nobody up or down');
});

test('heights stay with their points when a road is thinned and turned', () => {
  const [road] = cityRoads([{ drive: true, lanes: [0, 1], line: [0, 0, 10, 0, 40, 0, 50, 0], y: [1, 1.4, 2.6, 3] }]);
  assert.deepEqual(road, { line: [50, 0, 40, 0, 0, 0], y: [3, 2.6, 1], oneWay: true });
  assert.equal(streetsOf([{ line: [0, 0, 40, 0], y: [1, 3] }]).height!([39, 2]), 3);
});

test('a travel message with a code too long for a place is not read', () => {
  assert.equal(playCommand.safeParse({ type: 'travel', code: 'x'.repeat(41) }).success, false);
  assert.ok(TRAVEL.near > 150);
});
