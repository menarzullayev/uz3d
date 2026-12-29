import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BEAT, NOZZLES, throws } from '../../src/landmarks/fountain.ts';

const LASTS = 180;
const high = (vy: number) => (vy * vy) / (2 * 9.81);

test('the water is the same for everybody and comes down into the lake round the column', () => {
  assert.deepEqual(throws(42.5, LASTS), throws(42.5, LASTS));
  assert.equal(NOZZLES.filter((n) => n.ring === 'inner').length, 12);
  assert.equal(NOZZLES.filter((n) => n.ring === 'outer').length, 24);
  for (let at = 0; at <= LASTS; at += 0.25)
    for (const [i, [vx, vy, vz]] of throws(at, LASTS).entries()) {
      assert.ok(vy >= 0 && high(vy) <= 62, `${high(vy)} m at ${at}`);
      const fall = (2 * vy) / 9.81;
      const down = Math.hypot(NOZZLES[i].x + vx * fall, NOZZLES[i].z + vz * fall);
      assert.ok(down <= 28, `${down} m out at ${at}`);
    }
});

test('a column of 45 to 60 m in four figures: up slowly, all high at the end, then down', () => {
  const figure = (part: number) => throws((part + 0.5) * 32 * BEAT, LASTS);
  assert.equal(new Set([0, 1, 2, 3].map((p) => JSON.stringify(figure(p).map((v) => v.map(Math.round))))).size, 4);
  for (const part of [0, 1, 2, 3]) assert.ok(high(figure(part)[0][1]) >= 42, `the column of figure ${part}`);
  const finale = throws(LASTS - 10, LASTS);
  assert.ok(high(finale[0][1]) > 52 && finale.every(([, vy]) => vy >= 15));
  assert.ok([0, LASTS].every((at) => throws(at, LASTS).every(([, vy]) => vy === 0)));
});

test('nothing jumps: not between figures, nor into the end', () => {
  let before = throws(0, LASTS);
  for (let at = 0.05; at <= LASTS; at += 0.05) {
    const now = throws(at, LASTS);
    for (const [i, v] of now.entries())
      for (const k of [0, 1, 2]) assert.ok(Math.abs(v[k] - before[i][k]) < 2.5, `nozzle ${i} at ${at}`);
    before = now;
  }
});

test('asked for less motion, it moves one slow way only', () => {
  for (let at = 10; at < LASTS - 10; at += 0.1) {
    const [a, b] = [throws(at, LASTS, true), throws(at + 0.1, LASTS, true)];
    for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i][1] - b[i][1]) < 0.2, `${a[i][1]} to ${b[i][1]}`);
  }
});
