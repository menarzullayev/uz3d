// A street race pays the places that beat somebody, once a race, a few times a day; the tracks can be raced.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STREET_RACE, streetPrize } from '../../src/rules/street-race.ts';
import { TRACKS } from '../../src/rules/tracks.ts';
import { DAY, market, START } from './market.ts';

test('only a place with somebody behind it is paid', () => {
  assert.equal(streetPrize(1, 1), 0, 'alone');
  assert.deepEqual([streetPrize(1, 2), streetPrize(2, 2)], [STREET_RACE.prizes[0], 0]);
  assert.deepEqual(
    [1, 2, 3, 4].map((p) => streetPrize(p, 9)),
    [...STREET_RACE.prizes, 0],
  );
});

test('a finish is paid once, three times a day at most, and only to who is in the city', () => {
  const m = market(0);
  const win = (race: string, now = START, player = 'p1') =>
    m.hear(1, () => m.play.finished({ player, race, place: 1, entrants: 2 }, now));
  const money = () => m.stored.flatMap((c) => c.rows).reduce((sum, r) => sum + r.delta, 0);
  assert.equal(m.of(win('r1'), 'money').delta, STREET_RACE.prizes[0]);
  assert.deepEqual(win('r1'), [], 'the same race twice');
  assert.deepEqual(win('r2', START, 'nobody'), []);
  for (const race of ['r2', 'r3', 'r4', 'r5']) win(race);
  assert.equal(money(), STREET_RACE.daily * STREET_RACE.prizes[0]);
  assert.equal(m.balanceOf(1), money());
  assert.equal(m.of(win('r6', START + DAY), 'money').delta, STREET_RACE.prizes[0], 'a new day');
});

test('every track can be raced: a start, gates one after another, a sensible length', () => {
  assert.equal(TRACKS.length, 12);
  assert.equal(new Set(TRACKS.map((t) => t.code)).size, TRACKS.length);
  for (const t of TRACKS) {
    assert.ok(t.code.length <= 40 && Number.isInteger(t.laps) && t.laps >= 1 && t.gates.length >= 2, t.code);
    const next = t.kind === 'circuit' ? [...t.gates.slice(1), t.gates[0]] : t.gates.slice(1);
    let lap = 0;
    next.forEach((b, i) => {
      const a = t.gates[i];
      assert.ok(a.width >= 14 && Number.isFinite(a.y) && Math.abs(a.heading) <= Math.PI + 0.001, t.code);
      const m = Math.hypot(b.x - a.x, b.z - a.z);
      assert.ok(m > 20 && m < 260, `${t.code} gates ${i} and the next: ${Math.round(m)} m`);
      lap += m;
    });
    assert.ok(lap * t.laps > 2000 && lap * t.laps < 8000, `${t.code}: ${Math.round(lap * t.laps)} m`);
  }
});
