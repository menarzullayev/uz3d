import assert from 'node:assert/strict';
import { test } from 'node:test';
import { score, windAt } from '../../src/audio/film.ts';

test('the karnay calls, then the surnay answers, and both are done before the car', () => {
  const { karnay, surnay } = score(9);
  assert.equal(karnay.length, 2);
  assert.equal(surnay.length, 9);
  assert.ok(karnay.at(-1)!.at + karnay.at(-1)!.long <= surnay[0]!.at + 0.11);
  for (const n of [...karnay, ...surnay]) assert.ok(n.at + n.long <= 8.5, `${n.hz} Hz sounds too long`);
  // one note after another
  for (const [i, n] of surnay.entries()) if (i) assert.ok(n.at >= surnay[i - 1]!.at + surnay[i - 1]!.long - 1e-9);
});

test('a shorter film plays what fits into it', () => {
  const { karnay, surnay } = score(5);
  assert.equal(karnay.length, 2);
  assert.ok(surnay.length < 9 && surnay.every((n) => n.at + n.long <= 4.5));
});

test('the wind goes with the flight, and a cut between takes is not a gust', () => {
  assert.ok(windAt(150).level > windAt(60).level && windAt(60).level > windAt(0).level);
  assert.equal(windAt(450).level, windAt(160).level);
  assert.equal(windAt(5000).level, windAt(0).level);
});
