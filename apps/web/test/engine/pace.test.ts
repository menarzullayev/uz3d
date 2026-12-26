import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPace } from '../../src/engine/pace.ts';

/** A device whose frame costs a fixed part and a part that follows the number of pixels; the screen shows 60 a second. */
function run(fixed: number, pixels: number, frames: number, change: (i: number) => number = () => 1) {
  const pace = createPace();
  let scale = 1;
  let changes = 0;
  let last = 0;
  for (let i = 0; i < frames; i++) {
    last = Math.max(1000 / 60, (fixed + pixels * scale * scale) * change(i));
    const next = pace.frame(last);
    if (next !== undefined) {
      assert.ok(next >= 0.6 && next <= 1);
      scale = next;
      changes++;
    }
  }
  return { scale, changes, fps: Math.round(1000 / last) };
}

test('a fast device is left alone', () => assert.deepEqual(run(4, 6, 5000), { scale: 1, changes: 0, fps: 60 }));

test('a phone at 23 frames comes to 30 within a few steps and stays there', () => {
  const r = run(10, 34, 3000);
  assert.ok(r.fps >= 30, `${r.fps}`);
  assert.ok(r.changes <= 4, `${r.changes} changes`);
  assert.ok(r.scale > 0.7, `not smaller than needed: ${r.scale}`);
});

test('a hopeless device is not made a mosaic', () => assert.equal(run(80, 10, 3000).scale, 0.6));

test('sharpness returns after a heavy place, without swinging for ever', () => {
  const r = run(6, 16, 20_000, (i) => (i > 500 && i < 1500 ? 2 : 1));
  assert.equal(r.scale, 1);
  const edge = run(12, 16, 60_000);
  assert.ok(edge.changes < 14, `${edge.changes} changes in 60 000 frames`);
});

test('loading hitches are not taken for slowness', () => {
  const pace = createPace();
  for (let i = 0; i < 500; i++) assert.equal(pace.frame(i % 3 ? 16 : 900), undefined);
});
