import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TRACKS } from '@uz3d/core/rules/tracks';
import { afterRace, lengthOf, outline, place, raceTime } from '../../src/ui/race.ts';

const word = <T extends object>(n: T) => ({ type: 'race' as const, track: 'chorsu', ...n });

test('a race goes from the lobby to the grid, the run and the finish', () => {
  let s = afterRace(undefined, word({ state: 'open' as const, startAt: 1000, ids: [7, 9] }));
  assert.equal(s?.phase, 'lobby');
  s = afterRace(s, word({ state: 'grid' as const, startAt: 1000, slot: 1, x: 0, y: 0, z: 0, yaw: 0 }));
  assert.equal(s?.phase, 'grid');
  assert.deepEqual(s?.ids, [7, 9]);
  s = afterRace(s, word({ state: 'run' as const, lap: 1, gate: 3, order: [9, 7] }));
  assert.equal(s?.phase, 'run');
  assert.deepEqual(place(s!, 7), { place: 2, of: 2 });
  s = afterRace(s, word({ state: 'done' as const, ms: 83_450, place: 2 }));
  // the others still race: their gates must not put a finished driver back on the road
  s = afterRace(s, word({ state: 'run' as const, lap: 1, gate: 5, order: [9, 7] }));
  assert.equal(s?.phase, 'done');
  // the same finish again, now with the news that it is the player's best
  s = afterRace(s, word({ state: 'done' as const, ms: 83_450, place: 2, best: 'week' as const }));
  assert.equal(s?.best, 'week');
  s = afterRace(s, word({ state: 'results' as const, list: [{ id: 9, ms: 80_000 }] }));
  assert.equal(s?.phase, 'done');
  assert.equal(s?.results?.length, 1);
});

test("a new race starts clean, and another track's late word changes nothing", () => {
  let s = afterRace(undefined, word({ state: 'open' as const, startAt: 1000, ids: [7] }));
  s = afterRace(s, word({ state: 'out' as const, why: 'early' as const }));
  assert.equal(s?.why, 'early');
  assert.equal(afterRace(s, { ...word({ state: 'results' as const, list: [] }), track: 'minor' }), s);
  s = afterRace(s, word({ state: 'open' as const, startAt: 2000, ids: [7] }));
  assert.equal(s?.phase, 'lobby');
  assert.equal(s?.why, undefined);
  assert.equal(afterRace(undefined, word({ state: 'results' as const, list: [] })), undefined);
});

test('a circuit is as long as its laps, back to the line', () => {
  const gate = (x: number, z: number) => ({ x, y: 0, z, heading: 0, width: 10 });
  const square = { code: 'square', gates: [gate(0, 0), gate(100, 0), gate(100, 100), gate(0, 100)] };
  assert.equal(lengthOf({ ...square, kind: 'circuit', laps: 2 }), 800);
  assert.equal(lengthOf({ ...square, kind: 'sprint', laps: 1 }), 300);
});

test('every track has a shape that stays in its box', () => {
  for (const t of TRACKS)
    for (const n of outline(t).split(/[ ,]/).map(Number)) assert.ok(n >= 0 && n <= 40, `${t.code} ${n}`);
});

test('a time reads as minutes, seconds and a tenth', () => {
  assert.equal(raceTime(0), '0:00.0');
  assert.equal(raceTime(83_450), '1:23.4');
  assert.equal(raceTime(-20), '0:00.0');
  assert.equal(raceTime(600_000), '10:00.0');
});
