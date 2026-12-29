import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextShow, SHOWS, showAt } from '../../src/rules/shows.ts';

/** A moment of a day in Tashkent. */
const at = (month: number, day: number, hour: number, minute = 0, second = 0) =>
  Date.UTC(2027, month - 1, day, hour - 5, minute, second);

test('the fireworks begin at nine every evening, last four minutes, and eight on a holiday', () => {
  assert.equal(showAt('fireworks', at(5, 12, 20, 59, 59)), undefined);
  assert.deepEqual(showAt('fireworks', at(5, 12, 21, 1)), { kind: 'fireworks', at: 60, lasts: 240, big: false });
  assert.equal(showAt('fireworks', at(5, 12, 21, 4)), undefined);
  assert.equal(showAt('fireworks', at(5, 12, 22)), undefined, 'once a day');
  for (const [m, d] of [
    [1, 1],
    [3, 21],
    [9, 1],
  ] as const)
    assert.deepEqual(showAt('fireworks', at(m, d, 21, 7)), { kind: 'fireworks', at: 420, lasts: 480, big: true });
});

test('the fountain dances every quarter of an hour from ten to eleven at night', () => {
  assert.equal(showAt('fountain', at(6, 1, 9, 45)), undefined);
  assert.equal(showAt('fountain', at(6, 1, 10, 0))?.at, 0);
  assert.equal(showAt('fountain', at(6, 1, 14, 32))?.at, 120);
  assert.equal(showAt('fountain', at(6, 1, 14, 33)), undefined);
  assert.equal(showAt('fountain', at(6, 1, 23, 2))?.at, 120);
  assert.equal(showAt('fountain', at(6, 1, 23, 16)), undefined);
});

test('Navruz is the second half of March, by day', () => {
  assert.equal(showAt('navruz', at(3, 14, 12)), undefined);
  assert.ok(showAt('navruz', at(3, 15, 8)));
  assert.ok(showAt('navruz', at(3, 31, 19, 59)));
  assert.equal(showAt('navruz', at(3, 31, 20)), undefined);
  assert.equal(showAt('navruz', at(4, 1, 12)), undefined);
});

test('the next one is told, over midnight and over the year', () => {
  assert.equal(nextShow('fireworks', at(5, 12, 20)), at(5, 12, 21));
  assert.equal(nextShow('fireworks', at(5, 12, 21)), at(5, 13, 21), 'the one that begins now is not the next');
  assert.equal(nextShow('fountain', at(5, 12, 23, 1)), at(5, 13, 10));
  assert.equal(nextShow('navruz', Date.UTC(2027, 3, 1)), Date.UTC(2028, 2, 15, 3));
  for (const kind of SHOWS) assert.equal(showAt(kind, nextShow(kind, at(7, 7, 7)))?.at, 0, kind);
});
