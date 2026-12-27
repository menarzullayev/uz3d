import assert from 'node:assert/strict';
import { test } from 'node:test';
import { doorFor, notices, type Stopped } from '../../src/ui/stopped.ts';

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
  assert.equal(doorFor({ declared: false, age: 'teen' }), 'ask');
  assert.equal(doorFor({ declared: true, age: 'teen' }), 'teen');
  // nothing known, or an adult the server still refused: what the server is, and the way to the account
  assert.equal(doorFor(undefined), 'text');
  assert.equal(doorFor({ declared: true, age: 'adult' }), 'text');
});
