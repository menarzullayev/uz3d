import assert from 'node:assert/strict';
import test from 'node:test';
import { BAR, notes, STROKES } from '../../src/people/music.ts';

test('the doira strikes at the same moments of every bar, and the pipes sound through it', () => {
  const all = notes(0, 3 * BAR);
  const of = (voice: string) => all.filter((n) => n.voice === voice).map((n) => n.at);
  const drum = all.filter((n) => n.voice === 'low' || n.voice === 'rim').map((n) => +(n.at % BAR).toFixed(3));
  assert.deepEqual(
    drum,
    [0, 1, 2].flatMap(() => STROKES),
  );
  assert.equal(of('karnay').length, 3);
  assert.equal(of('surnay').length, 12);
});

test('notes asked for window by window come once each', () => {
  const whole = notes(5, 9);
  const parts = [];
  for (let at = 5; at < 9 - 1e-9; at = Math.min(9, at + 0.31)) parts.push(...notes(at, Math.min(9, at + 0.31)));
  assert.deepEqual(parts, whole);
});
