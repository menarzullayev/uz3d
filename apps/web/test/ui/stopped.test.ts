import assert from 'node:assert/strict';
import { test } from 'node:test';
import { doorFor, isYoung, notices, type Stopped, youngToday } from '../../src/ui/stopped.ts';

const listen = () => {
  const told: (Stopped | 'gone')[] = [];
  const on = notices(
    (why) => told.push(why),
    () => told.push('gone'),
  );
  return { told, on };
};

test('a full server is told once, however often the line tries again, and anew after one has been in', () => {
  const { told, on } = listen();
  for (let tries = 0; tries < 3; tries++) {
    on.refused('full');
    on.state('full');
  }
  assert.deepEqual(told, ['full']);
  on.state('in');
  on.state('in');
  on.refused('full');
  assert.deepEqual(told, ['full', 'gone', 'full']);
});

test('an adults-only server is told once, and other words at the door are not', () => {
  const { told, on } = listen();
  on.refused('try-later');
  on.refused('adults-only');
  on.state('connecting');
  on.refused('adults-only');
  assert.deepEqual(told, ['adults']);
});

test('a new reason takes the old notice away, and the line still calling itself full brings nothing back', () => {
  const { told, on } = listen();
  on.refused('full');
  on.refused('adults-only');
  for (let frame = 0; frame < 3; frame++) on.state('full');
  on.state('signed-out');
  assert.deepEqual(told, ['full', 'gone', 'adults', 'gone', 'signed-out']);
});

test('nothing is said of a line that is open, off or still opening', () => {
  const { told, on } = listen();
  for (const state of ['off', 'connecting', 'in'] as const) on.state(state);
  assert.deepEqual(told, []);
});

test('the adults-only door asks the date before turning anybody away, and thanks a young one', () => {
  assert.equal(doorFor({ declared: false, age: 'teen' }, false), 'ask');
  assert.equal(doorFor({ declared: true, age: 'teen' }, false), 'teen');
  // somebody young was here today: a new account is not asked again
  assert.equal(doorFor({ declared: false, age: 'teen' }, true), 'teen');
  assert.equal(doorFor(undefined, true), 'teen');
  // nothing known, or an adult the server still refused: what the server is, and the way to the account
  assert.equal(doorFor(undefined, false), 'text');
  assert.equal(doorFor({ declared: true, age: 'adult' }, true), 'text');
});

test('a young answer holds the door for a day, and no longer', () => {
  const day = 86_400_000;
  assert.equal(youngToday(null, day), false);
  assert.equal(youngToday('1000', 1000 + day - 1), true);
  assert.equal(youngToday('1000', 1000 + day), false);
});

test('the device keeps a declared under-18, and nobody else', () => {
  assert.equal(isYoung({ declared: true, age: 'teen' }), true);
  assert.equal(isYoung({ declared: false, age: 'teen' }), false);
  assert.equal(isYoung({ declared: true, age: 'adult' }), false);
  assert.equal(isYoung(undefined), false);
});
