import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BEAT, figure, NOZZLES, SITE } from '../../src/landmarks/fountain.ts';

const LASTS = 180;

test('the water is the same for everybody, and stays in the lake', () => {
  assert.deepEqual(figure(42.5, LASTS), figure(42.5, LASTS));
  for (const n of NOZZLES) assert.ok(Math.hypot(n.x, n.z) <= 20, `${n.ring} at ${Math.hypot(n.x, n.z)}`);
  for (let at = 0; at <= LASTS; at += 0.1)
    for (const speed of figure(at, LASTS)) assert.ok(speed >= 0 && speed <= 24, `${speed} at ${at}`);
  assert.ok(SITE.y < -1.8, 'born under the water');
});

test('it dances in four figures, comes up slowly, ends with every jet and sinks', () => {
  const mid = (part: number) =>
    figure((part + 0.5) * 32 * BEAT, LASTS)
      .map(Math.round)
      .join();
  assert.equal(new Set([0, 1, 2, 3].map(mid)).size, 4);
  assert.ok(figure(0, LASTS).every((s) => s === 0) && figure(LASTS, LASTS).every((s) => s === 0));
  assert.ok(figure(LASTS - 10, LASTS).every((s) => s >= 12));
});

test('asked for less motion, it moves one slow way only', () => {
  for (let at = 10; at < LASTS - 10; at += 0.1) {
    const [a, b] = [figure(at, LASTS, true), figure(at + 0.1, LASTS, true)];
    for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i] - b[i]) < 0.2, `${a[i]} to ${b[i]} at ${at}`);
  }
});
