import assert from 'node:assert/strict';
import test from 'node:test';
import type { Point } from '../src/mesh.ts';
import { deck, junctions, kerbs, stripes, trim, zebra } from '../src/street.ts';

test('kerbs stop before a junction and not where a road merely goes on', () => {
  const road = (a: string, b: string, width: number, drive = true) => ({ a, b, width, drive });
  const stop = junctions([road('1', '2', 6), road('2', '3', 6), road('2', '4', 14), road('3', '5', 7)]);
  assert.deepEqual([...stop], [['2', 8]]);
  assert.equal(junctions([road('1', '2', 6), road('2', '3', 6), road('2', '4', 2, false)]).size, 0);
});

test('a line is shortened from both ends along its bends', () => {
  const line: Point[] = [
    [0, 0, 0],
    [10, 1, 0],
    [10, 2, 10],
  ];
  assert.deepEqual(trim(line, 4, 5), [
    [4, 0.4, 0],
    [10, 1, 0],
    [10, 1.5, 5],
  ]);
  assert.deepEqual(trim(line, 0, 0), line);
  assert.deepEqual(trim(line, 12, 8), []);
});

test('zebra bars fill the width of the road, lying along it', () => {
  const bars = stripes([100, 50, 1, 0, 7]);
  assert.equal(bars.length, 6);
  const xs = bars.flat().map((p) => p[0]);
  const zs = bars.flat().map((p) => p[2]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [98.5, 101.5]);
  assert.deepEqual([Math.min(...zs), Math.max(...zs)], [47.25, 52.75]);
  assert.deepEqual(stripes([0, 0, 0, 1, 1]), []);
});

test('zebra bars lie on the straight cross section of the road, and no pillar stands where a road runs under', () => {
  // A dip in the middle of a road that runs east: its edges are level, and so are the bars.
  const dip = (_: number, z: number) => Math.min(0, Math.abs(z) - 3.5);
  const bars = zebra([0, 0, 1, 0, 7], dip).flatMap((f) => f.points);
  assert.ok(bars.every((p) => Math.abs(p[1] - 0.22) < 1e-9));
  const bridge: Point[] = [
    [0, 8, 0],
    [96, 8, 0],
  ];
  const pillars = (free: (x: number) => boolean) =>
    deck(bridge, 7, () => 0, free).filter((f) => f.points.some((p) => p[1] < 0)).length;
  assert.equal(
    pillars(() => true),
    16,
  );
  assert.equal(
    pillars((x) => x > 30),
    12,
  );
});

test('a ditch carries the way across it in uv, and the kerb carries none', () => {
  const line: Point[] = [
    [0, 0, 0],
    [10, 0, 0],
  ];
  const faces = kerbs(line, 7, () => 0, true);
  const across = faces.filter((f) => f.uv);
  assert.equal(across.length, 2); // one ditch on either side
  assert.deepEqual(
    across[0].uv?.map(([u]) => u),
    [-1, -1, -2, -2],
  );
  // The first two corners are the edge nearer the road.
  assert.ok(Math.abs(across[0].points[0][2]) < Math.abs(across[0].points[3][2]));
  assert.equal(kerbs(line, 7, () => 0, false).filter((f) => f.uv).length, 0);
});
