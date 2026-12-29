// The market round Chorsu: stalls enough to fill it, none inside another, the doors left free.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SQUARE } from '../../src/landmarks/chorsu.ts';
import { MADE, MARKET } from '../../src/landmarks/market.ts';

const stalls = MARKET.filter((s) => /stall|bazaar|melon|tandir/.test(s.code));

test('25 to 40 stalls, round the dome and clear of its doors', () => {
  assert.ok(stalls.length >= 25 && stalls.length <= 40, `${stalls.length}`);
  for (const s of MARKET) {
    const [dx, dz] = [s.x + 3733, s.z + 1720];
    assert.ok(Math.hypot(dx, dz) > 47, `${s.code} in the wall`);
    assert.ok(Math.abs(dx) > 5.5, `${s.code} before a door`);
  }
  for (const [i, a] of stalls.entries())
    for (const b of stalls.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2.5, `${a.code} in ${b.code}`);
});

test('what the market makes itself is small and coloured', () => {
  for (const [code, make] of Object.entries(MADE)) {
    const g = make();
    assert.ok(g.getAttribute('color'), code);
    const triangles = g.getAttribute('position').count / 3;
    assert.ok(triangles < 500, `${code} ${triangles}`);
    g.computeBoundingBox();
    assert.ok(g.boundingBox!.min.y > -0.01, `${code} under the ground`);
  }
  assert.equal(Object.keys(MADE).length, 7);
});

test('no kind of thing on the square is over what is drawn at once', () => {
  const count = new Map<string, number>();
  for (const { code } of [...SQUARE, ...MARKET]) count.set(code, (count.get(code) ?? 0) + 1);
  for (const [code, n] of count) assert.ok(n <= 24, `${code} ${n}`);
});
