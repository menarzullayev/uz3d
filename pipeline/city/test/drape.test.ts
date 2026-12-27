import assert from 'node:assert/strict';
import test from 'node:test';
import { drape } from '../src/drape.ts';
import type { Grid } from '../src/grid.ts';
import { meshHeight, type Point } from '../src/mesh.ts';

// Bumpy ground: a different height at every grid point.
const data = new Float32Array(17 * 17).map((_, i) => ((i * 7919) % 13) * 0.5);
const grid: Grid = { x0: 0, z0: 0, step: 16, w: 17, h: 17, data };
const ground = (x: number, z: number) => meshHeight(grid, 0, x, z);
const area = (triangles: Point[][]) =>
  triangles.reduce(
    (sum, [a, b, c]) => sum + Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2,
    0,
  );

test('a laid area covers its outline less its holes and follows the ground everywhere', () => {
  const lawn = [
    [10, 10, 90, 20, 80, 90, 20, 70],
    [40, 40, 60, 40, 60, 60, 40, 60],
  ];
  const triangles = drape(lawn, 0, ground, 0.05);
  const ring = (r: number[]) => {
    let twice = 0;
    for (let i = 0; i < r.length; i += 2) {
      const j = (i + 2) % r.length;
      twice += r[i] * r[j + 1] - r[j] * r[i + 1];
    }
    return Math.abs(twice) / 2;
  };
  assert.ok(Math.abs(area(triangles) - (ring(lawn[0]) - ring(lawn[1]))) < 1);
  // Not only at the corners: inside every triangle it lies the same height above the ground.
  for (const [a, b, c] of triangles) {
    const middle = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3);
    assert.ok(Math.abs(middle[1] - ground(middle[0], middle[2]) - 0.05) < 1e-6);
  }
});
