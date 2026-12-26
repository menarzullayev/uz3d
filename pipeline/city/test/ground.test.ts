import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ground } from '../src/ground.ts';

const W = 120;
const H = 90;
const slope = (x: number, z: number) => 450 + x * 0.3 - z * 0.15;

test('buildings and trees are taken away, the slope stays', () => {
  const surface = new Float32Array(W * H);
  const covered = new Uint8Array(W * H);
  for (let z = 0; z < H; z++)
    for (let x = 0; x < W; x++) {
      surface[z * W + x] = slope(x, z);
      // Blocks of houses that the building map knows, and tree clumps that nothing knows about.
      if (x % 20 < 5 && z % 18 < 4) {
        surface[z * W + x] += 25;
        covered[z * W + x] = 1;
      } else if (x % 17 === 9 && z % 13 === 7) surface[z * W + x] += 8;
    }
  const out = ground(surface, covered, W, H, { radius: 4, tolerance: 2, smooth: 1 });
  let worst = 0;
  for (let z = 5; z < H - 5; z++)
    for (let x = 5; x < W - 5; x++) worst = Math.max(worst, Math.abs(out[z * W + x] - slope(x, z)));
  assert.ok(worst < 0.8, `worst error ${worst.toFixed(2)} m`);
});

test('a steep hill is not mistaken for an object, up to the very edges', () => {
  for (const [sx, sz] of [
    [1.5, 0.8],
    [-1.5, -0.8],
  ]) {
    const surface = Float32Array.from({ length: W * H }, (_, i) => 500 + (i % W) * sx + Math.floor(i / W) * sz);
    const out = ground(surface, new Uint8Array(W * H), W, H, { radius: 4, tolerance: 2, smooth: 0 });
    let worst = 0;
    for (let i = 0; i < out.length; i++) worst = Math.max(worst, Math.abs(out[i] - surface[i]));
    assert.ok(worst < 0.01, `worst error ${worst.toFixed(2)} m`);
  }
});

test('a wholly covered map gives finite ground, never above the measured surface', () => {
  const surface = Float32Array.from({ length: 64 }, (_, i) => 400 + (i % 8));
  const out = ground(surface, new Uint8Array(64).fill(1), 8, 8, { radius: 2, tolerance: 1, smooth: 0 });
  assert.ok(out.every(Number.isFinite));
  assert.ok(out.every((v, i) => v <= surface[i]));
});
