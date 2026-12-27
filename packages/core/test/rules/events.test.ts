// Holidays: when they are on, by Tashkent time, and that a job done then pays more, once.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boosted, type EventCode, eventsAt, type PlayEvent, playEvent } from '../../src/rules/index.ts';
import { ride, town } from './town.ts';

/** A moment by Tashkent's clock. */
const at = (local: string) => Date.parse(`${local}+05:00`);
const on = (local: string) => eventsAt(at(local));

test('each holiday begins and ends on its day, by Tashkent time', () => {
  assert.deepEqual(on('2027-03-18T23:59:59'), []);
  assert.deepEqual(on('2027-03-19T00:00:00'), ['navruz']);
  assert.deepEqual(on('2027-03-23T23:59:59'), ['navruz']);
  assert.deepEqual(on('2027-03-24T00:00:00'), []);
  assert.deepEqual(on('2027-09-01T12:00:00'), ['independence']);
  assert.deepEqual(on('2027-12-31T23:00:00'), ['winter']);
  assert.deepEqual(on('2028-01-01T01:00:00'), ['winter']);
  assert.deepEqual(on('2028-01-21T00:00:00'), []);
});

test('Ramadan is an evening thing, in the month it falls in that year', () => {
  assert.deepEqual(on('2027-02-08T16:59:59'), []);
  assert.deepEqual(on('2027-02-08T17:00:00'), ['ramadan']);
  assert.deepEqual(on('2027-03-09T20:59:59'), ['ramadan']);
  assert.deepEqual(on('2027-03-09T21:00:00'), []);
  assert.deepEqual(on('2027-03-10T18:00:00'), []);
  assert.deepEqual(on('2028-01-28T18:00:00'), ['ramadan']);
});

test('only the kind of work the holiday is for pays more, and by the best bonus, not the sum', () => {
  assert.equal(boosted('delivery', 1000, at('2027-03-21T12:00:00')), 1500);
  assert.equal(boosted('taxi', 1000, at('2027-03-21T12:00:00')), 1000);
  assert.equal(boosted('taxi', 1001, at('2027-01-10T12:00:00')), 1301);
  assert.equal(boosted('delivery', 1000, at('2028-01-28T18:00:00')), 1500);
  assert.equal(boosted('bus', 1000, at('2027-05-03T12:00:00')), 1000);
});

test('a ride finished in winter pays the bonus, once, and says what was paid', () => {
  const t = town(undefined, at('2027-01-10T10:00:00'));
  ride(t);
  const done = t.job();
  assert.equal(done.state, 'done');
  const usual = done.fare + (done.tip ?? 0);
  assert.equal(done.earned, Math.round(usual * 1.3));
  t.wait(30);
  const rows = t.stored.flatMap((c) => c.rows);
  assert.deepEqual(
    rows.filter((r) => r.reason === 'taxi').map((r) => r.delta),
    [done.earned],
  );
  assert.equal(
    t.me().balance,
    rows.reduce((sum, r) => sum + r.delta, 0),
  );
});

test('players hear of a holiday when it begins and ends, and again with `me`', () => {
  const t = town(undefined, at('2027-02-08T16:59:59'));
  const heard = () => t.sent.flatMap((e: PlayEvent) => (e.type === 'events' ? [e.on] : []));
  t.step();
  assert.deepEqual(heard(), []);
  t.wait(2);
  assert.deepEqual(heard(), [['ramadan'] satisfies EventCode[]]);
  t.me();
  assert.deepEqual(heard().at(-1), ['ramadan']);
  t.wait(4 * 3600);
  assert.deepEqual(heard().at(-1), []);
  assert.equal(heard().length, 3);
  for (const e of t.sent) playEvent.parse(JSON.parse(JSON.stringify(e)));
});
