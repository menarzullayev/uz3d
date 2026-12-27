import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notices, type Stopped } from '../../src/ui/stopped.ts';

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
  for (const state of ['connecting', 'full', 'full', 'full'] as const) on.state(state);
  assert.deepEqual(told, ['full']);
  on.state('in');
  on.state('in');
  on.state('full');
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

test('nothing is said of a line that is open, off or still opening', () => {
  const { told, on } = listen();
  for (const state of ['off', 'connecting', 'in'] as const) on.state(state);
  assert.deepEqual(told, []);
});
