import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PlayEvent } from '@uz3d/core/rules/messages';
import { MOVES, phoneStore } from '../../src/ui/phone.ts';

const me: PlayEvent = { type: 'me', balance: 13_000, xp: 0, level: 2 };
const money = (delta: number, balance: number): PlayEvent => ({ type: 'money', delta, balance, reason: 'taxi' });
const job = (state: 'offered' | 'done') =>
  ({ type: 'job', kind: 'taxi', state, target: [0, 0], route: [], fare: 9000, secondsLeft: 60 }) as PlayEvent;

test('the balance follows the money, the newest movement first, and only so many are kept', () => {
  const phone = phoneStore();
  phone.hear([me, ...Array.from({ length: MOVES + 2 }, (_, i) => money(100 + i, 13_100 + i))]);
  const { balance, moves } = phone.get();
  assert.equal(balance, 13_100 + MOVES + 1);
  assert.equal(moves.length, MOVES);
  assert.equal(moves[0]!.delta, 100 + MOVES + 1);
  assert.equal(new Set(moves.map((m) => m.n)).size, MOVES);
});

test('a job is kept while it is on offer or under way, and only then', () => {
  const phone = phoneStore();
  phone.hear([me, job('offered')]);
  assert.equal(phone.get().job?.fare, 9000);
  phone.hear([job('done')]);
  assert.equal(phone.get().job, undefined);
  phone.hear([job('offered'), { type: 'refused', code: 'no-offer' }]);
  assert.equal(phone.get().job, undefined);
});

test('who you are said again keeps the movements of this connection, and nothing that follows it', () => {
  const phone = phoneStore();
  phone.hear([me, money(500, 13_500), job('offered'), { type: 'friends', list: [{ id: 7, x: 1, z: 2 }], ask: true }]);
  phone.hear([{ type: 'me', balance: 10, xp: 0, level: 1 }]);
  const { moves, ...rest } = phone.get();
  assert.equal(moves.length, 1);
  assert.deepEqual(rest, { friends: [], ask: false, balance: 10, level: 1 });
});

test('a new connection takes away everything of before', () => {
  const phone = phoneStore();
  phone.hear([me, money(500, 13_500), job('offered'), { type: 'friends', list: [{ id: 7, x: 1, z: 2 }], ask: true }]);
  let told = 0;
  phone.listen(() => told++);
  phone.reset();
  assert.deepEqual(phone.get(), { moves: [], friends: [], ask: false });
  assert.equal(told, 1);
});

test('the window is told of a change, and of nothing else', () => {
  const phone = phoneStore();
  let told = 0;
  const stop = phone.listen(() => told++);
  phone.hear([me]);
  phone.hear([{ type: 'warm', level: 1 }]);
  assert.equal(told, 1);
  stop();
  phone.hear([money(1, 13_001)]);
  assert.equal(told, 1);
});

test('a player is a newcomer while the next step said is a first job, and no longer', () => {
  const phone = phoneStore();
  phone.hear([me, { type: 'goal', step: 'job' }]);
  assert.equal(phone.get().newcomer, true);
  phone.hear([{ type: 'goal', step: 'find' }]);
  assert.equal(phone.get().newcomer, false);
});
