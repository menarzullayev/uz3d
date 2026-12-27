// A newcomer's first steps: a place, a picture, a job; then nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLACES, type PlayEvent } from '../../src/rules/index.ts';
import { ride, town } from './town.ts';

type Goal = Extract<PlayEvent, { type: 'goal' }>;
const SQUARE = PLACES.find((p) => p.code === 'amir-temur')!;
const goals = (sent: PlayEvent[]) => sent.filter((e): e is Goal => e.type === 'goal');

test('a newcomer is led to a paid job before anything of the city', () => {
  const t = town({ found: [], photos: [] }, undefined, undefined, []);
  t.me();
  assert.equal(goals(t.sent).at(-1)!.step, 'job');
  ride(t);
  t.wait(0.1);
  // The ride may itself have passed a place: then the camera is next, else the square.
  assert.ok(['find', 'photo'].includes(goals(t.sent).at(-1)!.step!));
});

test('once paid, they are led to the square, then to the camera, then left alone', () => {
  const t = town({ found: [], photos: [] }, undefined, undefined, ['taxi']);
  t.car.x = 600;
  t.car.z = 600;
  t.me();
  const second = goals(t.sent).at(-1)!;
  assert.equal(second.step, 'find');
  assert.deepEqual(second.target, [Math.round(SQUARE.x), Math.round(SQUARE.z)]);
  assert.ok(second.route!.length >= 4);

  t.drive([Math.round(SQUARE.x), Math.round(SQUARE.z)]);
  const third = goals(t.sent).at(-1)!;
  assert.equal(third.step, 'photo');
  // It may have passed another place on the way: the way back leads to what has in fact been reached.
  const reached = t.sent.flatMap((e) => (e.type === 'found' ? [e.code] : []));
  const spots = PLACES.filter((p) => reached.includes(p.code)).map((p) => `${Math.round(p.x)},${Math.round(p.z)}`);
  assert.ok(spots.includes(third.target!.join(',')), `${third.target} is none of ${spots}`);
  t.car.yaw = Math.atan2(SQUARE.x - t.car.x, SQUARE.z - t.car.z);
  t.play.command(1, { type: 'photo' }, t.at());
  t.wait(0.1);
  assert.equal(goals(t.sent).at(-1)!.step, undefined);
  // Said once for each change, and not again to somebody who is through.
  const said = goals(t.sent).length;
  t.wait(5);
  t.me();
  assert.equal(goals(t.sent).length, said);
});
test('somebody who has been around is not told anything', () => {
  const t = town({ found: ['amir-temur'], photos: ['amir-temur'] });
  t.command('ask');
  ride(t);
  const t2 = town({ found: ['amir-temur'], photos: [] });
  t2.me();
  assert.equal(goals(t2.sent).at(-1)!.step, 'photo');
});

test('somebody who has played before, or has a friend, is not taken for a newcomer again', () => {
  const nothing = { found: [], photos: [] };
  const t = town(nothing, undefined, undefined, []);
  for (const saved of [{ progress: { xp: 100, day: 0, today: {} } }, { friends: ['x'] }]) {
    t.play.leave(1);
    t.play.join(1, 'p', t.car, { album: nothing, ...saved });
    t.me();
    assert.equal(goals(t.sent).at(-1)!.step, 'find');
  }
});
