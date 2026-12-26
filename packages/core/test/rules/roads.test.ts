import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nearest, roadGraph, wayBetween } from '../../src/rules/index.ts';

test('the way follows the streets and takes the shorter one', () => {
  // A square block with one long way round and a diagonal; and a street that touches nothing.
  const g = roadGraph([
    { line: [0, 0, 100, 0, 100, 100] },
    { line: [0, 0, 0, 100, 100, 100] },
    { line: [0, 0, 100, 100] },
    { line: [500, 500, 600, 500] },
  ]);
  assert.equal(g.main.length, 4);
  const a = nearest(g, -3, 1);
  const b = nearest(g, 99, 98);
  const way = wayBetween(g, a, b)!;
  assert.ok(Math.abs(way.metres - Math.hypot(100, 100)) < 1e-9);
  assert.deepEqual(way.line, [0, 0, 100, 100]);
  const island = g.x.indexOf(500);
  assert.equal(wayBetween(g, a, island), undefined);
  assert.equal(nearest(g, 550, 500), b, 'places come from the main network only');
});

test('the way is the shortest one on a grid with holes, checked against brute force', () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const roads = [];
  const N = 8;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      // Uneven spacing, so that shortest ways differ.
      const at = (k: number) => k * 100 + (k % 3) * 17;
      if (i + 1 < N && random() < 0.75) roads.push({ line: [at(i), at(j), at(i + 1), at(j)] });
      if (j + 1 < N && random() < 0.75) roads.push({ line: [at(i), at(j), at(i), at(j + 1)] });
    }
  }
  const g = roadGraph(roads);
  const [from, to] = [g.main[0], g.main[g.main.length - 1]];
  const best = g.x.map(() => Number.POSITIVE_INFINITY);
  best[from] = 0;
  for (let round = 0; round < g.x.length; round++)
    g.next.forEach((edges, a) => {
      for (const [b, m] of edges) best[b] = Math.min(best[b], best[a] + m);
    });
  assert.ok(Math.abs(wayBetween(g, from, to)!.metres - best[to]) < 1e-9);
});

test('no streets, no places', () => {
  const g = roadGraph([]);
  assert.equal(nearest(g, 0, 0), -1);
  assert.equal(wayBetween(g, -1, -1), undefined);
});
