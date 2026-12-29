import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cappedTip,
  isNight,
  MOST_TIP,
  PASSENGERS,
  playEvent,
  RIDES,
  standingOrder,
  taxiOrder,
} from '../../src/rules/index.ts';
import { ride, START, town } from './town.ts';

const rolls = (level: number, at: number) => {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  return Array.from({ length: 2000 }, () => taxiOrder(level, at, random));
};

test('a newcomer gets plain rides; kinds open with levels, night rides at night, a parcel has nobody aboard', () => {
  assert.ok(rolls(1, START).every((o) => o === undefined));
  const day = Date.UTC(2027, 4, 3, 6); // 11:00 in Tashkent
  const night = Date.UTC(2027, 4, 3, 18); // 23:00
  assert.deepEqual([isNight(day), isNight(night)], [false, true]);
  const rides = (level: number, at: number) => new Set(rolls(level, at).map((o) => o!.ride));
  assert.deepEqual(rides(2, day), new Set(['economy', 'parcel']));
  assert.deepEqual(rides(5, night), new Set(Object.keys(RIDES)));
  assert.ok(!rides(5, day).has('night'));
  for (const o of rolls(5, day)) assert.equal(o!.who === undefined, o!.ride === 'parcel');
  assert.equal(new Set(rolls(5, day).map((o) => o!.who)).size, Object.keys(PASSENGERS).length + 1);
});

test('from the second level a ride has a kind and a passenger, and pays the fare and a capped tip', () => {
  const t = town();
  const seen = new Set<string>();
  for (let i = 0; i < 25; i++) {
    ride(t);
    const done = t.job();
    assert.equal(done.state, 'done');
    if (!done.ride) continue;
    seen.add(done.ride);
    assert.equal(done.ride === 'parcel', done.who === undefined);
    assert.ok(done.tip! <= done.fare * MOST_TIP && done.tip! % 500 === 0, `${done.tip} of ${done.fare}`);
    if (done.ride === 'parcel') assert.equal(done.tip, 0);
    assert.equal(done.earned, done.fare + done.tip!);
    assert.deepEqual(playEvent.parse(JSON.parse(JSON.stringify(done))), JSON.parse(JSON.stringify(done)));
  }
  assert.ok(seen.size > 2, `${[...seen]}`);
  const rows = t.stored.flatMap((c) => c.rows);
  assert.equal(
    t.me().balance,
    rows.reduce((sum, r) => sum + r.delta, 0),
  );
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
});

test('a tip stays under the cap, and asking again does not roll a better passenger', () => {
  assert.equal(cappedTip(12_500, 3750), 3500);
  assert.equal(cappedTip(10_000, 90_000), 3000);
  assert.equal(cappedTip(10_000, 2100), 2000);

  const t = town();
  for (let i = 0; i < 4; i++) ride(t);
  const offered = () => {
    t.command('ask');
    const { ride: kind, who, state } = t.job();
    assert.equal(state, 'offered');
    t.command('cancel');
    t.wait(10);
    return `${kind} ${who}`;
  };
  const first = offered();
  assert.deepEqual(new Set(Array.from({ length: 6 }, offered)), new Set([first]));
  const night = { ride: 'night' as const, who: 'quiet' as const };
  assert.equal(
    standingOrder(night, 5, Date.UTC(2027, 4, 3, 18), () => 0),
    night,
  );
  assert.notEqual(standingOrder(night, 5, START, () => 0)?.ride, 'night');
});
