import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeGhost, encodeGhost, GHOST, type GhostAt } from '../src/ghost.ts';

const start = { x: -21000.04, z: 18999.96 };
/** A car going round at about 60 m/s, the longest run a ghost holds. */
const run = (n: number): GhostAt[] =>
  Array.from({ length: n }, (_, i) => ({
    x: start.x + 400 * Math.sin(i / 33) + Math.sin(i * 7.3),
    z: start.z + 400 * (1 - Math.cos(i / 33)) + Math.cos(i * 5.1),
    yaw: i / 33,
  }));

test('a ghost comes back where the car was, also after many samples', async () => {
  const path = run(GHOST.most);
  const data = await encodeGhost(start, path);
  assert.ok(data.length <= 64 * 1024, `${data.length} characters`);
  const back = await decodeGhost(start, data);
  assert.equal(back.length, path.length);
  for (const [i, at] of back.entries()) {
    const was = path[i]!;
    assert.ok(Math.hypot(at.x - was.x, at.z - was.z) < 0.08, `sample ${i}`);
    assert.ok(Math.abs(Math.sin((at.yaw - was.yaw) / 2)) < 0.0001, `heading ${i}`);
  }
});

test('a longer run is cut, a jump too long is caught up, and what is no ghost throws', async () => {
  assert.equal((await decodeGhost(start, await encodeGhost(start, run(GHOST.most + 5)))).length, GHOST.most);
  const far = { x: start.x + 5000, z: start.z, yaw: 0 };
  const [first, second] = await decodeGhost(start, await encodeGhost(start, [far, far]));
  assert.ok(first!.x < far.x);
  assert.ok(Math.abs(second!.x - far.x) < 0.1);
  await assert.rejects(decodeGhost(start, 'bm90IGEgZ2hvc3Q='));
});
