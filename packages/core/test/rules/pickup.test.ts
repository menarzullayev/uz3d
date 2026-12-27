// On the real city a point near on the map can be a long way round by road.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlay, newProgress, PLACES, type PlayEvent, type Streets } from '../../src/rules/index.ts';

/** Every pick is 100 m east and counts up in z; `metres` says how long the way from the car is, the rest is 1000 m. */
function city(metres: (pick: number) => number) {
  let picks = 0;
  const streets: Streets = {
    pick: (x) => [x + 100, ++picks],
    way: (from, to) => ({ metres: from[0] === 0 ? metres(to[1]) : 1000, line: [...from, ...to] }),
  };
  const sent: PlayEvent[] = [];
  const now = Date.UTC(2027, 4, 3, 6);
  const play = createPlay({ streets, send: (_, e) => sent.push(...e), random: () => 0.5, newId: () => 'j' });
  const album = { found: PLACES.map((p) => p.code), photos: [] };
  const car = { x: 0, z: 0, speed: 0, yaw: 0, moved: now };
  play.join(1, 'p', car, { balance: 0, progress: newProgress(), album, done: ['taxi'] });
  return (what: 'ask' | 'accept') => {
    play.command(1, { type: 'job', kind: 'taxi', do: what }, now);
    const event = sent.at(-1)!;
    assert.ok(event.type === 'job', JSON.stringify(event));
    return event;
  };
}

test('the time to reach a pick-up counts the road, not the straight line', () => {
  const job = city(() => 1400);
  job('ask');
  assert.equal(job('accept').secondsLeft, 60 + 1400 / 4);
});

test('a pick-up that is a long way round is passed over for one that is not', () => {
  assert.equal(city((pick) => (pick === 1 ? 3000 : 1400))('ask').target[1] > 1, true);
});

test('where every way is long there is still work, with the time to get there', () => {
  const job = city(() => 3000);
  job('ask');
  assert.equal(job('accept').secondsLeft, 60 + 3000 / 4);
});
