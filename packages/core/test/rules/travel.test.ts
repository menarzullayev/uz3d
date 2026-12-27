// Fast travel from the map: only to what was found, only for money, only from a standing car.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLACES, playCommand, TRAVEL, travelFare } from '../../src/rules/index.ts';
import { ride, town } from './town.ts';

const SQUARE = PLACES.find((p) => p.code === 'amir-temur')!;

/** A driver with a fare earned, standing far from the square. */
function traveller(found = ['amir-temur']) {
  const t = town({ found, photos: [] });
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

test('a travel message with a code too long for a place is not read', () => {
  assert.equal(playCommand.safeParse({ type: 'travel', code: 'x'.repeat(41) }).success, false);
  assert.ok(TRAVEL.near > 150);
});
