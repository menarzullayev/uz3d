import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { facades } from '../plan.mjs';

test('pieces that run in one line make one facade, corners stay', () => {
  // A square whose north wall is drawn in three pieces, one of them very slightly bent.
  const ring = [
    [0, 0],
    [10, 0],
    [20, 0.1],
    [30, 0],
    [30, 30],
    [0, 30],
  ];
  const list = facades(ring);
  assert.equal(list.length, 4);
  assert.equal(list[0].length, 30);
  assert.deepEqual(list[0].mid, [15, 0]);
  assert.deepEqual(
    list[0].out.map((v) => v || 0),
    [0, -1],
  );
});

test('every Uzbek name is written in the new alphabet', () => {
  const specs = fileURLToPath(new URL('../specs', import.meta.url));
  for (const file of readdirSync(specs))
    for (const [code, { name }] of Object.entries(JSON.parse(readFileSync(join(specs, file), 'utf8'))))
      assert.doesNotMatch(name.uz, /[sc]h|[og]['ʻʼ‘’`]/i, `${code}: ${name.uz}`);
});
